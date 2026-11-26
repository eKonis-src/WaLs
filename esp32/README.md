# WaLs room sensor (ESP32)

ESP32 + **DHT22 / AM2302** (temperature, humidity) + **BH1750FVI** (light, lux).
It serves its readings as JSON over Wi-Fi; the Pi kiosk polls it.

## Wiring

![wiring](wiring.svg)

| Sensor pin       | ESP32 pin | |
| ---------------- | --------- | --- |
| DHT22 `+` / VCC (red)   | **3V3** (right header, bottom) | |
| DHT22 DATA (yellow)     | **GPIO 4** (D4) | bare 4-pin DHT22: add a 10 kΩ pull-up DATA→3V3 |
| DHT22 `-` / GND (black) | **GND** (right header) | |
| BH1750 VCC       | **GPIO 23** (D23) | the firmware drives it HIGH = 3.3 V |
| BH1750 GND       | **GND** (left header, above VIN) | |
| BH1750 SDA       | GPIO 21 (D21) | |
| BH1750 SCL       | GPIO 22 (D22) | |
| BH1750 ADDR      | unconnected (address 0x23) | |

Each sensor has its own power and ground pin. The BH1750 only draws ~0.2 mA, so a
GPIO can power it; as a bonus the firmware power-cycles it if it stops answering.
If you'd rather wire BH1750 VCC to 3V3, set `BH1750_PWR_PIN -1` in `config.h`.

Tips: keep the DHT22 a few cm away from the ESP32 (it warms up), and point the
BH1750 at the room, **not at the Pi screen** — otherwise the screen's own light
feeds back into the auto-brightness.

## Flash

1. Edit `wals-sensor/config.h`: Wi-Fi name/password (2.4 GHz), pins if different.
2. Either
   * **PlatformIO** (VS Code extension or CLI), from this `esp32/` folder:
     ```bash
     pio run -t upload && pio device monitor
     ```
   * **Arduino IDE**: open `wals-sensor/wals-sensor.ino`, install the ESP32 board
     package and the libraries *DHT sensor library* (Adafruit),
     *Adafruit Unified Sensor* and *BH1750* (Christopher Laws), board
     "ESP32 Dev Module", Upload.
3. The serial monitor (115200 baud) prints the IP and readings every 2.5 s.

## API

`GET http://wals-sensor.local/api/sensors`
```json
{"temperature":21.4,"humidity":45.2,"heatIndex":21.1,"lux":182.5,
 "dhtOk":true,"lightOk":true,"dhtAgeMs":812,"lightAgeMs":812,"uptimeMs":123456}
```
Values are `null` until the sensor has given a valid reading.

`GET http://wals-sensor.local/api/health` → hostname, IP, Wi-Fi RSSI, uptime, free heap.

If `.local` names don't resolve on your network, give the ESP32 a fixed IP in your
router and put `http://<that-ip>` in the Pi's `config.json` → `sensor.url`.
