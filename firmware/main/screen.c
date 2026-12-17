#include "screen.h"

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "driver/gpio.h"
#include "driver/ledc.h"
#include "esp_check.h"

static const char *TAG = "lcd";
#include "driver/spi_master.h"
#include "esp_heap_caps.h"
#include "esp_lcd_panel_io.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

/*
 * Claw-Buoy / Freenove WROOM display wiring (same board pack as the trap
 * firmware reference).  These outputs avoid boot strapping pins, flash
 * GPIO6-11, UART0, and the board's I2C pins.  GPIO17 drives the LED;
 * the XPT2046 touch controller is not used.
 */
#define SCREEN_TFT_SCK   18
#define SCREEN_TFT_MOSI  23
#define SCREEN_TOUCH_CS  33
#define SCREEN_LED       17
#define SCREEN_TFT_CS    27
#define SCREEN_TFT_DC    26
#define SCREEN_TFT_RESET 25

#define SCREEN_WIDTH  320
#define SCREEN_HEIGHT 240
#define SCREEN_STRIP_HEIGHT 20
#define SCREEN_STRIP_BYTES (SCREEN_WIDTH * SCREEN_STRIP_HEIGHT * 2)

#define SCREEN_SPI_HOST SPI2_HOST
#define SCREEN_SPI_HZ   10000000

static portMUX_TYPE s_state_lock = portMUX_INITIALIZER_UNLOCKED;
static bool s_wifi;
static bool s_gateway;
static float s_yaw;
static bool s_dirty = true;

static bool s_started;
#define SCREEN_STACK_BYTES 4096
#define DMA_CAPS (MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL)
_Static_assert(SCREEN_STRIP_BYTES == 12800, "unexpected strip size");
static esp_lcd_panel_io_handle_t s_io;
static SemaphoreHandle_t s_flush_done;
static uint16_t *s_framebuffer;
static bool s_flush_pending;

/* ------------------------------------------------------------------------- */
/* Drawing surface (one horizontal strip at a time)                          */
/* ------------------------------------------------------------------------- */

static uint16_t *s_strip;
static int s_strip_y0;
static int s_strip_y1;

static inline uint16_t rgb565(uint8_t r, uint8_t g, uint8_t b)
{
    return (uint16_t)(((r & 0xF8u) << 8) | ((g & 0xFCu) << 3) | (b >> 3));
}

#define C_BG        rgb565(8, 19, 31)
#define C_PANEL     rgb565(14, 30, 45)
#define C_PANEL_EDG rgb565(32, 86, 110)
#define C_WHITE     rgb565(238, 246, 250)
#define C_DIM       rgb565(126, 157, 176)
#define C_CYAN      rgb565(48, 196, 214)
#define C_AMBER     rgb565(255, 176, 48)
#define C_ORANGE    rgb565(239, 119, 89)
#define C_GREEN     rgb565(68, 210, 132)
#define C_RED       rgb565(244, 86, 92)
#define C_ARM       rgb565(152, 176, 190)
#define C_ARM_DARK  rgb565(58, 78, 94)
#define C_ROTOR     rgb565(22, 48, 68)
#define C_ROTOR_RIM rgb565(66, 150, 176)
#define C_RING      rgb565(24, 58, 78)
#define C_DARK      rgb565(5, 12, 20)

static inline void put_pixel(int x, int y, uint16_t color)
{
    if (x < 0 || x >= SCREEN_WIDTH || y < s_strip_y0 || y >= s_strip_y1) {
        return;
    }
    s_strip[(y - s_strip_y0) * SCREEN_WIDTH + x] = color;
}

static void fill_rect(int x, int y, int w, int h, uint16_t color)
{
    if (w <= 0 || h <= 0) {
        return;
    }
    int x0 = x < 0 ? 0 : x;
    int y0 = y < s_strip_y0 ? s_strip_y0 : y;
    int x1 = x + w > SCREEN_WIDTH ? SCREEN_WIDTH : x + w;
    int y1 = y + h > s_strip_y1 ? s_strip_y1 : y + h;
    for (int yy = y0; yy < y1; ++yy) {
        uint16_t *row = &s_strip[(yy - s_strip_y0) * SCREEN_WIDTH];
        for (int xx = x0; xx < x1; ++xx) {
            row[xx] = color;
        }
    }
}

