#include <string.h>

#include "app_settings.h"

static bool nonempty(const char *value)
{
    return value != NULL && value[0] != '\0';
}

bool app_settings_wifi_configured(void)
{
    return nonempty(CLAWCOPTER_WIFI_SSID);
}

clawcopter_auth_kind_t app_settings_gateway_auth_kind(void)
{
    if (nonempty(CLAWCOPTER_GATEWAY_SETUP_CODE)) {
        return CLAWCOPTER_AUTH_SETUP_CODE;
    }
    if (!nonempty(CLAWCOPTER_GATEWAY_URI)) {
        return CLAWCOPTER_AUTH_INVALID;
    }
    if (nonempty(CLAWCOPTER_GATEWAY_DEVICE_TOKEN)) {
        return CLAWCOPTER_AUTH_DEVICE_TOKEN;
    }
    if (nonempty(CLAWCOPTER_GATEWAY_SHARED_TOKEN)) {
        return CLAWCOPTER_AUTH_SHARED_TOKEN;
    }
    if (nonempty(CLAWCOPTER_GATEWAY_PASSWORD)) {
        return CLAWCOPTER_AUTH_PASSWORD;
    }
    return CLAWCOPTER_AUTH_NONE;
}
