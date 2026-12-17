#include <stdio.h>
#include <string.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "cJSON.h"
#include "esp_app_desc.h"
#include "esp_log.h"
#include "esp_system.h"
#include "esp_timer.h"

#include "app_settings.h"
#include "clawcopter_sim.h"
#include "gateway_recovery.h"
#include "openclaw_adapter.h"
#include "wifi_manager.h"

#include "esp_openclaw_node.h"

static const char *TAG = "openclaw_adapter";

static esp_openclaw_node_handle_t s_node;
static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
static gateway_recovery_t s_recovery;

static gateway_private_auth_t private_auth_kind(void)
{
    switch (app_settings_gateway_auth_kind()) {
    case CLAWCOPTER_AUTH_SETUP_CODE:
        return GATEWAY_AUTH_SETUP_CODE;
    case CLAWCOPTER_AUTH_DEVICE_TOKEN:
        return GATEWAY_AUTH_DEVICE_TOKEN;
    case CLAWCOPTER_AUTH_SHARED_TOKEN:
        return GATEWAY_AUTH_SHARED_TOKEN;
    case CLAWCOPTER_AUTH_PASSWORD:
        return GATEWAY_AUTH_PASSWORD;
    case CLAWCOPTER_AUTH_NONE:
        return GATEWAY_AUTH_NONE;
    case CLAWCOPTER_AUTH_INVALID:
    default:
        return GATEWAY_AUTH_INVALID;
    }
}

static const char *auth_kind_name(clawcopter_auth_kind_t kind)
{
    switch (kind) {
    case CLAWCOPTER_AUTH_NONE:
        return "no-auth";
    case CLAWCOPTER_AUTH_SETUP_CODE:
        return "setup-code";
    case CLAWCOPTER_AUTH_DEVICE_TOKEN:
        return "device-token";
    case CLAWCOPTER_AUTH_SHARED_TOKEN:
        return "shared-token";
    case CLAWCOPTER_AUTH_PASSWORD:
        return "gateway-password";
    default:
        return "invalid";
    }
}

static bool empty_object(const char *json, size_t len)
{
    cJSON *root = cJSON_ParseWithLength(json, len);
    bool valid = cJSON_IsObject(root) && root->child == NULL;
    cJSON_Delete(root);
    return valid;
}

static esp_err_t take_json(cJSON *root, char **out_payload_json,
                           esp_openclaw_node_error_t *out_error)
{
    if (root == NULL) {
        out_error->code = "INTERNAL";
        out_error->message = "failed to allocate JSON payload";
        return ESP_ERR_NO_MEM;
    }
    char *payload = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    if (payload == NULL) {
        out_error->code = "INTERNAL";
        out_error->message = "failed to serialize JSON payload";
        return ESP_ERR_NO_MEM;
    }
    *out_payload_json = payload;
    return ESP_OK;
}

static esp_err_t reject_nonempty_params(const char *command,
                                        const char *params_json,
                                        size_t params_len,
                                        esp_openclaw_node_error_t *out_error)
{
    if (empty_object(params_json, params_len)) {
        return ESP_OK;
    }
    static char message[96];
    snprintf(message, sizeof(message), "%s accepts only {}", command);
    out_error->code = "INVALID_PARAMS";
    out_error->message = message;
    return ESP_ERR_INVALID_ARG;
}

static cJSON *build_device_info(void)
{
    const esp_app_desc_t *app = esp_app_get_description();
    char build[40];
    snprintf(build, sizeof(build), "%s %s", app->date, app->time);

    cJSON *root = cJSON_CreateObject();
    cJSON_AddStringToObject(root, "deviceName", CLAWCOPTER_NODE_DISPLAY_NAME);
    cJSON_AddStringToObject(root, "modelIdentifier", CONFIG_IDF_TARGET);
    cJSON_AddStringToObject(root, "systemName", "ESP-IDF");
    cJSON_AddStringToObject(root, "systemVersion", esp_get_idf_version());
    cJSON_AddStringToObject(root, "appVersion", app->version);
    cJSON_AddStringToObject(root, "appBuild", build);
    cJSON_AddStringToObject(root, "locale", "en-US");
    return root;
}

