#pragma once

#include <stdbool.h>
#include "esp_err.h"

esp_err_t openclaw_adapter_start(void);
bool openclaw_adapter_is_connected(void);
