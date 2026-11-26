// Philips Hue bridge client (local CLIP v1 API).
// - Finds the bridge (config IP, cached IP, or the official discovery endpoint)
// - Pairs with the bridge (link-button flow) and stores the app key in data/hue.json
// - Polls state and exposes simple room / light commands

import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";

const DISCOVERY_URL = "https://discovery.meethue.com/";
const POLL_MS = 2_000;
const PAIR_WINDOW_MS = 30_000;

async function http(method, url, body, timeoutMs = 5_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      signal: ctrl.signal,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function v1Error(result) {
  if (Array.isArray(result)) {
    const err = result.find((r) => r && r.error);
    if (err) return err.error;
  }
  return null;
}

export class Hue extends EventEmitter {
  constructor({ dataDir, configuredIp }) {
    super();
    this.file = path.join(dataDir, "hue.json");
    this.configuredIp = configuredIp || "";
    this.store = this.#load();
    this.status = "starting"; // starting | searching | nobridge | unpaired | pairing | ok | error
    this.message = "";
    this.state = { rooms: [], lights: {} };
    this.pairUntil = 0;
    this.pollTimer = null;
    this.failures = 0;
  }

  #load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      return {};
    }
  }

  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.store, null, 2));
  }

  get ip() {
    return this.configuredIp || this.store.bridgeIp || "";
  }

  get base() {
    return `http://${this.ip}/api/${this.store.username}`;
  }

  snapshot() {
    return {
      status: this.status,
      message: this.message,
      bridgeIp: this.ip,
      pairing: this.status === "pairing",
      pairSecondsLeft: Math.max(0, Math.ceil((this.pairUntil - Date.now()) / 1000)),
      ...this.state,
    };
  }

  #set(status, message = "") {
    const changed = status !== this.status || message !== this.message;
    this.status = status;
    this.message = message;
    if (changed) this.emit("state", this.snapshot());
  }

  async start() {
    await this.#ensureBridge();
    this.#loop();
  }

  async #ensureBridge() {
    if (this.ip) return true;
    this.#set("searching", "Looking for a Hue bridge on your network…");
    try {
      const list = await http("GET", DISCOVERY_URL, null, 8_000);
      if (Array.isArray(list) && list[0]?.internalipaddress) {
        this.store.bridgeIp = list[0].internalipaddress;
        this.#save();
        return true;
      }
      this.#set("nobridge", "No Hue bridge found. Set hue.bridgeIp in config.json.");
    } catch (e) {
      this.#set("nobridge", `Bridge discovery failed (${e.message}). Set hue.bridgeIp in config.json.`);
    }
    return false;
  }

  #loop() {
    clearTimeout(this.pollTimer);
    const gen = (this.gen = (this.gen || 0) + 1);
    const tick = async () => {
      try {
        await this.#tick();
      } catch (e) {
        console.error("[hue]", e.message);
      }
      if (gen !== this.gen) return; // a newer loop took over
      const delay = this.status === "nobridge" ? 60_000 : this.status === "pairing" ? 1_000 : POLL_MS;
      this.pollTimer = setTimeout(tick, delay);
    };
    tick();
  }

  async #tick() {
    if (!this.ip && !(await this.#ensureBridge())) return;

    if (!this.store.username) {
      if (Date.now() < this.pairUntil) return this.#tryPair();
      return this.#set("unpaired", "Press the round link button on your Hue bridge, then tap Pair.");
    }

    try {
      const [lights, groups, scenes] = await Promise.all([
        http("GET", `${this.base}/lights`),
        http("GET", `${this.base}/groups`),
        http("GET", `${this.base}/scenes`),
      ]);
      const err = v1Error(lights);
      if (err) {
        if (err.type === 1) {
          // unauthorized user: key was revoked, pair again
          delete this.store.username;
          this.#save();
          return this.#set("unpaired", "Bridge forgot this kiosk. Press the link button, then tap Pair.");
        }
        throw new Error(err.description);
      }
      this.failures = 0;
      this.state = this.#normalize(lights, groups, scenes);
      this.status = "ok";
      this.message = "";
      this.emit("state", this.snapshot());
    } catch (e) {
      this.failures++;
      this.#set("error", `Can't reach the bridge at ${this.ip} (${e.message})`);
      // Bridge IP may have changed (DHCP): rediscover after a few failures.
      if (this.failures >= 5 && !this.configuredIp) {
        delete this.store.bridgeIp;
        this.#save();
        this.failures = 0;
      }
    }
  }

  #normalize(lights, groups, scenes) {
    const L = {};
    for (const [id, l] of Object.entries(lights || {})) {
      const ctl = l.capabilities?.control || {};
      L[id] = {
        id,
        name: l.name,
        on: !!l.state?.on,
        bri: l.state?.bri ?? 254,
        reachable: l.state?.reachable !== false,
        dimmable: l.state?.bri !== undefined,
        color: !!ctl.colorgamut || l.state?.xy !== undefined,
        ct: !!ctl.ct || l.state?.ct !== undefined,
        ctMin: ctl.ct?.min ?? 153,
        ctMax: ctl.ct?.max ?? 500,
        colormode: l.state?.colormode || null,
        xy: l.state?.xy || null,
        ctValue: l.state?.ct ?? null,
        type: l.type,
      };
    }

    const scenesByGroup = {};
    for (const [id, s] of Object.entries(scenes || {})) {
      if (s.type === "GroupScene" && s.group && !s.recycle) {
        (scenesByGroup[s.group] ||= []).push({ id, name: s.name });
      }
    }

    const rooms = [];
    const inRoom = new Set();
    for (const [id, g] of Object.entries(groups || {})) {
      if (g.type !== "Room" && g.type !== "Zone") continue;
      const ids = (g.lights || []).filter((lid) => L[lid]);
      if (!ids.length) continue;
      if (g.type === "Room") ids.forEach((lid) => inRoom.add(lid));
      const onLights = ids.filter((lid) => L[lid].on);
      const bri = onLights.length
        ? Math.round(onLights.reduce((a, lid) => a + L[lid].bri, 0) / onLights.length)
        : g.action?.bri ?? 254;
      rooms.push({
        id,
        name: g.name,
        type: g.type,
        cls: g.class || "Other",
        lights: ids,
        anyOn: !!g.state?.any_on,
        allOn: !!g.state?.all_on,
        bri,
        scenes: (scenesByGroup[id] || []).sort((a, b) => a.name.localeCompare(b.name)),
      });
    }
    rooms.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "Room" ? -1 : 1));

    const orphans = Object.keys(L).filter((lid) => !inRoom.has(lid));
    if (orphans.length) {
      rooms.push({
        id: "orphans",
        name: "Other lights",
        type: "Virtual",
        cls: "Other",
        lights: orphans,
        anyOn: orphans.some((lid) => L[lid].on),
        allOn: orphans.every((lid) => L[lid].on),
        bri: 254,
        scenes: [],
      });
    }
    return { rooms, lights: L };
  }

  // ---- pairing -----------------------------------------------------------

  startPairing() {
    if (this.store.username) return;
    this.pairUntil = Date.now() + PAIR_WINDOW_MS;
    this.#set("pairing", "Waiting for the link button…");
    this.#loop();
  }

  async #tryPair() {
    this.status = "pairing";
    this.message = "Waiting for the link button…";
    this.emit("state", this.snapshot()); // also refreshes the countdown
    const res = await http("POST", `http://${this.ip}/api`, { devicetype: "wals#kiosk" });
    const ok = Array.isArray(res) && res.find((r) => r.success)?.success;
    if (ok?.username) {
      this.store.username = ok.username;
      this.store.bridgeIp = this.ip;
      this.#save();
      this.pairUntil = 0;
      this.#set("ok", "Paired!");
      return;
    }
    const err = v1Error(res);
    if (err && err.type !== 101) throw new Error(err.description);
    if (Date.now() >= this.pairUntil) {
      this.#set("unpaired", "Link button wasn't pressed in time. Try again.");
    }
  }

  // ---- commands ------------------------------------------------------------

  async #put(pathPart, body) {
    if (this.status !== "ok") throw new Error("Hue bridge not ready");
    const res = await http("PUT", `${this.base}${pathPart}`, body);
    const err = v1Error(res);
    if (err) throw new Error(err.description);
    // refresh soon so every screen sees the result
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.#tick().catch(() => {}), 400);
    return res;
  }

  setLight(id, state) {
    return this.#put(`/lights/${encodeURIComponent(id)}/state`, sanitize(state));
  }

  async setRoom(id, action) {
    if (id === "orphans") {
      const room = this.state.rooms.find((r) => r.id === "orphans");
      return Promise.all((room?.lights || []).map((lid) => this.setLight(lid, action)));
    }
    return this.#put(`/groups/${encodeURIComponent(id)}/action`, sanitize(action));
  }

  recallScene(groupId, sceneId) {
    return this.#put(`/groups/${encodeURIComponent(groupId)}/action`, { scene: String(sceneId) });
  }
}

// Only forward known, range-checked fields to the bridge.
function sanitize(s = {}) {
  const out = {};
  if (typeof s.on === "boolean") out.on = s.on;
  if (Number.isFinite(s.bri)) out.bri = Math.min(254, Math.max(1, Math.round(s.bri)));
  if (Number.isFinite(s.ct)) out.ct = Math.min(500, Math.max(153, Math.round(s.ct)));
  if (Array.isArray(s.xy) && s.xy.length === 2 && s.xy.every(Number.isFinite)) {
    out.xy = s.xy.map((v) => Math.min(1, Math.max(0, v)));
  }
  if (Number.isFinite(s.transitiontime)) out.transitiontime = Math.max(0, Math.round(s.transitiontime));
  return out;
}