static void rect_outline(int x, int y, int w, int h, uint16_t color)
{
    fill_rect(x, y, w, 1, color);
    fill_rect(x, y + h - 1, w, 1, color);
    fill_rect(x, y, 1, h, color);
    fill_rect(x + w - 1, y, 1, h, color);
}

static void draw_line(int x0, int y0, int x1, int y1, uint16_t color)
{
    int dx = x1 - x0;
    int dy = y1 - y0;
    int sx = dx < 0 ? -1 : 1;
    int sy = dy < 0 ? -1 : 1;
    if (dx < 0) {
        dx = -dx;
    }
    if (dy < 0) {
        dy = -dy;
    }

    int err = dx - dy;
    for (;;) {
        put_pixel(x0, y0, color);
        if (x0 == x1 && y0 == y1) {
            break;
        }
        int e2 = err * 2;
        if (e2 > -dy) {
            err -= dy;
            x0 += sx;
        }
        if (e2 < dx) {
            err += dx;
            y0 += sy;
        }
    }
}

static void draw_line_thick(int x0, int y0, int x1, int y1, int radius, uint16_t color)
{
    for (int i = -radius; i <= radius; ++i) {
        draw_line(x0 + i, y0, x1 + i, y1, color);
        draw_line(x0, y0 + i, x1, y1 + i, color);
    }
}

static void fill_circle(int cx, int cy, int radius, uint16_t color)
{
    if (radius < 0) {
        return;
    }
    for (int dy = -radius; dy <= radius; ++dy) {
        int yy = cy + dy;
        if (yy < s_strip_y0 || yy >= s_strip_y1) {
            continue;
        }
        int dx = (int)sqrtf((float)(radius * radius - dy * dy));
        for (int xx = cx - dx; xx <= cx + dx; ++xx) {
            if (xx >= 0 && xx < SCREEN_WIDTH) {
                s_strip[(yy - s_strip_y0) * SCREEN_WIDTH + xx] = color;
            }
        }
    }
}

static void circle_outline(int cx, int cy, int radius, uint16_t color)
{
    const float step = 1.0f / (float)(radius > 8 ? radius : 8);
    float previous_x = (float)cx + (float)radius;
    float previous_y = (float)cy;
    for (float t = step; t <= 1.0f + step; t += step) {
        float angle = t * 6.28318530718f;
        float x = (float)cx + cosf(angle) * (float)radius;
        float y = (float)cy + sinf(angle) * (float)radius;
        draw_line((int)previous_x, (int)previous_y, (int)x, (int)y, color);
        previous_x = x;
        previous_y = y;
    }
}

/* ------------------------------------------------------------------------- */
/* Compact 5x7 font (ASCII 32..90), stored as five column bytes per glyph.   */
/* ------------------------------------------------------------------------- */