static cJSON *build_device_status(void)
{
    cJSON *root = cJSON_CreateObject();
    cJSON *battery = cJSON_AddObjectToObject(root, "battery");
    cJSON_AddNullToObject(battery, "level");
    cJSON_AddStringToObject(battery, "state", "unknown");
    cJSON_AddBoolToObject(battery, "lowPowerModeEnabled", false);
    cJSON *thermal = cJSON_AddObjectToObject(root, "thermal");
    cJSON_AddStringToObject(thermal, "state", "nominal");
    cJSON *storage = cJSON_AddObjectToObject(root, "storage");
    cJSON_AddNumberToObject(storage, "totalBytes", 0);
    cJSON_AddNumberToObject(storage, "freeBytes", 0);
    cJSON_AddNumberToObject(storage, "usedBytes", 0);

    const bool wifi = wifi_manager_is_connected();
    cJSON *network = cJSON_AddObjectToObject(root, "network");
    cJSON_AddStringToObject(network, "status", wifi ? "satisfied" : "unsatisfied");
    cJSON_AddBoolToObject(network, "isExpensive", false);
    cJSON_AddBoolToObject(network, "isConstrained", false);
    cJSON *interfaces = cJSON_AddArrayToObject(network, "interfaces");
    if (wifi) {
        cJSON_AddItemToArray(interfaces, cJSON_CreateString("wifi"));
    }
    cJSON_AddNumberToObject(root, "uptimeSeconds",
                            (double)esp_timer_get_time() / 1000000.0);
    return root;
}

static cJSON *build_wifi_status(void)
{
    cJSON *root = cJSON_CreateObject();
    const bool connected = wifi_manager_is_connected();
    cJSON_AddBoolToObject(root, "connected", connected);

    int rssi = 0;
    if (connected && wifi_manager_get_rssi(&rssi) == ESP_OK) {
        cJSON_AddNumberToObject(root, "rssi", rssi);
    } else {
        cJSON_AddNullToObject(root, "rssi");
    }

    esp_netif_ip_info_t info;
    if (connected && wifi_manager_get_ip_info(&info) == ESP_OK) {
        char ip[16];
        char netmask[16];
        char gateway[16];
        esp_ip4addr_ntoa(&info.ip, ip, sizeof(ip));
        esp_ip4addr_ntoa(&info.netmask, netmask, sizeof(netmask));
        esp_ip4addr_ntoa(&info.gw, gateway, sizeof(gateway));
        cJSON_AddStringToObject(root, "ip", ip);
        cJSON_AddStringToObject(root, "netmask", netmask);
        cJSON_AddStringToObject(root, "gateway", gateway);
    }
    cJSON_AddStringToObject(root, "authMode", "unknown");
    return root;
}

