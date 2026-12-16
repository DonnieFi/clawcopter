#include <string.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "esp_wifi.h"

#include "app_settings.h"
#include "wifi_manager.h"

static const char *TAG = "wifi_manager";

/* Bounded recovery: exponential backoff between connect attempts and a
 * bounded DHCP wait before dropping an associated-but-unaddressed link. */
#define WIFI_BACKOFF_BASE_US (1000LL * 1000LL)
#define WIFI_BACKOFF_MAX_US (30LL * 1000LL * 1000LL)
#define WIFI_DHCP_TIMEOUT_US (15LL * 1000LL * 1000LL)

static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
static volatile bool s_started;
static volatile bool s_connecting;
static volatile bool s_associated;
static volatile bool s_connected;
static volatile bool s_has_ip;
static uint32_t s_attempts;
static int64_t s_next_attempt_us;
static int64_t s_associated_since_us;
static esp_netif_t *s_sta_netif;

static int64_t backoff_us(uint32_t attempts)
{
    uint32_t shift = attempts > 5U ? 5U : attempts;
    int64_t delay = WIFI_BACKOFF_BASE_US << shift;
    return delay > WIFI_BACKOFF_MAX_US ? WIFI_BACKOFF_MAX_US : delay;
}

static void wifi_event_handler(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    (void)arg;

    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
        taskENTER_CRITICAL(&s_lock);
        s_started = true;
        taskEXIT_CRITICAL(&s_lock);
        return;
    }

    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_CONNECTED) {
        const int64_t now_us = esp_timer_get_time();
        taskENTER_CRITICAL(&s_lock);
        s_connecting = false;
        s_associated = true;
        s_connected = false;
        s_has_ip = false;
        s_associated_since_us = now_us;
        taskEXIT_CRITICAL(&s_lock);
        ESP_LOGI(TAG, "station associated; waiting for IPv4 address");
        return;
    }

    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        const wifi_event_sta_disconnected_t *event = data;
        const int64_t now_us = esp_timer_get_time();
        taskENTER_CRITICAL(&s_lock);
        s_connecting = false;
        s_associated = false;
        s_connected = false;
        s_has_ip = false;
        s_attempts++;
        s_next_attempt_us = now_us + backoff_us(s_attempts);
        taskEXIT_CRITICAL(&s_lock);
        ESP_LOGW(TAG, "station disconnected (reason=%d); recovery scheduled",
                 event != NULL ? event->reason : -1);
        return;
    }

    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        const ip_event_got_ip_t *event = data;
        taskENTER_CRITICAL(&s_lock);
        s_connecting = false;
        s_associated = true;
        s_connected = true;
        s_has_ip = true;
        s_attempts = 0;
        s_next_attempt_us = 0;
        taskEXIT_CRITICAL(&s_lock);
        if (event != NULL) {
            ESP_LOGI(TAG, "station up with IPv4 address " IPSTR,
                     IP2STR(&event->ip_info.ip));
        }
        return;
    }

    if (base == IP_EVENT && id == IP_EVENT_STA_LOST_IP) {
        const int64_t now_us = esp_timer_get_time();
        taskENTER_CRITICAL(&s_lock);
        s_connected = false;
        s_has_ip = false;
        s_associated_since_us = now_us;
        taskEXIT_CRITICAL(&s_lock);
        return;
    }
}