static const uint8_t s_font[59][5] = {
    {0x00, 0x00, 0x00, 0x00, 0x00}, /* ' ' */
    {0x00, 0x00, 0x5F, 0x00, 0x00}, /* ! */
    {0x00, 0x07, 0x00, 0x07, 0x00}, /* " */
    {0x14, 0x7F, 0x14, 0x7F, 0x14}, /* # */
    {0x24, 0x2A, 0x7F, 0x2A, 0x12}, /* $ */
    {0x23, 0x13, 0x08, 0x64, 0x62}, /* % */
    {0x36, 0x49, 0x56, 0x20, 0x50}, /* & */
    {0x00, 0x08, 0x07, 0x03, 0x00}, /* ' */
    {0x00, 0x1C, 0x22, 0x41, 0x00}, /* ( */
    {0x00, 0x41, 0x22, 0x1C, 0x00}, /* ) */
    {0x2A, 0x1C, 0x7F, 0x1C, 0x2A}, /* * */
    {0x08, 0x08, 0x3E, 0x08, 0x08}, /* + */
    {0x00, 0x80, 0x70, 0x30, 0x00}, /* , */
    {0x08, 0x08, 0x08, 0x08, 0x08}, /* - */
    {0x00, 0x00, 0x60, 0x60, 0x00}, /* . */
    {0x20, 0x10, 0x08, 0x04, 0x02}, /* / */
    {0x3E, 0x51, 0x49, 0x45, 0x3E}, /* 0 */
    {0x00, 0x42, 0x7F, 0x40, 0x00}, /* 1 */
    {0x42, 0x61, 0x51, 0x49, 0x46}, /* 2 */
    {0x21, 0x41, 0x45, 0x4B, 0x31}, /* 3 */
    {0x18, 0x14, 0x12, 0x7F, 0x10}, /* 4 */
    {0x27, 0x45, 0x45, 0x45, 0x39}, /* 5 */
    {0x3C, 0x4A, 0x49, 0x49, 0x30}, /* 6 */
    {0x01, 0x71, 0x09, 0x05, 0x03}, /* 7 */
    {0x36, 0x49, 0x49, 0x49, 0x36}, /* 8 */
    {0x06, 0x49, 0x49, 0x29, 0x1E}, /* 9 */
    {0x00, 0x00, 0x14, 0x00, 0x00}, /* : */
    {0x00, 0x40, 0x34, 0x00, 0x00}, /* ; */
    {0x00, 0x08, 0x14, 0x22, 0x41}, /* < */
    {0x14, 0x14, 0x14, 0x14, 0x14}, /* = */
    {0x41, 0x22, 0x14, 0x08, 0x00}, /* > */
    {0x02, 0x01, 0x51, 0x09, 0x06}, /* ? */
    {0x32, 0x49, 0x79, 0x41, 0x3E}, /* @ */
    {0x7C, 0x12, 0x11, 0x12, 0x7C}, /* A */
    {0x7F, 0x49, 0x49, 0x49, 0x36}, /* B */
    {0x3E, 0x41, 0x41, 0x41, 0x22}, /* C */
    {0x7F, 0x41, 0x41, 0x22, 0x1C}, /* D */
    {0x7F, 0x49, 0x49, 0x49, 0x41}, /* E */
    {0x7F, 0x09, 0x09, 0x09, 0x01}, /* F */
    {0x3E, 0x41, 0x49, 0x49, 0x7A}, /* G */
    {0x7F, 0x08, 0x08, 0x08, 0x7F}, /* H */
    {0x00, 0x41, 0x7F, 0x41, 0x00}, /* I */
    {0x20, 0x40, 0x41, 0x3F, 0x01}, /* J */
    {0x7F, 0x08, 0x14, 0x22, 0x41}, /* K */
    {0x7F, 0x40, 0x40, 0x40, 0x40}, /* L */
    {0x7F, 0x02, 0x0C, 0x02, 0x7F}, /* M */
    {0x7F, 0x04, 0x08, 0x10, 0x7F}, /* N */
    {0x3E, 0x41, 0x41, 0x41, 0x3E}, /* O */
    {0x7F, 0x09, 0x09, 0x09, 0x06}, /* P */
    {0x3E, 0x41, 0x51, 0x21, 0x5E}, /* Q */
    {0x7F, 0x09, 0x19, 0x29, 0x46}, /* R */
    {0x46, 0x49, 0x49, 0x49, 0x31}, /* S */
    {0x01, 0x01, 0x7F, 0x01, 0x01}, /* T */
    {0x3F, 0x40, 0x40, 0x40, 0x3F}, /* U */
    {0x1F, 0x20, 0x40, 0x20, 0x1F}, /* V */
    {0x3F, 0x40, 0x38, 0x40, 0x3F}, /* W */
    {0x63, 0x14, 0x08, 0x14, 0x63}, /* X */
    {0x07, 0x08, 0x70, 0x08, 0x07}, /* Y */
    {0x61, 0x51, 0x49, 0x45, 0x43}, /* Z */
};

static void draw_char(int x, int y, char ch, int scale, uint16_t color)
{
    if (ch >= 'a' && ch <= 'z') {
        ch = (char)(ch - 'a' + 'A');
    }
    if (ch < ' ' || ch > 'Z') {
        ch = '?';
    }
    const uint8_t *glyph = s_font[ch - ' '];
    for (int col = 0; col < 5; ++col) {
        for (int row = 0; row < 7; ++row) {
            if (glyph[col] & (1u << row)) {
                fill_rect(x + col * scale, y + row * scale, scale, scale, color);
            }
        }
    }
}

static int text_width(const char *text, int scale)
{
    return (int)strlen(text) * 6 * scale - scale;
}

