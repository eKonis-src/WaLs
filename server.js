// WaLs — Weather & Lights kiosk server.
//
// Weather refresh rules (30 s + midnight):
//   * refresh + push to every screen every 30 seconds
//   * an extra refresh exactly at midnight on the system clock, every day
//
// Hue: talks to the bridge on the LAN and pushes light state to the screen.

import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import express from "express";
import { Server } from "socket.io";
import { fetchWeather } from "./lib/weather.js";
import { Hue } from "./lib/hue.js";
import { RoomSensor } from "./lib/sensor.js";
import { Display } from "./lib/display.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.WALS_DATA_DIR || path.join(ROOT, "data");

const REFRESH_INTERVAL_MS = 30_000; // time between refreshes — do not change

// ---- config -----------------------------------------------------------------

function loadConfig() {
  const example = JSON.parse(fs.readFileSync(path.join(ROOT, "config.example.json"), "utf8"));
  let user = {};
  const file = process.env.WALS_CONFIG || path.join(ROOT, "config.json");
  if (fs.existsSync(file)) user = JSON.parse(fs.readFileSync(file, "utf8"));
  return {
    ...example,
    ...user,
    location: { ...example.location, ...user.location },
    hue: { ...example.hue, ...user.hue },
    ui: { ...example.ui, ...user.ui },
    sensor: { ...example.sensor, ...user.sensor },
    display: { ...example.display, ...user.display },
  };
}

const config = loadConfig();
const PORT = Number(process.env.PORT || config.port || 3000);
// All interfaces by default, so phones and computers on the home Wi-Fi can open
// the page. The API has no login: anyone on the network can control the lights.
// Set host to "127.0.0.1" (config.json or HOST=) to keep it on this machine only.
const HOST = process.env.HOST || config.host || "0.0.0.0";

const isLoopback = (addr = "") => addr === "::1" || addr.startsWith("127.") || addr.startsWith("::ffff:127.");

function lanUrls() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => `http://${i.address}:${PORT}`);
}

// ---- web server ---------------------------------------------------------------

const app = express();
app.use(express.json({ limit: "16kb" }));
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(ROOT, "public"), { maxAge: 0 }));

app.get("/healthz", (_req, res) => res.send("ok"));

// ---- UI theme (chosen on screen, saved in data/ui.json) -------------------------
const THEMES = ["glass", "atmos"];
const UI_FILE = path.join(DATA_DIR, "ui.json");
let uiPrefs = {};
try { uiPrefs = JSON.parse(fs.readFileSync(UI_FILE, "utf8")); } catch {}
function saveUiPrefs() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(UI_FILE, JSON.stringify(uiPrefs, null, 2));
  } catch (e) {
    console.error("[ui] could not save preferences:", e.message);
  }
}
const currentTheme = () => (THEMES.includes(uiPrefs.theme) ? uiPrefs.theme : THEMES.includes(config.ui.theme) ? config.ui.theme : "glass");

app.get("/api/config", (_req, res) =>
  res.json({ location: config.location, locale: config.locale, ui: { ...config.ui, theme: currentTheme() }, themes: THEMES })
);

app.post("/api/ui/theme", (req, res) => {
  const theme = req.body?.theme;
  if (!THEMES.includes(theme)) return res.status(400).json({ ok: false, error: "unknown theme" });
  uiPrefs.theme = theme;
  saveUiPrefs();
  io.emit("theme", theme); // every screen switches
  res.json({ ok: true, theme });
});

// ---- weather ------------------------------------------------------------------

let weather = null;
let weatherError = null;

async function getAndSend(reason) {
  try {
    weather = await fetchWeather(config.location);
    weatherError = null;
  } catch (e) {
    weatherError = e.message;
    console.error(`[weather] ${reason} refresh failed:`, e.message);
  }
  io.emit("wdata", { weather, error: weatherError, reason });
}

app.get("/api/weather", (_req, res) => res.json({ weather, error: weatherError }));

// Re-arm a timer for the next local midnight each day (handles DST and
// clock changes better than a fixed 24h setInterval).
function scheduleMidnight(fn) {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const ms = midnight.getTime() - now.getTime();
  setTimeout(() => {
    fn();
    scheduleMidnight(fn);
  }, ms + 100);
  console.log(`[weather] next midnight refresh in ${Math.round(ms / 1000)}s (${midnight.toString()})`);
}