static cJSON *build_diagnostics(void)
{
    clawcopter_sim_state_t sim;
    clawcopter_sim_get_state(&sim);

    cJSON *root = cJSON_CreateObject();
    cJSON_AddStringToObject(root, "schema", "clawcopter.diagnostics.v1");
    cJSON_AddBoolToObject(root, "simulated", true);
    cJSON_AddBoolToObject(root, "motorOutputs", false);

    cJSON *device = cJSON_AddObjectToObject(root, "device");
    const char *device_id = s_node != NULL ? esp_openclaw_node_get_device_id(s_node) : NULL;
    cJSON_AddStringToObject(device, "deviceId", device_id != NULL ? device_id : "");
    cJSON_AddStringToObject(device, "modelIdentifier", CONFIG_IDF_TARGET);
    cJSON_AddStringToObject(device, "displayName", CLAWCOPTER_NODE_DISPLAY_NAME);

    cJSON *real = cJSON_AddObjectToObject(root, "real");
    cJSON_AddBoolToObject(real, "wifi", wifi_manager_is_connected());
    cJSON_AddBoolToObject(real, "gateway", openclaw_adapter_is_connected());
    cJSON_AddNumberToObject(real, "uptimeMs",
                            (double)esp_timer_get_time() / 1000.0);
    cJSON_AddNumberToObject(real, "freeHeapBytes", esp_get_free_heap_size());
    cJSON_AddNumberToObject(real, "minFreeHeapBytes",
                            esp_get_minimum_free_heap_size());
    int rssi = 0;
    if (wifi_manager_is_connected() && wifi_manager_get_rssi(&rssi) == ESP_OK) {
        cJSON_AddNumberToObject(real, "rssiDbm", rssi);
    } else {
        cJSON_AddNullToObject(real, "rssiDbm");
    }
    cJSON_AddStringToObject(real, "gatewayAuth",
                            auth_kind_name(app_settings_gateway_auth_kind()));

    cJSON *sim_obj = cJSON_AddObjectToObject(root, "simulation");
    cJSON_AddStringToObject(sim_obj, "estimator", "esp-drone-sensfusion6");
    cJSON_AddBoolToObject(sim_obj, "estimatorReady", sim.estimator_ready);
    cJSON_AddBoolToObject(sim_obj, "commanderReady", sim.commander_ready);
    cJSON_AddNumberToObject(sim_obj, "yawDeg", sim.yaw_deg);
    cJSON_AddNumberToObject(sim_obj, "rollDeg", sim.roll_deg);
    cJSON_AddNumberToObject(sim_obj, "pitchDeg", sim.pitch_deg);
    cJSON_AddNumberToObject(sim_obj, "altitudeM", sim.altitude_m);
    cJSON_AddStringToObject(sim_obj, "phase", sim.flight_phase != NULL ? sim.flight_phase : "unknown");
    cJSON_AddNumberToObject(sim_obj, "samples", sim.samples);
    cJSON_AddNumberToObject(sim_obj, "missedDeadlines", sim.missed_deadlines);
    cJSON *synthetic = cJSON_AddObjectToObject(sim_obj, "syntheticInput");
    cJSON_AddNumberToObject(synthetic, "gyroZDps", sim.synthetic_gyro_z_dps);
    cJSON_AddNumberToObject(synthetic, "accZG", sim.synthetic_acc_z_g);
    return root;
}

static cJSON *build_estimator_payload(void)
{
    clawcopter_sim_state_t sim;
    clawcopter_sim_get_state(&sim);

    cJSON *root = cJSON_CreateObject();
    cJSON_AddStringToObject(root, "schema", "clawcopter.estimator.v1");
    cJSON_AddBoolToObject(root, "simulated", true);
    cJSON_AddBoolToObject(root, "motorOutputs", false);
    cJSON_AddStringToObject(root, "estimator", "esp-drone-sensfusion6");
    cJSON_AddBoolToObject(root, "estimatorReady", sim.estimator_ready);
    cJSON_AddBoolToObject(root, "commanderReady", sim.commander_ready);
    cJSON_AddNumberToObject(root, "yawDeg", sim.yaw_deg);
    cJSON_AddNumberToObject(root, "rollDeg", sim.roll_deg);
    cJSON_AddNumberToObject(root, "pitchDeg", sim.pitch_deg);
    cJSON_AddNumberToObject(root, "altitudeM", sim.altitude_m);
    cJSON_AddStringToObject(root, "phase", sim.flight_phase != NULL ? sim.flight_phase : "unknown");
    cJSON_AddNumberToObject(root, "samples", sim.samples);
    cJSON_AddNumberToObject(root, "missedDeadlines", sim.missed_deadlines);
    return root;
}