static void draw_text(int x, int y, const char *text, int scale, uint16_t color)
{
    for (const char *p = text; *p; ++p) {
        draw_char(x, y, *p, scale, color);
        x += 6 * scale;
    }
}

/* ------------------------------------------------------------------------- */
/* Scene                                                                     */
/* ------------------------------------------------------------------------- */

static void draw_quad(int cx, int cy, float yaw)
{
    /* Ring and subtle crosshair give the rotating airframe a stable frame. */
    circle_outline(cx, cy, 68, C_RING);
    circle_outline(cx, cy, 67, C_RING);
    draw_line(cx - 68, cy, cx - 64, cy, C_RING);
    draw_line(cx + 64, cy, cx + 68, cy, C_RING);
    draw_line(cx, cy - 68, cx, cy - 64, C_RING);
    draw_line(cx, cy + 64, cx, cy + 68, C_RING);

    float heading = (yaw - 90.0f) * 0.01745329252f;
    const int arm_length = 50;
    int rotor_x[4];
    int rotor_y[4];

    for (int i = 0; i < 4; ++i) {
        float angle = heading + 0.7853981634f + (float)i * 1.5707963268f;
        int ex = cx + (int)(cosf(angle) * (float)arm_length);
        int ey = cy + (int)(sinf(angle) * (float)arm_length);
        rotor_x[i] = ex;
        rotor_y[i] = ey;

        draw_line_thick(cx, cy, ex, ey, 2, C_ARM_DARK);
        draw_line(cx, cy, ex, ey, C_ARM);
    }

    for (int i = 0; i < 4; ++i) {
        int rx = rotor_x[i];
        int ry = rotor_y[i];

        fill_circle(rx, ry, 17, C_DARK);
        fill_circle(rx, ry, 16, C_ROTOR);
        circle_outline(rx, ry, 16, C_ROTOR_RIM);
        circle_outline(rx, ry, 15, C_ROTOR_RIM);

        /* Two prop blades rotate with the airframe heading. */
        float blade = heading + (float)i * 0.7853981634f;
        int bx = (int)(cosf(blade) * 13.0f);
        int by = (int)(sinf(blade) * 13.0f);
        draw_line(rx - bx, ry - by, rx + bx, ry + by, C_CYAN);
        draw_line(rx + bx, ry + by, rx - bx, ry - by, C_CYAN);

        fill_circle(rx, ry, 3, C_WHITE);
        fill_circle(rx, ry, 2, C_CYAN);
    }

    /* Nose marker and body sit above the arms. */
    int nose_x = cx + (int)(cosf(heading) * 17.0f);
    int nose_y = cy + (int)(sinf(heading) * 17.0f);
    draw_line_thick(cx, cy, nose_x, nose_y, 1, C_ORANGE);
    fill_circle(cx, cy, 11, C_DARK);
    fill_circle(cx, cy, 10, C_AMBER);
    fill_circle(cx, cy, 6, C_ORANGE);
    fill_circle(cx, cy, 2, C_WHITE);
}

static void draw_scene(bool wifi, bool gateway, float yaw)
{
    fill_rect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, C_BG);

    /* Header. */
    draw_text(10, 8, "CLAWCOPTER", 2, C_WHITE);
    fill_rect(10, 27, 112, 2, C_CYAN);
    fill_rect(180, 5, 132, 26, C_AMBER);
    rect_outline(180, 5, 132, 26, C_WHITE);
    draw_text(186, 10, "SIMULATION", 2, C_BG);

    /* Quad illustration. */
    draw_quad(160, 104, yaw);

    /* Live status panel. */
    fill_rect(10, 176, 300, 58, C_PANEL);
    rect_outline(10, 176, 300, 58, C_PANEL_EDG);

    draw_text(20, 185, "WIFI", 1, C_DIM);
    draw_text(74, 185, wifi ? "CONNECTED" : "OFFLINE", 1, wifi ? C_GREEN : C_RED);

    draw_text(176, 185, "GATEWAY", 1, C_DIM);
    draw_text(248, 185, gateway ? "UP" : "DOWN", 1, gateway ? C_GREEN : C_RED);

    fill_rect(20, 198, 280, 1, C_PANEL_EDG);

    char yaw_text[24];
    if (isfinite(yaw)) {
        snprintf(yaw_text, sizeof(yaw_text), "%5.1f DEG", (double)yaw);
    } else {
        snprintf(yaw_text, sizeof(yaw_text), "  --.- DEG");
    }
    draw_text(20, 206, "YAW", 1, C_DIM);
    draw_text(74, 206, yaw_text, 1, C_CYAN);

    draw_text(20, 222, "SIMULATED FLIGHT (NO MOTORS)", 1, C_AMBER);
}

