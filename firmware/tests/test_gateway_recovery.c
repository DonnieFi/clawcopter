#include <stdbool.h>
#include <stdio.h>

#include "gateway_recovery.h"

static int failures;

static void expect(bool condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        failures++;
    }
}

static void test_backoff_cap(void)
{
    uint32_t backoff = GATEWAY_RETRY_BACKOFF_INITIAL_MS;
    const uint32_t expected[] = {2000, 4000, 8000, 16000, 30000, 30000, 30000};
    for (size_t i = 0; i < sizeof(expected) / sizeof(expected[0]); ++i) {
        backoff = gateway_recovery_next_backoff(backoff);
        expect(backoff == expected[i], "gateway backoff progression/cap");
    }
}

static void test_source_selection_and_fallback(void)
{
    gateway_recovery_t r;
    gateway_recovery_init(&r);
    bool used_saved = false;

    expect(gateway_recovery_choose_source(
               &r, true, GATEWAY_AUTH_DEVICE_TOKEN, &used_saved) == GATEWAY_SOURCE_SAVED,
           "saved session preferred initially");
    expect(used_saved, "saved choice reports used_saved");

    used_saved = true;
    expect(gateway_recovery_choose_source(
               &r, false, GATEWAY_AUTH_DEVICE_TOKEN, &used_saved) == GATEWAY_SOURCE_DEVICE_TOKEN,
           "private device-token used when no saved session");
    expect(!used_saved, "private choice clears used_saved");

    expect(gateway_recovery_choose_source(
               &r, false, GATEWAY_AUTH_SETUP_CODE, &used_saved) == GATEWAY_SOURCE_SETUP_CODE,
           "setup-code source");
    expect(gateway_recovery_choose_source(
               &r, false, GATEWAY_AUTH_SHARED_TOKEN, &used_saved) == GATEWAY_SOURCE_SHARED_TOKEN,
           "shared-token source");
    expect(gateway_recovery_choose_source(
               &r, false, GATEWAY_AUTH_PASSWORD, &used_saved) == GATEWAY_SOURCE_PASSWORD,
           "password source");
    expect(gateway_recovery_choose_source(
               &r, false, GATEWAY_AUTH_NONE, &used_saved) == GATEWAY_SOURCE_NONE,
           "no-auth source");
    expect(gateway_recovery_choose_source(
               &r, false, GATEWAY_AUTH_INVALID, &used_saved) == GATEWAY_SOURCE_INVALID,
           "invalid settings reported");

    /* A rejected saved session falls back to working compiled-in settings. */
    gateway_recovery_init(&r);
    gateway_recovery_on_connecting(&r);
    gateway_recovery_set_attempt_used_saved(&r, true);
    gateway_recovery_on_failed(&r, true, true, 1000);
    expect(!r.prefer_saved, "saved failure switches to private settings when valid");
    expect(r.state == GATEWAY_STATE_IDLE, "failure returns to idle");
    expect(r.backoff_ms == 2000, "failure doubles backoff");
    expect(r.retry_at_ms == 3000, "failure schedules retry");
    expect(gateway_recovery_choose_source(
               &r, true, GATEWAY_AUTH_DEVICE_TOKEN, &used_saved) == GATEWAY_SOURCE_DEVICE_TOKEN,
           "fallback selects private settings");

    /* With no valid private settings, retry retained saved preference. */
    gateway_recovery_init(&r);
    gateway_recovery_on_connecting(&r);
    gateway_recovery_set_attempt_used_saved(&r, true);
    gateway_recovery_on_failed(&r, true, false, 1000);
    expect(r.prefer_saved, "no private settings keeps saved preference");
    expect(gateway_recovery_choose_source(
               &r, true, GATEWAY_AUTH_INVALID, &used_saved) == GATEWAY_SOURCE_SAVED,
           "saved session retried without private settings");

    /* A disconnect of a live session does not flip saved preference. */
    gateway_recovery_init(&r);
    gateway_recovery_on_connecting(&r);
    gateway_recovery_set_attempt_used_saved(&r, true);
    gateway_recovery_on_failed(&r, false, true, 500);
    expect(r.prefer_saved, "disconnect keeps saved preference");
}

static void test_connect_and_reconnect_lifecycle(void)
{
    gateway_recovery_t r;
    gateway_recovery_init(&r);
    expect(!gateway_recovery_should_attempt(&r, false, 0), "no attempt without wifi");
    expect(gateway_recovery_should_attempt(&r, true, 0), "attempt when wifi ready");

    gateway_recovery_on_connecting(&r);
    expect(!gateway_recovery_should_attempt(&r, true, 0),
           "no duplicate attempt while connecting");
    gateway_recovery_on_connected(&r);
    expect(gateway_recovery_is_connected(&r), "connected state reported");

    gateway_recovery_on_failed(&r, false, true, 10000);
    expect(!gateway_recovery_should_attempt(&r, true, 11999),
           "retry gated by backoff");
    expect(gateway_recovery_should_attempt(&r, true, 12000),
           "retry allowed at deadline");

    gateway_recovery_on_connecting(&r);
    gateway_recovery_on_request_rejected(&r, 12000);
    expect(r.state == GATEWAY_STATE_IDLE, "rejected request returns to idle");
    expect(r.backoff_ms == 4000, "rejected request doubles backoff");
    expect(r.retry_at_ms == 16000, "rejected request schedules next attempt");

    gateway_recovery_on_connected(&r);
    expect(r.backoff_ms == GATEWAY_RETRY_BACKOFF_INITIAL_MS,
           "connect resets backoff");
    expect(r.prefer_saved, "connect restores saved preference");
    expect(!r.attempt_used_saved, "connect clears attempt flag");

    gateway_recovery_on_request_rejected(&r, 30000);
    expect(r.retry_at_ms == 32000, "backoff after reset starts from 1s");

    gateway_recovery_set_attempt_used_saved(&r, true);
    gateway_recovery_on_submit_error(&r);
    expect(!r.attempt_used_saved, "submit error clears saved attempt flag");
}

int main(void)
{
    test_backoff_cap();
    test_source_selection_and_fallback();
    test_connect_and_reconnect_lifecycle();

    if (failures != 0) {
        fprintf(stderr, "%d gateway recovery test failure(s)\n", failures);
        return 1;
    }
    printf("test_gateway_recovery: PASS\n");
    return 0;
}