static esp_err_t handle_device_info(
    esp_openclaw_node_handle_t node, void *context,
    const esp_openclaw_node_command_invocation_t *invocation,
    const char *params_json, size_t params_len,
    char **out_payload_json, esp_openclaw_node_error_t *out_error)
{
    (void)node; (void)context; (void)invocation;
    esp_err_t err = reject_nonempty_params("device.info", params_json, params_len, out_error);
    if (err != ESP_OK) {
        return err;
    }
    return take_json(build_device_info(), out_payload_json, out_error);
}

static esp_err_t handle_device_status(
    esp_openclaw_node_handle_t node, void *context,
    const esp_openclaw_node_command_invocation_t *invocation,
    const char *params_json, size_t params_len,
    char **out_payload_json, esp_openclaw_node_error_t *out_error)
{
    (void)node; (void)context; (void)invocation;
    esp_err_t err = reject_nonempty_params("device.status", params_json, params_len, out_error);
    if (err != ESP_OK) {
        return err;
    }
    return take_json(build_device_status(), out_payload_json, out_error);
}

static esp_err_t handle_wifi_status(
    esp_openclaw_node_handle_t node, void *context,
    const esp_openclaw_node_command_invocation_t *invocation,
    const char *params_json, size_t params_len,
    char **out_payload_json, esp_openclaw_node_error_t *out_error)
{
    (void)node; (void)context; (void)invocation;
    esp_err_t err = reject_nonempty_params("wifi.status", params_json, params_len, out_error);
    if (err != ESP_OK) {
        return err;
    }
    return take_json(build_wifi_status(), out_payload_json, out_error);
}

static esp_err_t handle_diagnostics(
    esp_openclaw_node_handle_t node, void *context,
    const esp_openclaw_node_command_invocation_t *invocation,
    const char *params_json, size_t params_len,
    char **out_payload_json, esp_openclaw_node_error_t *out_error)
{
    (void)node; (void)context; (void)invocation;
    esp_err_t err = reject_nonempty_params("clawcopter.diagnostics", params_json, params_len, out_error);
    if (err != ESP_OK) {
        return err;
    }
    return take_json(build_diagnostics(), out_payload_json, out_error);
}

static esp_err_t handle_estimator(
    esp_openclaw_node_handle_t node, void *context,
    const esp_openclaw_node_command_invocation_t *invocation,
    const char *params_json, size_t params_len,
    char **out_payload_json, esp_openclaw_node_error_t *out_error)
{
    (void)node; (void)context; (void)invocation;
    esp_err_t err = reject_nonempty_params("clawcopter.estimator", params_json, params_len, out_error);
    if (err != ESP_OK) {
        return err;
    }
    return take_json(build_estimator_payload(), out_payload_json, out_error);
}

static void handle_node_event(
    esp_openclaw_node_handle_t node,
    esp_openclaw_node_event_t event,
    const void *event_data,
    void *user_ctx)
{
    (void)node; (void)user_ctx;
    const int64_t now_ms = esp_timer_get_time() / 1000;

    if (event == ESP_OPENCLAW_NODE_EVENT_CONNECTED) {
        taskENTER_CRITICAL(&s_lock);
        gateway_recovery_on_connected(&s_recovery);
        taskEXIT_CRITICAL(&s_lock);
        ESP_LOGI(TAG, "OpenClaw session connected");
        return;
    }

    const bool private_auth_valid =
        app_settings_gateway_auth_kind() != CLAWCOPTER_AUTH_INVALID;
    taskENTER_CRITICAL(&s_lock);
    gateway_recovery_on_failed(&s_recovery,
                               event == ESP_OPENCLAW_NODE_EVENT_CONNECT_FAILED,
                               private_auth_valid, now_ms);
    const uint32_t backoff = s_recovery.backoff_ms;
    taskEXIT_CRITICAL(&s_lock);

    if (event == ESP_OPENCLAW_NODE_EVENT_CONNECT_FAILED) {
        const esp_openclaw_node_connect_failed_event_t *failed = event_data;
        ESP_LOGW(TAG, "OpenClaw connect failed: reason=%d local_err=%s detail=%s retry_in=%lums",
                 failed != NULL ? (int)failed->reason : -1,
                 failed != NULL ? esp_err_to_name(failed->local_err) : "n/a",
                 failed != NULL && failed->gateway_detail_code != NULL
                     ? failed->gateway_detail_code : "",
                 (unsigned long)backoff);
    } else if (event == ESP_OPENCLAW_NODE_EVENT_DISCONNECTED) {
        const esp_openclaw_node_disconnected_event_t *disc = event_data;
        ESP_LOGW(TAG, "OpenClaw disconnected: reason=%d local_err=%s retry_in=%lums",
                 disc != NULL ? (int)disc->reason : -1,
                 disc != NULL ? esp_err_to_name(disc->local_err) : "n/a",
                 (unsigned long)backoff);
    }
}

