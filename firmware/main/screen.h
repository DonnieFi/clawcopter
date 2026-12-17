#pragma once

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Optional Claw-Buoy 320x240 ILI9341 status display.
 *
 * The module owns SPI2 and the display control pins when started.
 * It logs milestones and errors through ESP-IDF and never
 * touches the UART.  If the panel or its buffers cannot be initialized,
 * screen_start() returns and subsequent screen_update() calls are harmless
 * no-ops.
 */
void screen_start(void);

/* Thread-safe: records the latest link state and simulated yaw for display. */
void screen_update(bool wifi, bool gateway, float yaw);

#ifdef __cplusplus
}
#endif
