// =============================================================================
//  WaLs room sensor — ESP32 + DHT22 (AM2302) + BH1750FVI
//
//  HTTP API (JSON, CORS enabled):
//    GET /api/sensors   latest readings
//    GET /api/health    uptime, Wi-Fi signal, sensor status
//    GET /              same as /api/sensors
//
//  Reachable at http://wals-sensor.local (mDNS) or the IP printed on Serial.
//  Edit config.h (Wi-Fi, pins) before flashing.
//  Power: DHT22 on 3V3 + GND (right header); BH1750 on GPIO23 + GND (left header).
// =============================================================================

#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <Wire.h>
#include <DHT.h>
#include <BH1750.h>
#include "config.h"

DHT dht(DHT_PIN, DHT22);
BH1750 lightMeter(BH1750_ADDR);
WebServer server(80);

struct Reading {
  float temperature = NAN;  // °C
  float humidity = NAN;     // %
  float heatIndex = NAN;    // °C
  float lux = NAN;          // lx
  bool dhtOk = false;
  bool lightOk = false;
  uint32_t dhtAt = 0;       // millis() of last good DHT read
  uint32_t lightAt = 0;     // millis() of last good light read
} reading;

bool lightReady = false;
uint32_t lastLightRetry = 0;

// The BH1750 is powered from a GPIO, so it can also be power-cycled if it hangs.
void bh1750Power(bool on) {
  if (BH1750_PWR_PIN < 0) return;
  pinMode(BH1750_PWR_PIN, OUTPUT);
  digitalWrite(BH1750_PWR_PIN, on ? HIGH : LOW);
}

bool bh1750Start() {
  return lightMeter.begin(BH1750::CONTINUOUS_HIGH_RES_MODE, BH1750_ADDR, &Wire);
}
uint32_t lastSample = 0;
uint32_t lastWifiCheck = 0;

// ---------------------------------------------------------------------------

String num(float v, int decimals) {
  if (isnan(v)) return "null";
  return String(v, decimals);
}

void sendJson(int code, const String& body) {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Cache-Control", "no-store");
  server.send(code, "application/json", body);
}

void handleSensors() {
  uint32_t now = millis();
  String j = "{";
  j += "\"temperature\":" + num(reading.temperature, 1);
  j += ",\"humidity\":" + num(reading.humidity, 1);
  j += ",\"heatIndex\":" + num(reading.heatIndex, 1);
  j += ",\"lux\":" + num(reading.lux, 1);
  j += ",\"dhtOk\":" + String(reading.dhtOk ? "true" : "false");
  j += ",\"lightOk\":" + String(reading.lightOk ? "true" : "false");
  j += ",\"dhtAgeMs\":" + String(reading.dhtAt ? now - reading.dhtAt : 0);
  j += ",\"lightAgeMs\":" + String(reading.lightAt ? now - reading.lightAt : 0);
  j += ",\"uptimeMs\":" + String(now);
  j += "}";
  sendJson(200, j);
}

void handleHealth() {
  String j = "{";
  j += "\"hostname\":\"" HOSTNAME "\"";
  j += ",\"ip\":\"" + WiFi.localIP().toString() + "\"";
  j += ",\"rssi\":" + String(WiFi.RSSI());
  j += ",\"uptimeMs\":" + String(millis());
  j += ",\"freeHeap\":" + String(ESP.getFreeHeap());
  j += ",\"dhtOk\":" + String(reading.dhtOk ? "true" : "false");
  j += ",\"lightOk\":" + String(reading.lightOk ? "true" : "false");
  j += "}";
  sendJson(200, j);
}

// ---------------------------------------------------------------------------

void sample() {
  // DHT22: a failed read returns NaN; keep the last good value but flag it
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t) && !isnan(h)) {
    reading.temperature = t + TEMP_OFFSET_C;
    reading.humidity = constrain(h + HUMIDITY_OFFSET, 0.0f, 100.0f);
    reading.heatIndex = dht.computeHeatIndex(reading.temperature, reading.humidity, false);
    reading.dhtOk = true;
    reading.dhtAt = millis();
  } else if (millis() - reading.dhtAt > 30000) {
    reading.dhtOk = false;  // no good read for 30 s
  }

  // BH1750: negative value means error. Re-init if it disappeared.
  if (!lightReady && millis() - lastLightRetry > 10000) {
    // power-cycle and re-init at most every 10 s
    lastLightRetry = millis();
    bh1750Power(false);
    delay(100);
    bh1750Power(true);
    delay(50);
    lightReady = bh1750Start();
  }
  if (lightReady) {
    float lx = lightMeter.readLightLevel();
    if (lx >= 0) {
      reading.lux = lx * LUX_FACTOR;
      reading.lightOk = true;
      reading.lightAt = millis();
    } else {
      reading.lightOk = false;
      lightReady = false;
    }
  }

  Serial.printf("T=%.1f°C  H=%.1f%%  L=%.1f lx  (dht:%s light:%s)\n",
                reading.temperature, reading.humidity, reading.lux,
                reading.dhtOk ? "ok" : "ERR", reading.lightOk ? "ok" : "ERR");
}

void connectWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(HOSTNAME);
  WiFi.setSleep(false);  // faster, more reliable HTTP replies
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("Connecting to %s", WIFI_SSID);
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("Wi-Fi OK, IP %s, RSSI %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  } else {
    Serial.println("Wi-Fi failed, will retry in the background");
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\nWaLs room sensor");

  Wire.begin(I2C_SDA, I2C_SCL);
  dht.begin();
  bh1750Power(true);
  delay(50);  // let the BH1750 power up before talking to it
  lightReady = bh1750Start();
  if (!lightReady) Serial.println("BH1750 not found — check wiring / address");

  connectWifi();
  if (MDNS.begin(HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("mDNS: http://%s.local\n", HOSTNAME);
  }

  server.on("/", HTTP_GET, handleSensors);
  server.on("/api/sensors", HTTP_GET, handleSensors);
  server.on("/api/health", HTTP_GET, handleHealth);
  server.onNotFound([]() { sendJson(404, "{\"error\":\"not found\"}"); });
  server.begin();

  delay(2000);  // DHT22 needs ~2 s after power-up
  sample();
  lastSample = millis();
}

void loop() {
  server.handleClient();

  uint32_t now = millis();
  if (now - lastSample >= SAMPLE_INTERVAL_MS) {
    lastSample = now;
    sample();
  }

  // Reconnect Wi-Fi if the router went away
  if (now - lastWifiCheck >= 10000) {
    lastWifiCheck = now;
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println("Wi-Fi lost, reconnecting…");
      WiFi.reconnect();
    }
  }

  delay(2);
}
