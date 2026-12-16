#pragma once

#include <stdbool.h>

#include "settings.h"

#ifndef CLAWCOPTER_WIFI_SSID
#define CLAWCOPTER_WIFI_SSID ""
#endif
#ifndef CLAWCOPTER_WIFI_PASSWORD
#define CLAWCOPTER_WIFI_PASSWORD ""
#endif
#ifndef CLAWCOPTER_GATEWAY_URI
#define CLAWCOPTER_GATEWAY_URI ""
#endif
#ifndef CLAWCOPTER_GATEWAY_SETUP_CODE
#define CLAWCOPTER_GATEWAY_SETUP_CODE ""
#endif
#ifndef CLAWCOPTER_GATEWAY_DEVICE_TOKEN
#define CLAWCOPTER_GATEWAY_DEVICE_TOKEN ""
#endif
#ifndef CLAWCOPTER_GATEWAY_SHARED_TOKEN
#define CLAWCOPTER_GATEWAY_SHARED_TOKEN ""
#endif
#ifndef CLAWCOPTER_GATEWAY_PASSWORD
#define CLAWCOPTER_GATEWAY_PASSWORD ""
#endif
#ifndef CLAWCOPTER_GATEWAY_TLS_SERVER_NAME
#define CLAWCOPTER_GATEWAY_TLS_SERVER_NAME ""
#endif
#ifndef CLAWCOPTER_NODE_DISPLAY_NAME
#define CLAWCOPTER_NODE_DISPLAY_NAME "ClawCopter Sim"
#endif

typedef enum {
    CLAWCOPTER_AUTH_NONE = 0,
    CLAWCOPTER_AUTH_SETUP_CODE,
    CLAWCOPTER_AUTH_DEVICE_TOKEN,
    CLAWCOPTER_AUTH_SHARED_TOKEN,
    CLAWCOPTER_AUTH_PASSWORD,
    CLAWCOPTER_AUTH_INVALID,
} clawcopter_auth_kind_t;

/* Validate non-secret configuration shape at boot. Never returns or logs a
 * credential value. */
clawcopter_auth_kind_t app_settings_gateway_auth_kind(void);
bool app_settings_wifi_configured(void);
