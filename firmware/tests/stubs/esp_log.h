#pragma once

void test_log_capture(const char *fmt, ...);

#define ESP_LOGE(tag, fmt, ...) do { (void)(tag); test_log_capture(fmt, ##__VA_ARGS__); } while (0)
#define ESP_LOGW(tag, fmt, ...) do { (void)(tag); test_log_capture(fmt, ##__VA_ARGS__); } while (0)
#define ESP_LOGI(tag, fmt, ...) do { (void)(tag); test_log_capture(fmt, ##__VA_ARGS__); } while (0)
