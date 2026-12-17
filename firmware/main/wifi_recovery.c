#include "wifi_recovery.h"

#include <stddef.h>

int64_t wifi_recovery_backoff_us(uint32_t attempts)
{
    uint32_t shift = attempts > 5U ? 5U : attempts;
    int64_t delay = WIFI_BACKOFF_BASE_US << shift;
    return delay > WIFI_BACKOFF_MAX_US ? WIFI_BACKOFF_MAX_US : delay;
}

void wifi_recovery_init(wifi_recovery_t *state)
{
    if (state == NULL) {
        return;
    }
    *state = (wifi_recovery_t){0};
}

void wifi_recovery_on_started(wifi_recovery_t *state)
{
    if (state == NULL) {
        return;
    }
    state->started = true;
}

void wifi_recovery_on_associated(wifi_recovery_t *state, int64_t now_us)
{
    if (state == NULL) {
        return;
    }
    state->connecting = false;
    state->associated = true;
    state->connected = false;
    state->has_ip = false;
    state->associated_since_us = now_us;
}

void wifi_recovery_on_disconnected(wifi_recovery_t *state, int64_t now_us)
{
    if (state == NULL) {
        return;
    }
    state->connecting = false;
    state->associated = false;
    state->connected = false;
    state->has_ip = false;
    if (state->disconnect_accounted) {
        /* The supervisor already counted this attempt and scheduled the retry
         * when it requested the disconnect. Do not double the backoff. */
        state->disconnect_accounted = false;
        return;
    }
    state->attempts++;
    state->next_attempt_us = now_us + wifi_recovery_backoff_us(state->attempts);
}

void wifi_recovery_on_got_ip(wifi_recovery_t *state, int64_t now_us)
{
    (void)now_us;
    if (state == NULL) {
        return;
    }
    state->connecting = false;
    state->associated = true;
    state->connected = true;
    state->has_ip = true;
    state->disconnect_accounted = false;
    state->attempts = 0;
    state->next_attempt_us = 0;
}

void wifi_recovery_on_lost_ip(wifi_recovery_t *state, int64_t now_us)
{
    if (state == NULL) {
        return;
    }
    state->connected = false;
    state->has_ip = false;
    state->associated_since_us = now_us;
}

wifi_action_t wifi_recovery_poll(wifi_recovery_t *state, int64_t now_us)
{
    if (state == NULL || !state->started) {
        return WIFI_ACTION_IDLE;
    }
    if (state->associated && !state->connected && !state->has_ip &&
        (now_us - state->associated_since_us) >= WIFI_DHCP_TIMEOUT_US) {
        /* Associated but DHCP did not finish in time: drop the link before
         * retrying so esp_wifi_connect() is not called while associated. */
        state->associated = false;
        state->attempts++;
        state->next_attempt_us = now_us + wifi_recovery_backoff_us(state->attempts);
        state->disconnect_accounted = true;
        return WIFI_ACTION_DISCONNECT;
    }
    if (state->connecting && !state->associated &&
        (now_us - state->connecting_since_us) >= WIFI_CONNECT_TIMEOUT_US) {
        /* The connect request was accepted but no STA_CONNECTED or
         * STA_DISCONNECTED event arrived. Bound the wait so the station can
         * retry instead of staying "connecting" forever. */
        state->connecting = false;
        state->attempts++;
        state->next_attempt_us = now_us + wifi_recovery_backoff_us(state->attempts);
        state->disconnect_accounted = true;
        return WIFI_ACTION_DISCONNECT;
    }
    if (!state->associated && !state->connecting &&
        now_us >= state->next_attempt_us) {
        state->connecting = true;
        state->connecting_since_us = now_us;
        state->disconnect_accounted = false;
        return WIFI_ACTION_CONNECT;
    }
    return WIFI_ACTION_IDLE;
}

void wifi_recovery_on_connect_rejected(wifi_recovery_t *state, int64_t now_us)
{
    if (state == NULL) {
        return;
    }
    state->connecting = false;
    state->attempts++;
    state->next_attempt_us = now_us + wifi_recovery_backoff_us(state->attempts);
}

bool wifi_recovery_is_connected(const wifi_recovery_t *state)
{
    return state != NULL && state->connected && state->has_ip;
}
