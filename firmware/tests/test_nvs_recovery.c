#include <stdarg.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

#include "app_nvs.h"
#include "esp_err.h"

static esp_err_t fake_init_result;
static int erase_calls;
static int deinit_calls;
static char log_buffer[1024];

esp_err_t nvs_flash_init(void)
{
    return fake_init_result;
}

esp_err_t nvs_flash_erase(void)
{
    erase_calls++;
    return ESP_OK;
}

esp_err_t nvs_flash_deinit(void)
{
    deinit_calls++;
    return ESP_OK;
}

const char *esp_err_to_name(esp_err_t err)
{
    switch (err) {
    case ESP_OK:
        return "ESP_OK";
    case ESP_FAIL:
        return "ESP_FAIL";
    case ESP_ERR_NOT_FOUND:
        return "ESP_ERR_NOT_FOUND";
    case ESP_ERR_NVS_NO_FREE_PAGES:
        return "ESP_ERR_NVS_NO_FREE_PAGES";
    case ESP_ERR_NVS_PART_NOT_FOUND:
        return "ESP_ERR_NVS_PART_NOT_FOUND";
    case ESP_ERR_NVS_NEW_VERSION_FOUND:
        return "ESP_ERR_NVS_NEW_VERSION_FOUND";
    default:
        return "UNKNOWN";
    }
}

void test_log_capture(const char *fmt, ...)
{
    size_t used = strlen(log_buffer);
    if (used >= sizeof(log_buffer) - 1U) {
        return;
    }
    va_list args;
    va_start(args, fmt);
    vsnprintf(log_buffer + used, sizeof(log_buffer) - used, fmt, args);
    va_end(args);
}

static int failures;

static void expect(bool condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        failures++;
    }
}

static void reset_fake(esp_err_t result)
{
    fake_init_result = result;
    erase_calls = 0;
    deinit_calls = 0;
    log_buffer[0] = '\0';
}

static void assert_never_logs_secrets(void)
{
    const char *forbidden[] = {
        "device_seed", "session_", "dev_tok", "op_dev_tok",
        "password", "ssid", "token=", "secret",
    };
    for (size_t i = 0; i < sizeof(forbidden) / sizeof(forbidden[0]); ++i) {
        expect(strstr(log_buffer, forbidden[i]) == NULL,
               "NVS recovery log must not contain secret-like content");
    }
}

int main(void)
{
    app_nvs_result_t r;

    reset_fake(ESP_OK);
    r = app_nvs_init_non_destructive();
    expect(r.usable, "ESP_OK is usable");
    expect(r.state == APP_NVS_STATE_READY, "ESP_OK state ready");
    expect(r.preserved, "ESP_OK preserved flag");
    expect(erase_calls == 0, "ESP_OK does not erase");
    expect(log_buffer[0] == '\0', "ESP_OK logs nothing");
    expect(strcmp(app_nvs_state_name(r.state), "ready") == 0, "state name ready");

    reset_fake(ESP_ERR_NOT_FOUND);
    r = app_nvs_init_non_destructive();
    expect(!r.usable && r.state == APP_NVS_STATE_MISSING_PARTITION,
           "missing partition handled");
    expect(r.preserved && erase_calls == 0, "missing partition not erased");
    expect(strstr(log_buffer, "missing") != NULL, "missing partition logged safely");
    assert_never_logs_secrets();

    reset_fake(ESP_ERR_NVS_PART_NOT_FOUND);
    r = app_nvs_init_non_destructive();
    expect(!r.usable && r.state == APP_NVS_STATE_MISSING_PARTITION,
           "NVS partition-not-found handled");
    expect(r.preserved && erase_calls == 0, "partition-not-found not erased");
    assert_never_logs_secrets();

    reset_fake(ESP_ERR_NVS_NO_FREE_PAGES);
    r = app_nvs_init_non_destructive();
    expect(!r.usable && r.state == APP_NVS_STATE_CORRUPT_OR_FULL,
           "corrupt/full partition handled");
    expect(r.preserved && erase_calls == 0 && deinit_calls == 0,
           "corrupt/full partition preserved without erase or destructive reset");
    expect(strstr(log_buffer, "ESP_ERR_NVS_NO_FREE_PAGES") != NULL,
           "corrupt/full error name logged");
    assert_never_logs_secrets();

    reset_fake(ESP_ERR_NVS_NEW_VERSION_FOUND);
    r = app_nvs_init_non_destructive();
    expect(!r.usable && r.state == APP_NVS_STATE_INCOMPATIBLE,
           "incompatible partition handled");
    expect(r.preserved && erase_calls == 0, "incompatible partition not erased");
    assert_never_logs_secrets();

    reset_fake(ESP_FAIL);
    r = app_nvs_init_non_destructive();
    expect(!r.usable && r.state == APP_NVS_STATE_ERROR,
           "generic error handled");
    expect(r.preserved && erase_calls == 0, "generic error not erased");
    expect(strcmp(app_nvs_state_name(r.state), "error") == 0, "state name error");
    assert_never_logs_secrets();

    if (failures != 0) {
        fprintf(stderr, "%d NVS recovery test failure(s)\n", failures);
        return 1;
    }
    printf("test_nvs_recovery: PASS\n");
    return 0;
}