/* ------------------------------------------------------------------------- */
/* Panel transport                                                           */
/* ------------------------------------------------------------------------- */

static bool IRAM_ATTR flush_done_isr(esp_lcd_panel_io_handle_t io,
                                     esp_lcd_panel_io_event_data_t *event,
                                     void *ctx)
{
    (void)io;
    (void)event;
    (void)ctx;
    BaseType_t higher_priority_woken = pdFALSE;
    if (s_flush_done) {
        xSemaphoreGiveFromISR(s_flush_done, &higher_priority_woken);
    }
    return higher_priority_woken == pdTRUE;
}

static esp_err_t panel_command(uint8_t command)
{
    return esp_lcd_panel_io_tx_param(s_io, command, NULL, 0);
}

static esp_err_t panel_command_data(uint8_t command, const void *data, size_t size)
{
    return esp_lcd_panel_io_tx_param(s_io, command, data, size);
}

static esp_err_t panel_set_window(int x0, int y0, int x1, int y1)
{
    uint8_t columns[4] = {
        (uint8_t)(x0 >> 8), (uint8_t)(x0 & 0xFF),
        (uint8_t)(x1 >> 8), (uint8_t)(x1 & 0xFF),
    };
    uint8_t rows[4] = {
        (uint8_t)(y0 >> 8), (uint8_t)(y0 & 0xFF),
        (uint8_t)(y1 >> 8), (uint8_t)(y1 & 0xFF),
    };
    esp_err_t err = panel_command_data(0x2A, columns, sizeof(columns));
    if (err == ESP_OK) {
        err = panel_command_data(0x2B, rows, sizeof(rows));
    }
    return err;
}

