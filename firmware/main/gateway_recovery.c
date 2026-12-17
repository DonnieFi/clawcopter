#include "gateway_recovery.h"

#include <stddef.h>

void gateway_recovery_init(gateway_recovery_t *recovery)
{
    if (recovery == NULL) {
        return;
    }
    recovery->state = GATEWAY_STATE_IDLE;
    recovery->prefer_saved = true;
    recovery->attempt_used_saved = false;
    recovery->backoff_ms = GATEWAY_RETRY_BACKOFF_INITIAL_MS;
    recovery->retry_at_ms = 0;
}

uint32_t gateway_recovery_next_backoff(uint32_t current_ms)
{
    if (current_ms >= GATEWAY_RETRY_BACKOFF_MAX_MS) {
        return GATEWAY_RETRY_BACKOFF_MAX_MS;
    }
    if (current_ms > GATEWAY_RETRY_BACKOFF_MAX_MS / 2U) {
        return GATEWAY_RETRY_BACKOFF_MAX_MS;
    }
    return current_ms * 2U;
}

void gateway_recovery_on_connected(gateway_recovery_t *recovery)
{
    if (recovery == NULL) {
        return;
    }
    recovery->state = GATEWAY_STATE_CONNECTED;
    recovery->prefer_saved = true;
    recovery->attempt_used_saved = false;
    recovery->backoff_ms = GATEWAY_RETRY_BACKOFF_INITIAL_MS;
}

void gateway_recovery_on_failed(gateway_recovery_t *recovery,
                                bool connect_failed,
                                bool private_auth_valid,
                                int64_t now_ms)
{
    if (recovery == NULL) {
        return;
    }
    recovery->state = GATEWAY_STATE_IDLE;
    if (connect_failed && recovery->attempt_used_saved) {
        /* Saved session is stale or rejected: retry with compiled-in settings
         * when they are usable, otherwise leave saved-session preference on. */
        recovery->prefer_saved = !private_auth_valid;
    }
    recovery->backoff_ms = gateway_recovery_next_backoff(recovery->backoff_ms);
    recovery->retry_at_ms = now_ms + (int64_t)recovery->backoff_ms;
}

bool gateway_recovery_should_attempt(const gateway_recovery_t *recovery,
                                     bool wifi_connected,
                                     int64_t now_ms)
{
    if (recovery == NULL) {
        return false;
    }
    return wifi_connected && recovery->state == GATEWAY_STATE_IDLE &&
           now_ms >= recovery->retry_at_ms;
}

void gateway_recovery_on_connecting(gateway_recovery_t *recovery)
{
    if (recovery == NULL) {
        return;
    }
    recovery->state = GATEWAY_STATE_CONNECTING;
}

void gateway_recovery_on_request_rejected(gateway_recovery_t *recovery,
                                          int64_t now_ms)
{
    if (recovery == NULL) {
        return;
    }
    recovery->state = GATEWAY_STATE_IDLE;
    recovery->backoff_ms = gateway_recovery_next_backoff(recovery->backoff_ms);
    recovery->retry_at_ms = now_ms + (int64_t)recovery->backoff_ms;
}

gateway_source_t gateway_recovery_choose_source(
    const gateway_recovery_t *recovery,
    bool has_saved_session,
    gateway_private_auth_t private_auth,
    bool *out_used_saved)
{
    if (out_used_saved != NULL) {
        *out_used_saved = false;
    }
    if (recovery == NULL) {
        return GATEWAY_SOURCE_INVALID;
    }
    if (recovery->prefer_saved && has_saved_session) {
        if (out_used_saved != NULL) {
            *out_used_saved = true;
        }
        return GATEWAY_SOURCE_SAVED;
    }
    switch (private_auth) {
    case GATEWAY_AUTH_SETUP_CODE:
        return GATEWAY_SOURCE_SETUP_CODE;
    case GATEWAY_AUTH_DEVICE_TOKEN:
        return GATEWAY_SOURCE_DEVICE_TOKEN;
    case GATEWAY_AUTH_SHARED_TOKEN:
        return GATEWAY_SOURCE_SHARED_TOKEN;
    case GATEWAY_AUTH_PASSWORD:
        return GATEWAY_SOURCE_PASSWORD;
    case GATEWAY_AUTH_NONE:
        return GATEWAY_SOURCE_NONE;
    case GATEWAY_AUTH_INVALID:
    default:
        return GATEWAY_SOURCE_INVALID;
    }
}

void gateway_recovery_set_attempt_used_saved(gateway_recovery_t *recovery,
                                             bool used_saved)
{
    if (recovery == NULL) {
        return;
    }
    recovery->attempt_used_saved = used_saved;
}

void gateway_recovery_on_submit_error(gateway_recovery_t *recovery)
{
    if (recovery == NULL) {
        return;
    }
    recovery->attempt_used_saved = false;
}

bool gateway_recovery_is_connected(const gateway_recovery_t *recovery)
{
    return recovery != NULL && recovery->state == GATEWAY_STATE_CONNECTED;
}