// ---- hue ----------------------------------------------------------------------

const hue = new Hue({ dataDir: DATA_DIR, configuredIp: config.hue.bridgeIp });
hue.on("state", (s) => io.emit("hue", s));

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
};

app.post("/api/hue/pair", wrap(() => hue.startPairing()));
app.put("/api/hue/lights/:id", wrap((req) => hue.setLight(req.params.id, req.body)));
app.put("/api/hue/rooms/:id", wrap((req) => hue.setRoom(req.params.id, req.body)));
app.post("/api/hue/rooms/:id/scene/:scene", wrap((req) => hue.recallScene(req.params.id, req.params.scene)));

// ---- room sensor + auto brightness -------------------------------------------

const room = new RoomSensor(config.sensor);
const display = new Display(config.display, { auto: uiPrefs.brightnessAuto, percent: uiPrefs.brightnessPercent });
display.on("prefs", (p) => {
  uiPrefs.brightnessAuto = p.auto;
  if (Number.isFinite(p.percent)) uiPrefs.brightnessPercent = p.percent;
  saveUiPrefs();
});
room.on("reading", (r) => {
  display.setLux(r.lux);
  io.emit("room", r);
});
display.on("state", (d) => io.emit("display", d));

app.get("/api/room", (_req, res) => res.json(room.snapshot()));
app.get("/api/display", (_req, res) => res.json(display.snapshot()));
app.post("/api/display/wake", (_req, res) => res.json({ ok: display.wake() }));
// on-screen brightness control
app.post("/api/display/brightness", (req, res) => res.json({ ok: display.setManual(Number(req.body?.percent)) }));
app.post("/api/display/auto", (req, res) => res.json({ ok: display.setAuto(req.body?.auto !== false) }));

// ---- kiosk control (hidden menu: hold the clock 5 s, or Ctrl+Alt+Q) -----------
// Runs the root helper installed by kiosk/install.sh through a sudo rule that
// allows only "exit" and "restart".

const KIOSK_CTL = "/usr/local/sbin/wals-kiosk-ctl";

app.post("/api/kiosk/:action", (req, res) => {
  const action = req.params.action;
  // only the kiosk screen itself may stop or restart the kiosk, not other devices
  if (!isLoopback(req.socket.remoteAddress)) {
    return res.status(403).json({ ok: false, error: "Only available on the kiosk screen itself" });
  }
  if (action !== "exit" && action !== "restart") return res.status(404).json({ ok: false, error: "unknown action" });
  if (!fs.existsSync(KIOSK_CTL)) {
    return res.status(501).json({ ok: false, error: "Only available on the Pi kiosk (run kiosk/install.sh)" });
  }
  // answer first: stopping the kiosk closes the browser that sent this request
  res.status(202).json({ ok: true });
  console.log(`[kiosk] ${action} requested from the screen`);
  setTimeout(() => {
    execFile("sudo", ["-n", KIOSK_CTL, action], { timeout: 20_000 }, (err, _out, stderr) => {
      if (err) console.error(`[kiosk] ${action} failed:`, stderr || err.message);
    });
  }, 400);
});

// ---- sockets ------------------------------------------------------------------

io.on("connection", (socket) => {
  socket.emit("wdata", { weather, error: weatherError, reason: "connect" });
  socket.emit("hue", hue.snapshot());
  socket.emit("room", room.snapshot());
  socket.emit("display", display.snapshot());
  socket.on("refresh", () => socket.emit("wdata", { weather, error: weatherError, reason: "client" }));
});

// ---- start --------------------------------------------------------------------

server.listen(PORT, HOST, () => {
  console.log(`WaLs listening on http://${HOST}:${PORT}`);
  if (HOST === "0.0.0.0" || HOST === "::") {
    for (const url of lanUrls()) console.log(`  on your network: ${url}`);
  }
  getAndSend("startup");
  setInterval(() => getAndSend("interval"), REFRESH_INTERVAL_MS);
  scheduleMidnight(() => getAndSend("midnight"));
  room.start();
  display.start();
  hue.start().catch((e) => console.error("[hue] start failed:", e.message));
});