static esp_err_t panel_init_sequence(void)
{
    static const uint8_t power_b[] = {0x00, 0xAA, 0xE0};
    static const uint8_t power_on_sequence[] = {0x67, 0x03, 0x12, 0x81};
    static const uint8_t driver_timing_a[] = {0x8A, 0x01, 0x78};
    static const uint8_t power_a[] = {0x39, 0x2C, 0x00, 0x34, 0x02};
    static const uint8_t pump_ratio[] = {0x20};
    static const uint8_t driver_timing_b[] = {0x00, 0x00};
    static const uint8_t power_control_1[] = {0x23};
    static const uint8_t power_control_2[] = {0x11};
    static const uint8_t vcom_1[] = {0x43, 0x4C};
    static const uint8_t vcom_2[] = {0xA0};
    static const uint8_t frame_rate[] = {0x00, 0x1B};
    static const uint8_t gamma_disable[] = {0x00};
    static const uint8_t gamma_set[] = {0x01};
    static const uint8_t positive_gamma[] = {
        0x1F, 0x36, 0x36, 0x3A, 0x0C, 0x05, 0x4F, 0x87,
        0x3C, 0x08, 0x11, 0x35, 0x19, 0x13, 0x00,
    };
    static const uint8_t negative_gamma[] = {
        0x00, 0x09, 0x09, 0x05, 0x13, 0x0A, 0x30, 0x78,
        0x43, 0x07, 0x0E, 0x0A, 0x26, 0x2C, 0x1F,
    };
    static const uint8_t entry_mode[] = {0x07};
    static const uint8_t display_function[] = {0x08, 0x82, 0x27};
    static const uint8_t bgr[] = {0x08};
    static const uint8_t memory_access_control[] = {0x28}; /* landscape, BGR */
    static const uint8_t pixel_format[] = {0x55};          /* 16-bit RGB565 */

    esp_err_t err;

    ESP_RETURN_ON_ERROR(gpio_set_level(SCREEN_TFT_RESET, 0), TAG, "reset");
    vTaskDelay(pdMS_TO_TICKS(10));
    ESP_RETURN_ON_ERROR(gpio_set_level(SCREEN_TFT_RESET, 1), TAG, "reset");
    vTaskDelay(pdMS_TO_TICKS(10));

    if ((err = panel_command(0x11)) != ESP_OK) return err; /* sleep out */
    vTaskDelay(pdMS_TO_TICKS(100));
    if ((err = panel_command_data(0x36, bgr, sizeof(bgr))) != ESP_OK) return err;
    if ((err = panel_command_data(0x3A, pixel_format, sizeof(pixel_format))) != ESP_OK) return err;
    if ((err = panel_command_data(0xCF, power_b, sizeof(power_b))) != ESP_OK) return err;
    if ((err = panel_command_data(0xED, power_on_sequence,
                                  sizeof(power_on_sequence))) != ESP_OK) return err;
    if ((err = panel_command_data(0xE8, driver_timing_a,
                                  sizeof(driver_timing_a))) != ESP_OK) return err;
    if ((err = panel_command_data(0xCB, power_a, sizeof(power_a))) != ESP_OK) return err;
    /* Match the Buoy ILI9341 driver’s repeated pump setting. */
    if ((err = panel_command_data(0xF7, pump_ratio, sizeof(pump_ratio))) != ESP_OK) return err;
    if ((err = panel_command_data(0xF7, pump_ratio, sizeof(pump_ratio))) != ESP_OK) return err;
    if ((err = panel_command_data(0xEA, driver_timing_b,
                                  sizeof(driver_timing_b))) != ESP_OK) return err;
    if ((err = panel_command_data(0xC0, power_control_1,
                                  sizeof(power_control_1))) != ESP_OK) return err;
    if ((err = panel_command_data(0xC1, power_control_2,
                                  sizeof(power_control_2))) != ESP_OK) return err;
    if ((err = panel_command_data(0xC5, vcom_1, sizeof(vcom_1))) != ESP_OK) return err;
    if ((err = panel_command_data(0xC7, vcom_2, sizeof(vcom_2))) != ESP_OK) return err;
    if ((err = panel_command_data(0xB1, frame_rate, sizeof(frame_rate))) != ESP_OK) return err;
    if ((err = panel_command_data(0xF2, gamma_disable, sizeof(gamma_disable))) != ESP_OK) return err;
    if ((err = panel_command_data(0x26, gamma_set, sizeof(gamma_set))) != ESP_OK) return err;
    if ((err = panel_command_data(0xE0, positive_gamma,
                                  sizeof(positive_gamma))) != ESP_OK) return err;
    if ((err = panel_command_data(0xE1, negative_gamma,
                                  sizeof(negative_gamma))) != ESP_OK) return err;
    if ((err = panel_command_data(0xB7, entry_mode, sizeof(entry_mode))) != ESP_OK) return err;
    if ((err = panel_command_data(0xB6, display_function,
                                  sizeof(display_function))) != ESP_OK) return err;

    /* swap_xy(true), mirror(false, false): MV and BGR only. */
    if ((err = panel_command_data(0x36, memory_access_control,
                                  sizeof(memory_access_control))) != ESP_OK) return err;
    if ((err = panel_command(0x29)) != ESP_OK) return err; /* display on */
    vTaskDelay(pdMS_TO_TICKS(20));
    return ESP_OK;
}

static void panel_release(void)
{
    if (s_io) {
        esp_lcd_panel_io_del(s_io);
        s_io = NULL;
    }
    if (s_framebuffer) {
        heap_caps_free(s_framebuffer);
        s_framebuffer = NULL;
    }
    if (s_flush_done) {
        vSemaphoreDelete(s_flush_done);
        s_flush_done = NULL;
    }
    spi_bus_free(SCREEN_SPI_HOST);
    s_flush_pending = false;
}

