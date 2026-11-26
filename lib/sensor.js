// Polls the ESP32 room sensor (esp32/ firmware) and tracks the "too dark" state.

import { EventEmitter } from "node:events";

export class RoomSensor extends EventEmitter {
  constructor({ url, pollMs = 3000, darkLux = 10 }) {
    super();
    this.url = (url || "").replace(/\/+$/, "");
    this.pollMs = Math.max(1000, pollMs);
    this.darkLux = darkLux;
    this.failures = 0;
    // status: disabled (no url) | waiting (no answer yet) | ok | offline
    this.state = {
      status: this.url ? "waiting" : "disabled",
      ok: false, configured: !!this.url,
      temperature: null, humidity: null, lux: null, dark: false,
      updatedAt: null,    // last good reading
      offlineSince: null,
    };
  }

  snapshot() {
    return { ...this.state };
  }

  start() {
    if (!this.url) return;
    const tick = async () => {
      await this.#poll();
      setTimeout(tick, this.pollMs);
    };
    tick();
  }

  async #poll() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const res = await fetch(`${this.url}/api/sensors`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      this.failures = 0;

      const lux = j.lightOk && Number.isFinite(j.lux) ? j.lux : null;
      // hysteresis so the warning doesn't flicker around the threshold
      let dark = this.state.dark;
      if (lux == null) dark = false;
      else if (lux < this.darkLux) dark = true;
      else if (lux > this.darkLux * 1.5 + 1) dark = false;

      this.state = {
        status: "ok",
        offlineSince: null,
        ok: true,
        configured: true,
        temperature: j.dhtOk && Number.isFinite(j.temperature) ? j.temperature : null,
        humidity: j.dhtOk && Number.isFinite(j.humidity) ? j.humidity : null,
        lux,
        dark,
        updatedAt: new Date().toISOString(),
      };
      this.emit("reading", this.snapshot());
    } catch (e) {
      this.failures++;
      // tolerate a couple of missed polls (Wi-Fi hiccups) before going "offline"
      if (this.failures === 3) {
        console.error(`[sensor] ${this.url} unreachable: ${e.message}`);
        // drop the old readings: nothing should show stale values while offline
        this.state = { ...this.state, status: "offline", offlineSince: new Date().toISOString(), ok: false, temperature: null, humidity: null, lux: null, dark: false };
        this.emit("reading", this.snapshot());
      }
    } finally {
      clearTimeout(timer);
    }
  }
}
