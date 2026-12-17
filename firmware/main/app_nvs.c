#include "app_nvs.h"

#include "esp_log.h"
#include "nvs_flash.h"

static const char *TAG = "app_nvs";

const char *app_nvs_state_name(app_nvs_state_t state)
{
    switch (state) {
    case APP_NVS_STATE_READY:
        return "ready";
    case APP_NVS_STATE_MISSING_PARTITION:
        return "missing-partition";
    case APP_NVS_STATE_CORRUPT_OR_FULL:
        return "corrupt-or-full";
    case APP_NVS_STATE_INCOMPATIBLE:
        return "incompatible-format";
    case APP_NVS_STATE_ERROR:
    default:
        return "error";
    }
}

app_nvs_result_t app_nvs_init_non_destructive(void)
{
    app_nvs_result_t result = {
        .state = APP_NVS_STATE_ERROR,
        .error = ESP_FAIL,
        .usable = false,
        .preserved = true,
    };

    esp_err_t err = nvs_flash_init();
    result.error = err;
    if (err == ESP_OK) {
        result.state = APP_NVS_STATE_READY;
        result.usable = true;
        return result;
    }

    if (err == ESP_ERR_NOT_FOUND || err == ESP_ERR_NVS_PART_NOT_FOUND) {
        result.state = APP_NVS_STATE_MISSING_PARTITION;
        ESP_LOGW(TAG,
                 "NVS partition missing (%s); continuing without persistence, saved pairing left untouched",
                 esp_err_to_name(err));
        return result;
    }

    if (err == ESP_ERR_NVS_NO_FREE_PAGES) {
        result.state = APP_NVS_STATE_CORRUPT_OR_FULL;
        ESP_LOGW(TAG,
                 "NVS partition needs recovery (%s); not erasing, saved pairing preserved",
                 esp_err_to_name(err));
        return result;
    }

    if (err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        result.state = APP_NVS_STATE_INCOMPATIBLE;
        ESP_LOGW(TAG,
                 "NVS partition format is incompatible (%s); not erasing, saved pairing preserved",
                 esp_err_to_name(err));
        return result;
    }

    ESP_LOGE(TAG,
             "NVS initialization failed (%s); not erasing, saved pairing preserved",
             esp_err_to_name(err));
    return result;
}