static void wifi_supervisor_task(void *arg)
{
    (void)arg;
    for (;;) {
        enum { SUP_IDLE, SUP_CONNECT, SUP_DISCONNECT } action = SUP_IDLE;
        const int64_t now_us = esp_timer_get_time();

        taskENTER_CRITICAL(&s_lock);
        if (s_started) {
            if (s_associated && !s_connected && !s_has_ip &&
                (now_us - s_associated_since_us) >= WIFI_DHCP_TIMEOUT_US) {
                /* Associated but DHCP did not finish in time: drop the link
                 * before retrying so esp_wifi_connect() is not called while
                 * the station is still associated. */
                s_associated = false;
                s_attempts++;
                s_next_attempt_us = now_us + backoff_us(s_attempts);
                action = SUP_DISCONNECT;
            } else if (!s_associated && !s_connecting &&
                       now_us >= s_next_attempt_us) {
                s_connecting = true;
                action = SUP_CONNECT;
            }
        }
        taskEXIT_CRITICAL(&s_lock);

        if (action == SUP_DISCONNECT) {
            esp_err_t err = esp_wifi_disconnect();
            if (err != ESP_OK && err != ESP_ERR_WIFI_STATE) {
                ESP_LOGW(TAG, "disconnect request failed: %s",
                         esp_err_to_name(err));
            }
        } else if (action == SUP_CONNECT) {
            esp_err_t err = esp_wifi_connect();
            if (err != ESP_OK) {
                ESP_LOGW(TAG, "connect request failed: %s", esp_err_to_name(err));
                taskENTER_CRITICAL(&s_lock);
                s_connecting = false;
                s_attempts++;
                s_next_attempt_us = now_us + backoff_us(s_attempts);
                taskEXIT_CRITICAL(&s_lock);
            }
        }
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}

esp_err_t wifi_manager_start(void)
{

    const size_t ssid_len = strlen(CLAWCOPTER_WIFI_SSID);
    const size_t password_len = strlen(CLAWCOPTER_WIFI_PASSWORD);
    if (ssid_len > sizeof(((wifi_config_t *)0)->sta.ssid) ||
        password_len >= sizeof(((wifi_config_t *)0)->sta.password)) {
        ESP_LOGE(TAG, "Wi-Fi SSID/password length is invalid (values not logged)");
        return ESP_ERR_INVALID_ARG;
    }
    if (password_len > 0 && password_len < 8) {
        ESP_LOGE(TAG, "Wi-Fi password must be empty or at least 8 characters");
        return ESP_ERR_INVALID_ARG;
    }

    s_sta_netif = esp_netif_create_default_wifi_sta();

    wifi_init_config_t init_config = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init_config));

    ESP_ERROR_CHECK(esp_event_handler_register(
        WIFI_EVENT, ESP_EVENT_ANY_ID, wifi_event_handler, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(
        IP_EVENT, IP_EVENT_STA_GOT_IP, wifi_event_handler, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(
        IP_EVENT, IP_EVENT_STA_LOST_IP, wifi_event_handler, NULL));

    wifi_config_t wifi_config = {0};
    memcpy(wifi_config.sta.ssid, CLAWCOPTER_WIFI_SSID, ssid_len);
    memcpy(wifi_config.sta.password, CLAWCOPTER_WIFI_PASSWORD, password_len);
    wifi_config.sta.threshold.authmode =
        password_len > 0 ? WIFI_AUTH_WPA2_PSK : WIFI_AUTH_OPEN;
    wifi_config.sta.pmf_cfg.capable = true;
    wifi_config.sta.pmf_cfg.required = false;
    wifi_config.sta.scan_method = WIFI_ALL_CHANNEL_SCAN;
    wifi_config.sta.sort_method = WIFI_CONNECT_AP_BY_SIGNAL;

    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    if (ssid_len) { ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wifi_config)); }
    else { ESP_ERROR_CHECK(esp_wifi_get_config(WIFI_IF_STA, &wifi_config)); if (!wifi_config.sta.ssid[0]) return ESP_ERR_INVALID_STATE; }
    ESP_ERROR_CHECK(esp_wifi_start());

    BaseType_t created = xTaskCreate(
        wifi_supervisor_task, "wifi_supervisor", 3072, NULL, 4, NULL);
    if (created != pdPASS) {
        return ESP_ERR_NO_MEM;
    }

    ESP_LOGI(TAG, "station configured");
    return ESP_OK;
}

bool wifi_manager_is_connected(void)
{
    return s_connected && s_has_ip;
}

esp_err_t wifi_manager_get_ip_info(esp_netif_ip_info_t *out_info)
{
    if (out_info == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    if (!wifi_manager_is_connected() || s_sta_netif == NULL) {
        return ESP_ERR_INVALID_STATE;
    }
    return esp_netif_get_ip_info(s_sta_netif, out_info);
}

esp_err_t wifi_manager_get_rssi(int *out_rssi)
{
    if (out_rssi == NULL) {
        return ESP_ERR_INVALID_ARG;
    }
    if (!wifi_manager_is_connected()) {
        return ESP_ERR_INVALID_STATE;
    }
    wifi_ap_record_t ap = {0};
    esp_err_t err = esp_wifi_sta_get_ap_info(&ap);
    if (err != ESP_OK) {
        return err;
    }
    *out_rssi = ap.rssi;
    return ESP_OK;
}
