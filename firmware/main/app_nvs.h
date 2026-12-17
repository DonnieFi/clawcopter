#pragma once

#include <stdbool.h>

#include "esp_err.h"

/*
 * Non-destructive NVS initialization for the combined firmware.
 *
 * The ESP-IDF examples commonly erase the whole NVS partition when
 * nvs_flash_init() reports a full, corrupt, or incompatible partition.  That
 * would also erase the OpenClaw device identity and saved Gateway session
 * (the board's pairing).  This wrapper never erases NVS automatically.  When
 * the partition cannot be used it leaves the flash contents untouched so the
 * pairing can still be recovered, and reports a degraded state to the caller.
 */
typedef enum {
    APP_NVS_STATE_READY = 0,
    APP_NVS_STATE_MISSING_PARTITION,
    APP_NVS_STATE_CORRUPT_OR_FULL,
    APP_NVS_STATE_INCOMPATIBLE,
    APP_NVS_STATE_ERROR,
} app_nvs_state_t;

typedef struct {
    app_nvs_state_t state;
    esp_err_t error;
    bool usable;
    bool preserved;
} app_nvs_result_t;

const char *app_nvs_state_name(app_nvs_state_t state);

/* Initializes the default NVS partition without erasing it. Never logs or
 * returns credential or NVS content values. */
app_nvs_result_t app_nvs_init_non_destructive(void);