static esp_err_t submit_connect_request(bool *out_used_saved)
{
    esp_openclaw_node_connect_request_t request = {0};
    bool use_saved = false;
    gateway_recovery_t snapshot;

    taskENTER_CRITICAL(&s_lock);
    snapshot = s_recovery;
    taskEXIT_CRITICAL(&s_lock);

    const bool has_saved =
        snapshot.prefer_saved && esp_openclaw_node_has_saved_session(s_node);
    const gateway_source_t source = gateway_recovery_choose_source(
        &snapshot, has_saved, private_auth_kind(), &use_saved);
    switch (source) {
    case GATEWAY_SOURCE_SAVED:
        request.source = ESP_OPENCLAW_NODE_CONNECT_SOURCE_SAVED_SESSION;
        break;
    case GATEWAY_SOURCE_SETUP_CODE:
        request.source = ESP_OPENCLAW_NODE_CONNECT_SOURCE_SETUP_CODE;
        request.value = CLAWCOPTER_GATEWAY_SETUP_CODE;
        break;
    case GATEWAY_SOURCE_DEVICE_TOKEN:
        request.source = ESP_OPENCLAW_NODE_CONNECT_SOURCE_DEVICE_TOKEN;
        request.gateway_uri = CLAWCOPTER_GATEWAY_URI;
        request.value = CLAWCOPTER_GATEWAY_DEVICE_TOKEN;
        break;
    case GATEWAY_SOURCE_SHARED_TOKEN:
        request.source = ESP_OPENCLAW_NODE_CONNECT_SOURCE_GATEWAY_TOKEN;
        request.gateway_uri = CLAWCOPTER_GATEWAY_URI;
        request.value = CLAWCOPTER_GATEWAY_SHARED_TOKEN;
        break;
    case GATEWAY_SOURCE_PASSWORD:
        request.source = ESP_OPENCLAW_NODE_CONNECT_SOURCE_GATEWAY_PASSWORD;
        request.gateway_uri = CLAWCOPTER_GATEWAY_URI;
        request.value = CLAWCOPTER_GATEWAY_PASSWORD;
        break;
    case GATEWAY_SOURCE_NONE:
        request.source = ESP_OPENCLAW_NODE_CONNECT_SOURCE_NO_AUTH;
        request.gateway_uri = CLAWCOPTER_GATEWAY_URI;
        request.value = NULL;
        break;
    case GATEWAY_SOURCE_INVALID:
    default:
        ESP_LOGE(TAG, "Gateway settings are incomplete; set a setup code or Gateway URI plus credentials");
        return ESP_ERR_INVALID_STATE;
    }

    taskENTER_CRITICAL(&s_lock);
    gateway_recovery_set_attempt_used_saved(&s_recovery, use_saved);
    taskEXIT_CRITICAL(&s_lock);

    esp_err_t err = esp_openclaw_node_request_connect(s_node, &request);
    if (err != ESP_OK) {
        taskENTER_CRITICAL(&s_lock);
        gateway_recovery_on_submit_error(&s_recovery);
        taskEXIT_CRITICAL(&s_lock);
    }
    *out_used_saved = use_saved;
    return err;
}

