#pragma once

#include <stdbool.h>
#include <stdint.h>

/* Pure reconnect/failure policy shared by the firmware adapter and host tests.
 * Keeping this independent of ESP-IDF lets reconnect and failure handling be
 * tested without hardware. */
typedef enum {
    GATEWAY_STATE_IDLE = 0,
    GATEWAY_STATE_CONNECTING,
    GATEWAY_STATE_CONNECTED,
} gateway_state_t;

typedef enum {
    GATEWAY_AUTH_NONE = 0,
    GATEWAY_AUTH_SETUP_CODE,
    GATEWAY_AUTH_DEVICE_TOKEN,
    GATEWAY_AUTH_SHARED_TOKEN,
    GATEWAY_AUTH_PASSWORD,
    GATEWAY_AUTH_INVALID,
} gateway_private_auth_t;

typedef enum {
    GATEWAY_SOURCE_SAVED = 0,
    GATEWAY_SOURCE_SETUP_CODE,
    GATEWAY_SOURCE_DEVICE_TOKEN,
    GATEWAY_SOURCE_SHARED_TOKEN,
    GATEWAY_SOURCE_PASSWORD,
    GATEWAY_SOURCE_NONE,
    GATEWAY_SOURCE_INVALID,
} gateway_source_t;

#define GATEWAY_RETRY_BACKOFF_INITIAL_MS 1000U
#define GATEWAY_RETRY_BACKOFF_MAX_MS 30000U

typedef struct {
    gateway_state_t state;
    bool prefer_saved;
    bool attempt_used_saved;
    uint32_t backoff_ms;
    int64_t retry_at_ms;
} gateway_recovery_t;

void gateway_recovery_init(gateway_recovery_t *recovery);
uint32_t gateway_recovery_next_backoff(uint32_t current_ms);
void gateway_recovery_on_connected(gateway_recovery_t *recovery);
/* connect_failed distinguishes a rejected/failed connect attempt from a
 * disconnect of a live session. private_auth_valid is false when the
 * compiled-in Gateway settings are incomplete. */
void gateway_recovery_on_failed(gateway_recovery_t *recovery,
                                bool connect_failed,
                                bool private_auth_valid,
                                int64_t now_ms);
bool gateway_recovery_should_attempt(const gateway_recovery_t *recovery,
                                     bool wifi_connected,
                                     int64_t now_ms);
void gateway_recovery_on_connecting(gateway_recovery_t *recovery);
void gateway_recovery_on_request_rejected(gateway_recovery_t *recovery,
                                          int64_t now_ms);
gateway_source_t gateway_recovery_choose_source(
    const gateway_recovery_t *recovery,
    bool has_saved_session,
    gateway_private_auth_t private_auth,
    bool *out_used_saved);
void gateway_recovery_set_attempt_used_saved(gateway_recovery_t *recovery,
                                             bool used_saved);
void gateway_recovery_on_submit_error(gateway_recovery_t *recovery);
bool gateway_recovery_is_connected(const gateway_recovery_t *recovery);
