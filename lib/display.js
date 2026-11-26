// Automatic screen brightness from the room light level (lux).
//
// Hardware mode: writes /sys/class/backlight/<dev>/brightness (official Pi
//   touchscreens and most DSI panels).
// Software mode: no backlight control (e.g. HDMI screens) — the page darkens
//   itself with an overlay instead.
//
// Manual override: if the backlight is at 0 (or bl_power is off) — e.g. set by
// your hardware button — auto-brightness does nothing until it's turned back on.
//
// Manual brightness: the on-screen slider sets a fixed level and pauses
// auto-brightness until "Auto" is switched back on (saved across restarts).

import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";

const SYS = "/sys/class/backlight";
const TICK_MS = 250;

export class Display extends EventEmitter {
  constructor(cfg = {}, prefs = {}) {
    super();
    this.cfg = {
      autoBrightness: true,
      mode: "auto", // auto | backlight | software | off
      backlight: "", // device name or full path; "" = first one found
      minPercent: 8,
      maxPercent: 100,
      luxForMax: 300,
      offlineFallbackMinutes: 5, // sensor gone this long → go to offlinePercent once, then hands off
      offlinePercent: null,      // default: maxPercent
      ...cfg,
    };
    this.noLuxSince = null;
    this.fallbackTimer = null;
    this.fallbackActive = false;
    this.lux = null;
    this.target = null; // percent
    this.manualOff = false;
    this.softPercent = 100;
    this.dev = null;
    this.mode = "off";
    this.#detect();
    // auto (follow the room light) unless switched off in config or on screen
    this.auto = this.cfg.autoBrightness !== false && prefs.auto !== false;
    if (!this.auto && Number.isFinite(prefs.percent)) this.target = this.#clampPct(prefs.percent);
    if (!this.auto && this.mode === "software" && this.target != null) this.softPercent = this.target;
  }

  #clampPct(p) { return Math.max(5, Math.min(100, Math.round(p))); }

  #detect() {
    const { mode, backlight } = this.cfg;
    if (mode === "off") return (this.mode = "off");

