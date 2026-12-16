/*
 * Example private settings for the ClawCopter combined firmware.
 *
 * Copy this file to an untracked location (default: firmware/private/settings.h)
 * and fill in real values there. Never commit the filled-in file.
 *
 * Gateway auth precedence:
 *   1. CLAWCOPTER_GATEWAY_SETUP_CODE (setup code embeds the Gateway URI)
 *   2. CLAWCOPTER_GATEWAY_DEVICE_TOKEN + CLAWCOPTER_GATEWAY_URI
 *   3. CLAWCOPTER_GATEWAY_SHARED_TOKEN + CLAWCOPTER_GATEWAY_URI
 *   4. CLAWCOPTER_GATEWAY_PASSWORD + CLAWCOPTER_GATEWAY_URI
 *   5. No-auth WebSocket when CLAWCOPTER_GATEWAY_URI is set and no secret is set
 */
#pragma once

#define CLAWCOPTER_WIFI_SSID ""
#define CLAWCOPTER_WIFI_PASSWORD ""

#define CLAWCOPTER_GATEWAY_URI ""
#define CLAWCOPTER_GATEWAY_SETUP_CODE ""
#define CLAWCOPTER_GATEWAY_DEVICE_TOKEN ""
#define CLAWCOPTER_GATEWAY_SHARED_TOKEN ""
#define CLAWCOPTER_GATEWAY_PASSWORD ""

/* Optional TLS server-name override for private CA / relay deployments. */
#define CLAWCOPTER_GATEWAY_TLS_SERVER_NAME ""

/* Human-readable node name shown in the OpenClaw Gateway. */
#define CLAWCOPTER_NODE_DISPLAY_NAME "ClawCopter Sim"
