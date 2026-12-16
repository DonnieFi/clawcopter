#pragma once

#include <stdbool.h>
#include "esp_err.h"
#include "esp_netif.h"

esp_err_t wifi_manager_start(void);
bool wifi_manager_is_connected(void);
esp_err_t wifi_manager_get_rssi(int *out_rssi);
esp_err_t wifi_manager_get_ip_info(esp_netif_ip_info_t *out_info);
