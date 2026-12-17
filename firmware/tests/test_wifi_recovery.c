#include <stdbool.h>
#include <stdio.h>

#include "wifi_recovery.h"

static int failures;

static void expect(bool condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        failures++;
    }
}

static void test_backoff_values(void)
{
    expect(wifi_recovery_backoff_us(0) == 1000000LL, "attempt 0 = 1s");
    expect(wifi_recovery_backoff_us(1) == 2000000LL, "attempt 1 = 2s");
    expect(wifi_recovery_backoff_us(2) == 4000000LL, "attempt 2 = 4s");
    expect(wifi_recovery_backoff_us(3) == 8000000LL, "attempt 3 = 8s");
    expect(wifi_recovery_backoff_us(4) == 16000000LL, "attempt 4 = 16s");
    expect(wifi_recovery_backoff_us(5) == WIFI_BACKOFF_MAX_US, "attempt 5 capped at 30s");
    expect(wifi_recovery_backoff_us(50) == WIFI_BACKOFF_MAX_US, "large attempt capped at 30s");
}

static void test_connect_and_association(void)
{
    wifi_recovery_t s;
    wifi_recovery_init(&s);
    expect(!wifi_recovery_is_connected(&s), "initially disconnected");
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_IDLE,
           "no connect before STA_START");

    wifi_recovery_on_started(&s);
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_CONNECT,
           "first connect requested after start");
    expect(wifi_recovery_poll(&s, 1000) == WIFI_ACTION_IDLE,
           "no duplicate connect while connecting");

    wifi_recovery_on_associated(&s, 2000);
    expect(wifi_recovery_poll(&s, 2000 + WIFI_DHCP_TIMEOUT_US - 1) == WIFI_ACTION_IDLE,
           "DHCP timeout not reached yet");
    expect(wifi_recovery_poll(&s, 2000 + WIFI_DHCP_TIMEOUT_US) == WIFI_ACTION_DISCONNECT,
           "DHCP timeout drops associated link");
    expect(s.attempts == 1, "DHCP timeout counts as attempt");
    expect(wifi_recovery_poll(&s, 2000 + WIFI_DHCP_TIMEOUT_US + 1) == WIFI_ACTION_IDLE,
           "backoff after DHCP timeout");

    wifi_recovery_on_associated(&s, 30000000);
    wifi_recovery_on_got_ip(&s, 31000000);
    expect(wifi_recovery_is_connected(&s), "got IP reports connected");
    expect(s.attempts == 0 && s.next_attempt_us == 0,
           "got IP resets attempts and backoff");
    expect(wifi_recovery_poll(&s, 900000000LL) == WIFI_ACTION_IDLE,
           "connected station does not reconnect");
}

static void test_disconnect_and_failure_paths(void)
{
    wifi_recovery_t s;
    wifi_recovery_init(&s);
    wifi_recovery_on_started(&s);
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_CONNECT,
           "connect requested");
    wifi_recovery_on_associated(&s, 100);
    wifi_recovery_on_got_ip(&s, 200);

    wifi_recovery_on_disconnected(&s, 10000);
    expect(!wifi_recovery_is_connected(&s), "disconnect clears connected state");
    expect(s.attempts == 1, "disconnect increments attempts");
    expect(wifi_recovery_poll(&s, 10000 + 1999999) == WIFI_ACTION_IDLE,
           "disconnect backoff respected");
    expect(wifi_recovery_poll(&s, 10000 + 2000000) == WIFI_ACTION_CONNECT,
           "reconnect after disconnect backoff");

    wifi_recovery_on_connect_rejected(&s, 20000);
    expect(!s.connecting, "rejected connect clears connecting flag");
    expect(s.attempts == 2, "rejected connect increments attempts");
    expect(wifi_recovery_poll(&s, 20000 + 3999999) == WIFI_ACTION_IDLE,
           "connect rejection backoff respected");
    expect(wifi_recovery_poll(&s, 20000 + 4000000) == WIFI_ACTION_CONNECT,
           "reconnect after rejected connect backoff");

    wifi_recovery_on_associated(&s, 30000);
    wifi_recovery_on_got_ip(&s, 30100);
    wifi_recovery_on_lost_ip(&s, 50000);
    expect(!wifi_recovery_is_connected(&s), "lost IP clears connected state");
    expect(wifi_recovery_poll(&s, 50000 + WIFI_DHCP_TIMEOUT_US - 1) == WIFI_ACTION_IDLE,
           "lost IP waits for DHCP timeout");
    expect(wifi_recovery_poll(&s, 50000 + WIFI_DHCP_TIMEOUT_US) == WIFI_ACTION_DISCONNECT,
           "lost IP triggers disconnect retry");
}

