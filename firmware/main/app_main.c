#include <stdbool.h>
#include <stdint.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_err.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"

#include "commander.h"
#include "platform.h"
#include "system.h"

#include "app_nvs.h"
#include "clawcopter_sim.h"
#include "openclaw_adapter.h"
#include "wifi_manager.h"

#if CONFIG_CLAWCOPTER_SCREEN
#include "screen.h"
#endif

static const char *TAG = "clawcopter";

void app_main(void)
{
    app_nvs_result_t nvs = app_nvs_init_non_destructive();
    if (!nvs.usable) {
        ESP_LOGW(TAG,
                 "NVS unavailable (%s): continuing without persistence; saved pairing preserved",
                 app_nvs_state_name(nvs.state));
    }
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    if (platformInit() == false) {
        ESP_LOGE(TAG, "platform profile did not initialize; halting");
        for (;;) {
            vTaskDelay(pdMS_TO_TICKS(1000));
        }
    }

    /* ESP-Drone portable-safe profile: starts the real commander/comm/param
     * modules with no stabilizer, motor outputs, or CRTP radio transport. */
    systemLaunch();

    for (int i = 0; i < 50 && !commanderTest(); i++) {
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    if (!commanderTest()) {
        ESP_LOGW(TAG, "ESP-Drone commander did not report ready before timeout");
    }

    /* Real ESP-Drone sensfusion6 estimator driven by synthetic IMU samples. */
    clawcopter_sim_start();

    esp_err_t err = wifi_manager_start();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Wi-Fi start failed: %s", esp_err_to_name(err));
    }

    if (nvs.usable) {
        err = openclaw_adapter_start();
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "OpenClaw node start failed: %s", esp_err_to_name(err));
        }
    } else {
        ESP_LOGW(TAG, "OpenClaw node not started: persistent NVS unavailable");
    }

#if CONFIG_CLAWCOPTER_SCREEN
    screen_start();
#endif

    for (;;) {
        const bool wifi = wifi_manager_is_connected();
        const bool gateway = openclaw_adapter_is_connected();
        const float yaw = clawcopter_sim_get_yaw();
#if CONFIG_CLAWCOPTER_SCREEN
        screen_update(wifi, gateway, yaw);
#else
        (void)wifi;
        (void)gateway;
        (void)yaw;
#endif
        vTaskDelay(pdMS_TO_TICKS(CONFIG_CLAWCOPTER_SCREEN_UPDATE_MS));
    }
}
