#pragma once

#include <stdbool.h>
#include <stdint.h>

/* Pure Wi-Fi recovery policy: bounded exponential backoff, DHCP timeout, and
 * disconnect/reconnect scheduling. Shared with host tests so failures can be
 * exercised without a radio. */
#define WIFI_BACKOFF_BASE_US (1000LL * 1000LL)
#define WIFI_BACKOFF_MAX_US (30LL * 1000LL * 1000LL)
#define WIFI_CONNECT_TIMEOUT_US (10LL * 1000LL * 1000LL)
#define WIFI_DHCP_TIMEOUT_US (15LL * 1000LL * 1000LL)

typedef enum {
    WIFI_ACTION_IDLE = 0,
    WIFI_ACTION_CONNECT,
    WIFI_ACTION_DISCONNECT,
} wifi_action_t;

typedef struct {
    bool started;
    bool connecting;
    bool associated;
    bool connected;
    bool has_ip;
    bool disconnect_accounted;
    uint32_t attempts;
    int64_t next_attempt_us;
    int64_t connecting_since_us;
    int64_t associated_since_us;
} wifi_recovery_t;

int64_t wifi_recovery_backoff_us(uint32_t attempts);
void wifi_recovery_init(wifi_recovery_t *state);
void wifi_recovery_on_started(wifi_recovery_t *state);
void wifi_recovery_on_associated(wifi_recovery_t *state, int64_t now_us);
void wifi_recovery_on_disconnected(wifi_recovery_t *state, int64_t now_us);
void wifi_recovery_on_got_ip(wifi_recovery_t *state, int64_t now_us);
void wifi_recovery_on_lost_ip(wifi_recovery_t *state, int64_t now_us);
wifi_action_t wifi_recovery_poll(wifi_recovery_t *state, int64_t now_us);
void wifi_recovery_on_connect_rejected(wifi_recovery_t *state, int64_t now_us);
bool wifi_recovery_is_connected(const wifi_recovery_t *state);