static void test_connect_timeout_without_callback(void)
{
    wifi_recovery_t s;
    wifi_recovery_init(&s);
    wifi_recovery_on_started(&s);
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_CONNECT,
           "initial connect requested");
    expect(wifi_recovery_poll(&s, WIFI_CONNECT_TIMEOUT_US - 1) == WIFI_ACTION_IDLE,
           "connect wait still bounded before timeout");

    expect(wifi_recovery_poll(&s, WIFI_CONNECT_TIMEOUT_US) == WIFI_ACTION_DISCONNECT,
           "missing callback times out and requests disconnect");
    expect(s.attempts == 1, "connect timeout counts one attempt");
    expect(!s.connecting, "connect timeout clears connecting state");
    expect(s.next_attempt_us == WIFI_CONNECT_TIMEOUT_US + 2000000LL,
           "connect timeout schedules backoff");

    int64_t retry_at = s.next_attempt_us;
    expect(wifi_recovery_poll(&s, retry_at - 1) == WIFI_ACTION_IDLE,
           "retry waits for backoff");
    expect(wifi_recovery_poll(&s, retry_at) == WIFI_ACTION_CONNECT,
           "bounded recovery retries connect");

    /* A second silent attempt escalates the backoff instead of spinning. */
    expect(wifi_recovery_poll(&s, retry_at + WIFI_CONNECT_TIMEOUT_US) ==
               WIFI_ACTION_DISCONNECT,
           "second silent connect times out");
    expect(s.attempts == 2, "second timeout counts another attempt");
}

static void test_late_disconnect_not_double_counted(void)
{
    wifi_recovery_t s;
    wifi_recovery_init(&s);
    wifi_recovery_on_started(&s);
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_CONNECT, "connect requested");
    const int64_t timeout_at = WIFI_CONNECT_TIMEOUT_US;
    expect(wifi_recovery_poll(&s, timeout_at) == WIFI_ACTION_DISCONNECT,
           "silent connect times out");
    const uint32_t attempts_after_timeout = s.attempts;
    const int64_t retry_at = s.next_attempt_us;

    /* The disconnect event for the timeout arrives late. */
    wifi_recovery_on_disconnected(&s, timeout_at + 500000LL);
    expect(s.attempts == attempts_after_timeout,
           "late disconnect does not double-count timeout");
    expect(s.next_attempt_us == retry_at,
           "late disconnect does not move retry later");
    expect(wifi_recovery_poll(&s, retry_at) == WIFI_ACTION_CONNECT,
           "late disconnect still allows scheduled retry");
    expect(!s.disconnect_accounted, "new connect clears accounted flag");

    /* A real disconnect after a new connection must still count. */
    wifi_recovery_on_associated(&s, retry_at + 1000);
    wifi_recovery_on_got_ip(&s, retry_at + 2000);
    wifi_recovery_on_disconnected(&s, retry_at + 3000);
    expect(s.attempts == 1, "real disconnect resets and counts fresh backoff");

    /* DHCP timeout followed by its disconnect event is also counted once. */
    wifi_recovery_init(&s);
    wifi_recovery_on_started(&s);
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_CONNECT, "connect requested");
    wifi_recovery_on_associated(&s, 1000);
    expect(wifi_recovery_poll(&s, 1000 + WIFI_DHCP_TIMEOUT_US) ==
               WIFI_ACTION_DISCONNECT,
           "DHCP timeout triggers disconnect");
    expect(s.attempts == 1, "DHCP timeout counts one attempt");
    const int64_t dhcp_retry = s.next_attempt_us;
    wifi_recovery_on_disconnected(&s, 1000 + WIFI_DHCP_TIMEOUT_US + 100);
    expect(s.attempts == 1, "DHCP disconnect event not double-counted");
    expect(s.next_attempt_us == dhcp_retry,
           "DHCP disconnect event preserves backoff schedule");
}

static void test_connect_timeout_does_not_interrupt_dhcp(void)
{
    wifi_recovery_t s;
    wifi_recovery_init(&s);
    wifi_recovery_on_started(&s);
    expect(wifi_recovery_poll(&s, 0) == WIFI_ACTION_CONNECT, "connect requested");
    wifi_recovery_on_associated(&s, 2000000);

    expect(wifi_recovery_poll(&s, 2000000 + WIFI_CONNECT_TIMEOUT_US) ==
               WIFI_ACTION_IDLE,
           "association ends connect wait; DHCP is not interrupted");
    expect(s.attempts == 0, "association does not count failure");
    expect(wifi_recovery_poll(&s, 2000000 + WIFI_CONNECT_TIMEOUT_US + 1000000) ==
               WIFI_ACTION_IDLE,
           "still waiting for DHCP before DHCP timeout");

    wifi_recovery_on_got_ip(&s, 2000000 + WIFI_DHCP_TIMEOUT_US - 1);
    expect(wifi_recovery_is_connected(&s),
           "DHCP completing just before timeout keeps connection");
    expect(wifi_recovery_poll(&s, 2000000 + WIFI_DHCP_TIMEOUT_US + 1000) ==
               WIFI_ACTION_IDLE,
           "connected station ignores connect timeout");
}

int main(void)
{
    test_backoff_values();
    test_connect_and_association();
    test_disconnect_and_failure_paths();
    test_connect_timeout_without_callback();
    test_late_disconnect_not_double_counted();
    test_connect_timeout_does_not_interrupt_dhcp();

    if (failures != 0) {
        fprintf(stderr, "%d Wi-Fi recovery test failure(s)\n", failures);
        return 1;
    }
    printf("test_wifi_recovery: PASS\n");
    return 0;
}