    if (mode === "auto" || mode === "backlight") {
      let dir = backlight && backlight.includes("/") ? backlight : null;
      if (!dir) {
        try {
          const names = fs.readdirSync(SYS);
          const name = backlight || names[0];
          if (name) dir = path.join(SYS, name);
        } catch {}
      }
      if (dir) {
        try {
          const max = Number(fs.readFileSync(path.join(dir, "max_brightness"), "utf8"));
          fs.accessSync(path.join(dir, "brightness"), fs.constants.R_OK | fs.constants.W_OK);
          this.dev = { dir, max };
          this.mode = "backlight";
          console.log(`[display] backlight ${dir} (max ${max})`);
          return;
        } catch (e) {
          console.warn(`[display] backlight ${dir} not usable: ${e.message}`);
        }
      }
      if (mode === "backlight") return (this.mode = "off");
    }
    this.mode = "software";
    console.log("[display] no backlight control, using software dimming");
  }

  snapshot() {
    return {
      mode: this.mode,
      manualOff: this.manualOff,
      targetPercent: this.target,
      canControl: this.mode !== "off",
      auto: this.auto,
      autoAvailable: this.cfg.autoBrightness !== false,
      percent: this.#currentPercent(),
      sensorLost: this.noLuxSince != null,
      fallback: this.fallbackActive,
      softPercent: this.mode === "software" ? this.softPercent : 100,
    };
  }

  start() {
    if (this.mode === "backlight") setInterval(() => this.#tick(), TICK_MS);
  }

  // lux → brightness percent on a log scale (eyes perceive light logarithmically)
  #percentFor(lux) {
    const { minPercent, maxPercent, luxForMax } = this.cfg;
    const f = Math.min(1, Math.log10(lux + 1) / Math.log10(luxForMax + 1));
    return minPercent + (maxPercent - minPercent) * f;
  }

  #currentPercent() {
    if (this.mode === "software") return this.softPercent;
    if (this.mode !== "backlight") return null;
    const a = this.#read("brightness");
    return a == null ? null : Math.round((a / this.dev.max) * 100);
  }

  // on-screen slider: fixed level, auto-brightness paused
  setManual(percent) {
    if (this.mode === "off" || !Number.isFinite(percent)) return false;
    const pct = this.#clampPct(percent);
    this.auto = false;
    clearTimeout(this.fallbackTimer);
    this.fallbackActive = false;
    this.target = pct;
    if (this.mode === "software") this.softPercent = pct;
    else if (!this.manualOff) this.#write(Math.max(1, Math.round((pct / 100) * this.dev.max))); // immediate, no ramp
    this.emit("prefs", { auto: false, percent: pct });
    this.emit("state", this.snapshot());
    return true;
  }

  // "Auto" switch: follow the room light again
  setAuto(on) {
    if (this.mode === "off") return false;
    this.auto = !!on && this.cfg.autoBrightness !== false;
    if (this.auto) {
      this.noLuxSince = null;
      this.setLux(this.lux); // recompute the target from the last light reading
    }
    this.emit("prefs", { auto: this.auto, percent: this.target });
    this.emit("state", this.snapshot());
    return true;
  }

  #write(level) {
    try {
      fs.writeFileSync(path.join(this.dev.dir, "brightness"), String(level));
    } catch (e) {
      console.error("[display] write failed:", e.message);
    }
  }

  setLux(lux) {
    if (this.mode === "off") return;
    this.lux = lux;
    if (!this.auto) return; // manual brightness: the room light doesn't matter
    if (lux == null) return this.#lostLux();
    if (this.noLuxSince != null) {
      console.log("[display] light sensor back — auto-brightness resumed");
      clearTimeout(this.fallbackTimer);
      this.noLuxSince = null;
      this.fallbackActive = false;
      this.emit("state", this.snapshot());
    }
    this.target = Math.round(this.#percentFor(lux));
    if (this.mode === "software" && this.target !== this.softPercent) {
      this.softPercent = this.target;
      this.emit("state", this.snapshot());
    }
  }

  // No light reading (ESP32 offline or BH1750 broken):
  //  1. stop adjusting right away, so manual changes are left alone
  //  2. after a few minutes, return once to normal brightness (so a screen dimmed
  //     at night doesn't stay dim), then leave it alone until the sensor is back
  #lostLux() {
    if (this.noLuxSince != null) return; // already handling it
    this.noLuxSince = Date.now();
    this.target = null;
    const mins = this.cfg.offlineFallbackMinutes;
    console.log(`[display] no light reading — holding brightness, normal level in ${mins} min`);
    this.emit("state", this.snapshot());
    clearTimeout(this.fallbackTimer);
    if (mins == null || mins < 0) return;
    this.fallbackTimer = setTimeout(() => {
      const pct = this.cfg.offlinePercent ?? this.cfg.maxPercent;
      console.log(`[display] light sensor still missing — going to ${pct}%`);
      this.fallbackActive = true;
      if (this.mode === "software") {
        this.softPercent = pct;
      } else {
        this.target = pct; // #tick ramps there once, then lets go
      }
      this.emit("state", this.snapshot());
    }, mins * 60_000);
  }

  // Turn the screen back on after it was switched off (touch sensor / button):
  // restore the brightness saved by the sensor script, else the auto level, else max.
  wake() {
    if (!this.dev) return false;
    const { dir, max } = this.dev;
    let level = null;
    try { level = Number(fs.readFileSync("/run/wals-saved-brightness", "utf8")); } catch {}
    if (!(level > 0)) level = this.target != null ? Math.round((this.target / 100) * max) : max;
    if (!this.auto && this.target != null) level = Math.round((this.target / 100) * max); // manual level wins
    level = Math.max(1, Math.min(max, level));
    try {
      if (this.#read("bl_power") !== null && this.#read("bl_power") !== 0) fs.writeFileSync(path.join(dir, "bl_power"), "0");
      if (this.#read("brightness") === 0) fs.writeFileSync(path.join(dir, "brightness"), String(level));
      console.log(`[display] woken by a tap on the screen (${level}/${max})`);
      return true;
    } catch (e) {
      console.error("[display] wake failed:", e.message);
      return false;
    }
  }

  #read(file) {
    try {
      return Number(fs.readFileSync(path.join(this.dev.dir, file), "utf8"));
    } catch {
      return null;
    }
  }

  #tick() {
    const actual = this.#read("brightness");
    const blPower = this.#read("bl_power"); // 0 = on, anything else = off
    if (actual == null) return;

    const off = actual === 0 || (blPower != null && blPower !== 0);
    if (off !== this.manualOff) {
      this.manualOff = off;
      console.log(`[display] ${off ? "screen turned off manually — auto-brightness paused" : "screen back on — auto-brightness resumed"}`);
      this.emit("state", this.snapshot());
    }
    if (off || this.target == null) return;

    const { max } = this.dev;
    const want = Math.max(1, Math.round((this.target / 100) * max)); // never write 0 ourselves
    if (want === actual) {
      if (this.fallbackActive) this.target = null; // fallback reached: hands off
      if (this.lastReported !== actual) { this.lastReported = actual; this.emit("state", this.snapshot()); }
      return;
    }
    // ramp smoothly: at most ~3% of the range per tick
    const step = Math.max(1, Math.round(max * 0.03));
    const next = actual + Math.sign(want - actual) * Math.min(step, Math.abs(want - actual));

    // re-check right before writing so we never override the button turning it off
    if (this.#read("brightness") !== actual) return;
    this.#write(next);
  }
}
