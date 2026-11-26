#pragma once
// ======= Edit before flashing ==============================================

// Wi-Fi (2.4 GHz only — the ESP32 can't join 5 GHz networks)
#define WIFI_SSID     "your-wifi-name"
#define WIFI_PASSWORD "your-wifi-password"

// The sensor will answer at http://<HOSTNAME>.local  (mDNS)
#define HOSTNAME      "wals-sensor"

// Wiring
#define DHT_PIN       4     // DHT22 / AM2302 data pin (10k pull-up to 3V3 if your module has none)
#define I2C_SDA       21    // BH1750 SDA
#define I2C_SCL       22    // BH1750 SCL
#define BH1750_ADDR   0x23  // 0x23 when ADDR pin is low/floating, 0x5C when high
#define BH1750_PWR_PIN 23   // BH1750 VCC is fed from this GPIO (set HIGH = 3.3 V, ~0.2 mA).
                            // Set to -1 if you wire BH1750 VCC to the 3V3 pin instead.

// Calibration: added to the readings (the ESP32 warms up nearby air a little)
#define TEMP_OFFSET_C     0.0f
#define HUMIDITY_OFFSET   0.0f
#define LUX_FACTOR        1.0f   // multiply lux, e.g. if the sensor sits behind a diffuser

// How often the sensors are sampled (DHT22 needs >= 2000 ms)
#define SAMPLE_INTERVAL_MS 2500