static esp_err_t configure_outputs(void)
{
    const ledc_timer_config_t timer = {
        .speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_10_BIT,
        .timer_num = LEDC_TIMER_0, .freq_hz = 5000, .clk_cfg = LEDC_AUTO_CLK,
    };
    ESP_RETURN_ON_ERROR(ledc_timer_config(&timer), TAG, "PWM timer");
    const ledc_channel_config_t channel = {
        .gpio_num = SCREEN_LED, .speed_mode = LEDC_LOW_SPEED_MODE,
        .channel = LEDC_CHANNEL_0, .timer_sel = LEDC_TIMER_0, .duty = 1023,
    };
    ESP_RETURN_ON_ERROR(ledc_channel_config(&channel), TAG, "PWM channel");
    ESP_LOGI(TAG, "backlight GPIO17 configured 5 kHz duty 1023");
    gpio_config_t outputs = {
        .pin_bit_mask = (1ULL << SCREEN_TOUCH_CS) |
                        (1ULL << SCREEN_TFT_CS) |
                        (1ULL << SCREEN_TFT_DC) |
                        (1ULL << SCREEN_TFT_RESET),
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&outputs), TAG, "outputs");
    ESP_RETURN_ON_ERROR(gpio_set_level(SCREEN_TOUCH_CS, 1), TAG, "touch CS");
    ESP_RETURN_ON_ERROR(gpio_set_level(SCREEN_TFT_CS, 1), TAG, "TFT CS");
    ESP_RETURN_ON_ERROR(gpio_set_level(SCREEN_TFT_DC, 1), TAG, "DC");
    return gpio_set_level(SCREEN_TFT_RESET, 1);
}

static esp_err_t panel_start(void)
{
    ESP_RETURN_ON_ERROR(configure_outputs(), TAG, "GPIO setup");
    spi_bus_config_t bus = {
        .sclk_io_num = SCREEN_TFT_SCK,
        .mosi_io_num = SCREEN_TFT_MOSI,
        .miso_io_num = -1, /* Buoy leaves GPIO19 disconnected from SPI2. */
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = SCREEN_STRIP_BYTES,
    };
    ESP_RETURN_ON_ERROR(spi_bus_initialize(SCREEN_SPI_HOST, &bus, SPI_DMA_CH_AUTO),
                        TAG, "SPI2 bus");

    esp_lcd_panel_io_spi_config_t io_config = {
        .dc_gpio_num = SCREEN_TFT_DC,
        .cs_gpio_num = SCREEN_TFT_CS,
        .pclk_hz = SCREEN_SPI_HZ,
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
        .spi_mode = 0,
        .trans_queue_depth = 4,
    };
    esp_err_t err = esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)SCREEN_SPI_HOST,
                                               &io_config, &s_io);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "SPI panel IO: %s", esp_err_to_name(err));
        spi_bus_free(SCREEN_SPI_HOST);
        s_io = NULL;
        return err;
    }

    s_flush_done = xSemaphoreCreateBinary();
    if (!s_flush_done) {
        ESP_LOGE(TAG, "DMA semaphore allocation failed");
        panel_release();
        return ESP_ERR_NO_MEM;
    }
    s_framebuffer = heap_caps_malloc(SCREEN_STRIP_BYTES, DMA_CAPS);
    if (!s_framebuffer) {
        ESP_LOGE(TAG, "DMA allocation failed: need=%d largest=%u", SCREEN_STRIP_BYTES,
                 (unsigned)heap_caps_get_largest_free_block(DMA_CAPS));
        panel_release();
        return ESP_ERR_NO_MEM;
    }
    ESP_LOGI(TAG, "internal DMA strip allocated: %d bytes", SCREEN_STRIP_BYTES);

    esp_lcd_panel_io_callbacks_t callbacks = {
        .on_color_trans_done = flush_done_isr,
    };
    err = esp_lcd_panel_io_register_event_callbacks(s_io, &callbacks, NULL);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "DMA callback: %s", esp_err_to_name(err));
    } else {
        err = panel_init_sequence();
        if (err == ESP_OK) {
            ESP_LOGI(TAG, "ILI9341 init commands sent");
            return ESP_OK;
        }
        ESP_LOGE(TAG, "ILI9341 init: %s", esp_err_to_name(err));
    }
    panel_release();
    return err;
}