static void connect_supervisor_task(void *arg)
{
    (void)arg;
    for (;;) {
        const int64_t now_ms = esp_timer_get_time() / 1000;
        gateway_recovery_t snapshot;
        taskENTER_CRITICAL(&s_lock);
        snapshot = s_recovery;
        taskEXIT_CRITICAL(&s_lock);

        if (gateway_recovery_should_attempt(
                &snapshot, wifi_manager_is_connected(), now_ms)) {
            taskENTER_CRITICAL(&s_lock);
            gateway_recovery_on_connecting(&s_recovery);
            taskEXIT_CRITICAL(&s_lock);

            bool used_saved = false;
            esp_err_t err = submit_connect_request(&used_saved);
            if (err == ESP_OK) {
                ESP_LOGI(TAG, "OpenClaw connect requested (%s)",
                         used_saved ? "saved-session" : auth_kind_name(app_settings_gateway_auth_kind()));
            } else {
                taskENTER_CRITICAL(&s_lock);
                gateway_recovery_on_request_rejected(&s_recovery, now_ms);
                taskEXIT_CRITICAL(&s_lock);
                ESP_LOGW(TAG, "connect request rejected: %s", esp_err_to_name(err));
            }
        }
        vTaskDelay(pdMS_TO_TICKS(200));
    }
}

static esp_err_t register_command_v2(const char *name,
                                     esp_openclaw_node_command_handler_v2_t handler)
{
    esp_openclaw_node_command_v2_t command = {
        .name = name,
        .handler = handler,
        .context = NULL,
    };
    esp_err_t err = esp_openclaw_node_register_command_v2(s_node, &command);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "registering %s failed: %s", name, esp_err_to_name(err));
    }
    return err;
}

static esp_err_t register_capability(const char *capability)
{
    esp_err_t err = esp_openclaw_node_register_capability(s_node, capability);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "registering capability %s failed: %s",
                 capability, esp_err_to_name(err));
    }
    return err;
}

esp_err_t openclaw_adapter_start(void)
{
    gateway_recovery_init(&s_recovery);
    esp_openclaw_node_config_t config;
    esp_openclaw_node_config_init_default(&config);
    config.display_name = CLAWCOPTER_NODE_DISPLAY_NAME;
    config.model_identifier = CONFIG_IDF_TARGET;
    if (CLAWCOPTER_GATEWAY_TLS_SERVER_NAME[0] != '\0') {
        config.tls_common_name = CLAWCOPTER_GATEWAY_TLS_SERVER_NAME;
    }
    config.event_cb = handle_node_event;
    config.event_user_ctx = NULL;

    esp_err_t err = esp_openclaw_node_create(&config, &s_node);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "node create failed: %s", esp_err_to_name(err));
        return err;
    }

    if ((err = register_capability("device")) != ESP_OK ||
        (err = register_capability("wifi")) != ESP_OK ||
        (err = register_capability("clawcopter")) != ESP_OK ||
        (err = register_capability("simulation")) != ESP_OK ||
        (err = register_command_v2("device.info", handle_device_info)) != ESP_OK ||
        (err = register_command_v2("device.status", handle_device_status)) != ESP_OK ||
        (err = register_command_v2("wifi.status", handle_wifi_status)) != ESP_OK ||
        (err = register_command_v2("clawcopter.diagnostics", handle_diagnostics)) != ESP_OK ||
        (err = register_command_v2("clawcopter.estimator", handle_estimator)) != ESP_OK) {
        return err;
    }

    ESP_LOGI(TAG, "node initialized: device_id=%s",
             esp_openclaw_node_get_device_id(s_node));

    BaseType_t created = xTaskCreate(
        connect_supervisor_task, "oc_connect", 4096, NULL, 5, NULL);
    if (created != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}

bool openclaw_adapter_is_connected(void)
{
    bool connected;
    taskENTER_CRITICAL(&s_lock);
    connected = gateway_recovery_is_connected(&s_recovery);
    taskEXIT_CRITICAL(&s_lock);
    return connected;
}