static bool render_frame(bool wifi, bool gateway, float yaw)
{
    for (int y0 = 0; y0 < SCREEN_HEIGHT; y0 += SCREEN_STRIP_HEIGHT) {
        /* Never draw into the shared strip while the previous DMA still reads it. */
        if (s_flush_pending) {
            if (xSemaphoreTake(s_flush_done, pdMS_TO_TICKS(1000)) != pdTRUE) {
                ESP_LOGE(TAG, "DMA still pending; strip reuse blocked");
                return false;
            }
            s_flush_pending = false;
        }

        int y1 = y0 + SCREEN_STRIP_HEIGHT;
        if (y1 > SCREEN_HEIGHT) {
            y1 = SCREEN_HEIGHT;
        }
        s_strip = s_framebuffer;
        s_strip_y0 = y0;
        s_strip_y1 = y1;

        draw_scene(wifi, gateway, yaw);

        const int pixel_count = SCREEN_WIDTH * (y1 - y0);
        for (int i = 0; i < pixel_count; ++i) {
            uint16_t value = s_framebuffer[i];
            s_framebuffer[i] = (uint16_t)((value >> 8) | (value << 8));
        }

        esp_err_t err = panel_set_window(0, y0, SCREEN_WIDTH - 1, y1 - 1);
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "window y=%d: %s", y0, esp_err_to_name(err));
            return false;
        }

        xSemaphoreTake(s_flush_done, 0);
        err = esp_lcd_panel_io_tx_color(s_io, 0x2C, s_framebuffer,
                                                  (size_t)pixel_count * 2);
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "color y=%d: %s", y0, esp_err_to_name(err));
            return false;
        }
        s_flush_pending = true;
        if (xSemaphoreTake(s_flush_done, pdMS_TO_TICKS(1000)) != pdTRUE) {
            ESP_LOGE(TAG, "DMA timeout y=%d", y0);
            /* Leave pending set: the next render must wait before reusing RAM. */
            return false;
        }
        s_flush_pending = false;
    }
    return true;
}

static void screen_task(void *argument)
{
    (void)argument;
    bool last_wifi = false;
    bool last_gateway = false;
    float last_yaw = 0.0f;
    bool first_frame = true;
    TickType_t last_report = 0;
    ESP_LOGI(TAG, "task running stack=%d bytes", SCREEN_STACK_BYTES);

    for (;;) {
        bool wifi;
        bool gateway;
        float yaw;
        bool dirty;

        taskENTER_CRITICAL(&s_state_lock);
        wifi = s_wifi;
        gateway = s_gateway;
        yaw = s_yaw;
        dirty = s_dirty;
        s_dirty = false;
        taskEXIT_CRITICAL(&s_state_lock);

        bool changed = first_frame || wifi != last_wifi ||
                       gateway != last_gateway || yaw != last_yaw;
        if (dirty || changed) {
            if (render_frame(wifi, gateway, yaw)) {
                if (first_frame) {
                    ESP_LOGI(TAG, "first frame DMA complete");
                }
                TickType_t now = xTaskGetTickCount();
                if (wifi && gateway && (first_frame || !last_gateway || !last_wifi ||
                                        now - last_report >= pdMS_TO_TICKS(30000))) {
                    ESP_LOGI(TAG, "wifi+gateway bytes: heap=%u min=%u dma_largest=%u stack_min_free=%u",
                             (unsigned)heap_caps_get_free_size(MALLOC_CAP_DEFAULT),
                             (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_DEFAULT),
                             (unsigned)heap_caps_get_largest_free_block(DMA_CAPS),
                             (unsigned)uxTaskGetStackHighWaterMark(NULL));
                    last_report = now;
                }
                first_frame = false;
                last_wifi = wifi;
                last_gateway = gateway;
                last_yaw = yaw;
            } else {
                /* A transient transport error will be retried on the next update. */
                taskENTER_CRITICAL(&s_state_lock);
                s_dirty = true;
                taskEXIT_CRITICAL(&s_state_lock);
                vTaskDelay(pdMS_TO_TICKS(500));
            }
        }
        vTaskDelay(pdMS_TO_TICKS(40));
    }
}

/* ------------------------------------------------------------------------- */
/* Public API                                                                */
/* ------------------------------------------------------------------------- */

void screen_start(void)
{
    if (s_started) {
        return;
    }
    s_started = true;

    esp_err_t err = panel_start();
    if (err == ESP_OK) {
        if (xTaskCreate(screen_task, "claw_screen", SCREEN_STACK_BYTES, NULL, 2, NULL) == pdPASS) {
            return;
        }
        ESP_LOGE(TAG, "display task creation failed");
        panel_release();
    }
    ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
    s_started = false;
}

void screen_update(bool wifi, bool gateway, float yaw)
{
    taskENTER_CRITICAL(&s_state_lock);
    s_wifi = wifi;
    s_gateway = gateway;
    s_yaw = yaw;
    s_dirty = true;
    taskEXIT_CRITICAL(&s_state_lock);
}
