/* WaLs kiosk front-end */
(function () {
  const $ = (id) => document.getElementById(id);
  const socket = io({ reconnectionDelayMax: 5000 });

  let cfg = { locale: "en-GB", location: { name: "Home" }, ui: { animations: true } };
  let weather = null;

  // ======================================================================
  // config
  // ======================================================================
  fetch("/api/config")
    .then((r) => r.json())
    .then((c) => {
      cfg = c;
      $("place").textContent = c.location?.name || "Home";
      if (c.ui && c.ui.animations === false) document.body.classList.add("no-anim");
      if (c.ui && c.ui.liveBlur === true) document.body.classList.add("live-blur");
      applyTheme(c.ui && c.ui.theme);
      tickClock();
      if (weather) renderWeather(weather);
    })
    .catch(() => {});

  // ======================================================================
  // clock (system clock of the Pi)
  // ======================================================================
  function tickClock() {
    const now = new Date();
    $("clock").textContent = now.toLocaleTimeString(cfg.locale, { hour: "2-digit", minute: "2-digit" });
    $("date").textContent = now.toLocaleDateString(cfg.locale, { weekday: "long", day: "numeric", month: "long" });
    window.Atmos?.clock(now);
  }
  tickClock();
  setInterval(tickClock, 1000);

  // ======================================================================
  // weather
  // ======================================================================
  socket.on("wdata", ({ weather: w, error }) => {
    if (w) {
      weather = w;
      renderWeather(w);
    }
    $("updated").textContent = error
      ? `Offline — ${weather ? "showing last data" : "waiting for data"}`
      : w
      ? `Updated ${new Date(w.fetchedAt).toLocaleTimeString(cfg.locale, { hour: "2-digit", minute: "2-digit" })}`
      : "Waiting for data…";
  });
  socket.on("disconnect", () => ($("updated").textContent = "Reconnecting…"));

  const round = (v) => (v == null || Number.isNaN(v) ? "--" : Math.round(v));

  // ---- selected forecast day ---------------------------------------------
  // null = live "now" view; otherwise a date string ("2026-11-28") from w.daily.
  let selectedDate = null;
  let backToNowT;
  const BACK_TO_NOW_MS = 60_000; // the kiosk returns to "now" by itself

  function selectDay(date) {
    selectedDate = date;
    pickedHour = null;
    clearTimeout(backToNowT);
    if (date) backToNowT = setTimeout(() => selectDay(null), BACK_TO_NOW_MS);
    if (weather) renderWeather(weather);
  }

  const dayName = (date, style = "long") =>
    new Date(date + "T12:00").toLocaleDateString(cfg.locale, { weekday: style });
  const timeOf = (iso) => ((iso || "").slice(11, 16) || "--").replace(/^0/, ""); // "08:20" → "8:20"
  const setStat = (i, label, value) => { $(`k${i}`).textContent = label; $(["feels", "humidity", "wind", "hilo"][i - 1]).textContent = value; };

  function renderWeather(w) {
    // a selected day that dropped out of the forecast (e.g. after midnight) → back to now
    let idx = selectedDate ? w.daily.findIndex((d) => d.date === selectedDate) : -1;
    if (idx <= 0) { selectedDate = null; idx = 0; }

    if (selectedDate) renderDayView(w, w.daily[idx], idx);
    else renderNowView(w);

    // daily row: each card is a button; the shown day is highlighted
    $("daily").innerHTML = w.daily
      .map((day, i) => {
        const dd = WeatherIcons.describe(day.code, true);
        const name = i === 0 ? "Today" : dayName(day.date, "short");
        const active = i === idx;
        return `<button class="day ${i === 0 ? "today" : ""} ${active ? "active" : ""}" data-date="${day.date}"
            aria-pressed="${active}" aria-label="${i === 0 ? "Today" : dayName(day.date)}">
          <div class="d-name">${name}</div>
          <div class="d-icon">${dd.svg}</div>
          <div class="d-max">${round(day.max)}°</div>
          <div class="d-min">${round(day.min)}°</div>
        </button>`;
      })
      .join("");

    window.Atmos?.render({ w, cfg, selectedDate });
  }

  function renderNowView(w) {
    renderNowHero(w);
    $("chartTitle").textContent = "Next 24 hours";
    renderChart(next24(w), { firstLabel: "Now" });
  }

  function renderNowHero(w) {
    heroHour = null; // a picked hour (if any) is re-applied after the chart redraws
    const c = w.current;
    const d = WeatherIcons.describe(c.code, c.isDay);
    document.body.dataset.sky = d.sky;
    $("nowDay").hidden = true;
    $("nowIcon").innerHTML = d.svg;
    $("nowTemp").textContent = round(c.temperature);
    $("nowCond").textContent = d.text;
    const today = w.daily[0];
    setStat(1, "Feels like", `${round(c.apparent)}°`);
    setStat(2, "Humidity", `${round(c.humidity)}%`);
    setStat(3, "Wind", `${round(c.wind)} km/h`);
    setStat(4, "High / Low", today ? `${round(today.max)}° / ${round(today.min)}°` : "--");
  }

  function renderDayView(w, day, idx) {
    renderDayHero(w, day, idx);
    $("chartTitle").textContent = new Date(day.date + "T12:00").toLocaleDateString(cfg.locale, { weekday: "long", day: "numeric", month: "long" });
    renderChart(w.hourly.filter((h) => h.time.startsWith(day.date)), {});
  }

  function renderDayHero(w, day, idx) {
    heroHour = null; // a picked hour (if any) is re-applied after the chart redraws
    const d = WeatherIcons.describe(day.code, true);
    document.body.dataset.sky = d.sky;
    const label = idx === 1 ? "Tomorrow" : dayName(day.date);
    const nowDay = $("nowDay");
    nowDay.hidden = false;
    nowDay.textContent = label;
    $("nowIcon").innerHTML = d.svg;
    $("nowTemp").textContent = round(day.max);
    $("nowCond").textContent = d.text;
    setStat(1, "Low", `${round(day.min)}°`);
    setStat(2, "Rain chance", day.precipProb == null ? "--" : `${round(day.precipProb)}%`);
    setStat(3, "Max wind", day.windMax == null ? "--" : `${round(day.windMax)} km/h`);
    setStat(4, "Sunrise / set", `${timeOf(day.sunrise)}–${timeOf(day.sunset)}`);
  }

  // big area for one picked hour (tap / drag on the chart)
  function renderHourHero(w, p) {
    const d = WeatherIcons.describe(p.code, p.isDay);
    const date = p.time.slice(0, 10);
    const di = w.daily.findIndex((x) => x.date === date);
    const dayLabel = di === 0 ? "Today" : di === 1 ? "Tomorrow" : dayName(date);
    const nowDay = $("nowDay");
    nowDay.hidden = false;
    nowDay.textContent = `${dayLabel} · ${p.time.slice(11, 13)}h`;
    $("nowIcon").innerHTML = d.svg;
    $("nowTemp").textContent = round(p.temperature);
    $("nowCond").textContent = d.text;
    setStat(1, "Feels like", p.apparent == null ? "--" : `${round(p.apparent)}°`);
    setStat(2, "Humidity", p.humidity == null ? "--" : `${round(p.humidity)}%`);
    setStat(3, "Wind", p.wind == null ? "--" : `${round(p.wind)} km/h`);
    setStat(4, "Rain chance", p.precipProb == null ? "--" : `${round(p.precipProb)}%`);
  }

  // big area back to what it shows without a picked hour: now, or the selected day
  function renderBaseHero(w) {
    const idx = selectedDate ? w.daily.findIndex((d) => d.date === selectedDate) : -1;
    if (idx > 0) renderDayHero(w, w.daily[idx], idx);
    else renderNowHero(w);
  }

  $("daily").addEventListener("click", (e) => {
    const card = e.target.closest(".day");
    if (!card || !weather) return;
    const date = card.dataset.date;
    selectDay(date === weather.daily[0]?.date || date === selectedDate ? null : date);
  });

  function next24(w) {
    const nowHour = (w.current.time || "").slice(0, 13); // "YYYY-MM-DDTHH"
    let start = w.hourly.findIndex((h) => h.time.slice(0, 13) >= nowHour);
    if (start < 0) start = 0;
    return w.hourly.slice(start, start + 25);
  }

  let lastChart = { pts: [], opts: {} };
  function renderChart(pts, opts = {}) {
    lastChart = { pts, opts };
    const el = $("chart");
    const W = el.clientWidth || 600;
    const H = el.clientHeight || 120;
    if (pts.length < 2) return (el.innerHTML = "");
    const padT = 22, padB = 34, padX = 14;
    const temps = pts.map((p) => p.temperature);
    let lo = Math.min(...temps), hi = Math.max(...temps);
    if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
    const x = (i) => padX + (i / (pts.length - 1)) * (W - padX * 2);
    const y = (t) => padT + (1 - (t - lo) / (hi - lo)) * (H - padT - padB);

    // smooth curve (Catmull-Rom → Bézier)
    const P = pts.map((p, i) => [x(i), y(p.temperature)]);
    let d = `M${P[0][0]},${P[0][1]}`;
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
    }
    const area = `${d} L${P[P.length - 1][0]},${H - padB} L${P[0][0]},${H - padB} Z`;

    let labels = "";
    const step = W < 420 ? 4 : 3;
    pts.forEach((p, i) => {
      // precipitation probability bars
      if (p.precipProb > 0) {
        const bh = (p.precipProb / 100) * 16;
        labels += `<rect x="${x(i) - 3}" y="${H - padB - bh}" width="6" height="${bh}" rx="2" fill="#8fd0ff" opacity=".55"/>`;
      }
      if (i % step !== 0) return;
      const hr = i === 0 && opts.firstLabel ? opts.firstLabel : p.time.slice(11, 13) + "h";
      labels += `<text class="t-label" x="${x(i)}" y="${y(p.temperature) - 9}" text-anchor="middle">${round(p.temperature)}°</text>`;
      labels += `<text class="h-label" x="${x(i)}" y="${H - 8}" text-anchor="middle">${hr}</text>`;
      if (p.precipProb >= 20)
        labels += `<text class="p-label" x="${x(i)}" y="${H - padB + 13}" text-anchor="middle">${p.precipProb}%</text>`;
      labels += `<circle cx="${x(i)}" cy="${y(p.temperature)}" r="3" fill="#fff"/>`;
    });

    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="tFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <path d="${area}" fill="url(#tFill)"/>
      <path d="${d}" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
      ${labels}
    </svg>`;
    chartGeom = { pts, W, H, padT, padB, x, y };
    drawPickedHour();
  }

  // ---- tap / drag on the chart: details for one hour ------------------------
  let chartGeom = null;
  let pickedHour = null; // ISO time of the picked hour, kept across re-renders
  let heroHour = null;   // hour currently shown in the big area (null = now / day)
  let pickHideT, scrubbing = false;
  const chartEl = $("chart");

  function pickAt(clientX) {
    const g = chartGeom;
    if (!g || g.pts.length < 2) return;
    const rect = chartEl.getBoundingClientRect();
    const px = (clientX - rect.left) * (g.W / rect.width);
    let best = 0;
    g.pts.forEach((_, i) => { if (Math.abs(g.x(i) - px) < Math.abs(g.x(best) - px)) best = i; });
    pickedHour = g.pts[best].time;
    drawPickedHour();
    clearTimeout(pickHideT);
    pickHideT = setTimeout(() => { pickedHour = null; drawPickedHour(); }, 10_000);
    // looking at another day: don't jump back to "now" while you're exploring it
    if (selectedDate) { clearTimeout(backToNowT); backToNowT = setTimeout(() => selectDay(null), BACK_TO_NOW_MS); }
  }

  function drawPickedHour() {
    chartEl.querySelectorAll(".hour-mark, .hour-tip").forEach((n) => n.remove());
    const g = chartGeom;
    const i = g && pickedHour ? g.pts.findIndex((p) => p.time === pickedHour) : -1;
    if (i < 0) {
      pickedHour = null;
      if (heroHour !== null && weather) { heroHour = null; renderBaseHero(weather); }
      return;
    }
    const p = g.pts[i], X = g.x(i), Y = g.y(p.temperature);
    if (weather && heroHour !== p.time) { heroHour = p.time; renderHourHero(weather, p); }

    // vertical guide + ring on the curve
    const NS = "http://www.w3.org/2000/svg";
    const mark = document.createElementNS(NS, "g");
    mark.setAttribute("class", "hour-mark");
    mark.innerHTML = `<line x1="${X}" x2="${X}" y1="0" y2="${g.H - g.padB}" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 3" opacity=".7"/>
      <circle cx="${X}" cy="${Y}" r="6" fill="var(--accent)" stroke="#fff" stroke-width="2"/>`;
    chartEl.querySelector("svg")?.appendChild(mark);

    // detail card, kept inside the chart horizontally
    const d = WeatherIcons.describe(p.code, p.isDay);
    const tip = document.createElement("div");
    tip.className = "hour-tip";
    tip.innerHTML = `<span class="ht-icon">${d.svg}</span>
      <span class="ht-time">${p.time.slice(11, 13)}h</span>
      <span class="ht-temp">${round(p.temperature)}°</span>
      <span class="ht-cond">${d.text}</span>
      ${p.precipProb != null ? `<span class="ht-rain">Rain ${round(p.precipProb)}%</span>` : ""}`;
    chartEl.appendChild(tip);
    const rect = chartEl.getBoundingClientRect();
    const cx = X * (rect.width / g.W), tw = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(rect.width - tw, cx - tw / 2))}px`;
    // above the point if there's room, otherwise below it
    const cy = Y * (rect.height / g.H);
    tip.style.top = cy - tip.offsetHeight - 12 >= 0 ? `${cy - tip.offsetHeight - 12}px` : `${cy + 14}px`;
  }

  chartEl.addEventListener("pointerdown", (e) => {
    scrubbing = true;
    try { chartEl.setPointerCapture(e.pointerId); } catch {} // keep scrubbing outside the chart
    pickAt(e.clientX);
  });
  chartEl.addEventListener("pointermove", (e) => { if (scrubbing) pickAt(e.clientX); });
  ["pointerup", "pointercancel"].forEach((ev) => chartEl.addEventListener(ev, () => (scrubbing = false)));

  let resizeT;
  window.addEventListener("resize", () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => renderChart(lastChart.pts, lastChart.opts), 150);
  });

  // ======================================================================
  // room sensor (ESP32) + dimming
  // ======================================================================
  socket.on("room", (r) => {
    window.Atmos?.room(r);
    const el = $("indoor");
    // hidden when no sensor is configured or it hasn't answered yet after start-up
    el.hidden = !r.configured || r.status === "waiting" || r.status === "disabled";
    const offline = r.status === "offline";
    el.classList.toggle("offline", offline);
    if (offline) {
      const since = r.offlineSince ? new Date(r.offlineSince) : null;
      const t = since ? since.toLocaleTimeString(cfg.locale, { hour: "2-digit", minute: "2-digit" }) : "";
      $("inOffline").textContent = t ? `Sensor offline since ${t}` : "Sensor offline";
    }
    $("inTemp").textContent = offline || r.temperature == null ? "--°" : `${r.temperature.toFixed(1)}°`;
    $("inHum").textContent = offline || r.humidity == null ? "--%" : `${Math.round(r.humidity)}%`;
    el.title = r.lux == null ? "" : `${Math.round(r.lux)} lx`;
    $("darkWarn").hidden = !r.dark;
  });

  // Screen switched off (touch sensor): the first tap only wakes it up, it never
  // reaches the buttons underneath.
  $("offGuard").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    fetch("/api/display/wake", { method: "POST" }).catch(() => {});
  });
  $("offGuard").addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });

  // Screens without a controllable backlight are darkened with an overlay.
  let guardT;
  socket.on("display", (d) => {
    // show the tap guard at once; remove it a moment after the screen is back on, so
    // the end of the waking tap can't land on a button underneath
    clearTimeout(guardT);
    if (d.manualOff) $("offGuard").hidden = false;
    else guardT = setTimeout(() => ($("offGuard").hidden = true), 700);
    const pct = d.mode === "software" ? d.softPercent : 100;
    $("dim").style.opacity = String(((100 - pct) / 100) * 0.85);
  });

  // ======================================================================
  // mouse pointer: ?cursor=hidden (always hidden) | auto (default: hidden
  // while using the touchscreen, shown again when a real mouse moves)
  // ======================================================================
  (function cursor() {
    const mode = new URLSearchParams(location.search).get("cursor") || "auto";
    const hide = () => document.body.classList.add("no-cursor");
    const show = () => document.body.classList.remove("no-cursor");
    hide();
    if (mode === "hidden") return;
    let idle;
    document.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      show();
      clearTimeout(idle);
      idle = setTimeout(hide, 3000);
    }, { passive: true });
    document.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch" || e.pointerType === "pen") { clearTimeout(idle); hide(); }
    }, { passive: true });
  })();

  // ======================================================================
  // hue
  // ======================================================================
  const body = $("lightsBody");
  const openRooms = new Set(JSON.parse(localStorage.getItem("openRooms") || "[]"));
  const recent = new Map(); // key -> timestamp of last local change (ignore stale polls)
  let hue = null;
  let lastStatus = null;
  let dragging = null;

  const touched = (key) => recent.set(key, Date.now());
  const isFresh = (key) => Date.now() - (recent.get(key) || 0) < 2500;

  socket.on("hue", (s) => {
    hue = s;
    window.Atmos?.hue(s);
    if (s.status !== "ok") {
      lastStatus = s.status;
      renderHueStatus(s);
      return;
    }
    if (lastStatus !== "ok") body.innerHTML = "";
    lastStatus = "ok";
    renderRooms(s);
  });

  function renderHueStatus(s) {
    $("allOff").hidden = true;
    const msg = escapeHtml(s.message || "");
    let html = "";
    if (s.status === "unpaired") {
      html = `<div class="empty"><div class="big-icon">◎</div>
        <div>${msg}</div>
        ${s.bridgeIp ? `<div class="ip">Bridge: ${escapeHtml(s.bridgeIp)}</div>` : ""}
        <button class="pill primary" data-act="pair">Pair</button></div>`;
    } else if (s.status === "pairing") {
      html = `<div class="empty"><div class="big-icon">◎</div>
        <div>Press the link button on the bridge now…</div>
        <div class="ip">${s.pairSecondsLeft}s left</div></div>`;
    } else {
      html = `<div class="empty"><div>${msg || "Connecting to Hue…"}</div></div>`;
    }
    body.innerHTML = html;
  }

  // ---- colour helpers --------------------------------------------------
  function xyToRgb([x, y], bri = 254) {
    const z = 1 - x - y;
    const Y = 1;
    const X = (Y / y) * x;
    const Z = (Y / y) * z;
    let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
    let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
    let b = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
    const m = Math.max(r, g, b, 1e-6);
    [r, g, b] = [r / m, g / m, b / m].map((v) => Math.max(0, v));
    const gam = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
    return `rgb(${[r, g, b].map((v) => Math.round(gam(v) * 255)).join(",")})`;
  }
  function ctToRgb(mired) {
    const t = 1e6 / mired / 100;
    let r, g, b;
    if (t <= 66) {
      r = 255;
      g = 99.47 * Math.log(t) - 161.12;
      b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
    } else {
      r = 329.7 * Math.pow(t - 60, -0.1332);
      g = 288.12 * Math.pow(t - 60, -0.0755);
      b = 255;
    }
    const c = (v) => Math.round(Math.min(255, Math.max(0, v)));
    return `rgb(${c(r)},${c(g)},${c(b)})`;
  }
  function lightColor(l) {
    if (l.colormode === "xy" && l.xy) return xyToRgb(l.xy);
    if (l.colormode === "hs" && l.xy) return xyToRgb(l.xy);
    if (l.ctValue) return ctToRgb(l.ctValue);
    return "#ffd9a0";
  }

  const SWATCHES = [
    { label: "Warm", ct: 454 },
    { label: "Neutral", ct: 300 },
    { label: "Cool", ct: 200 },
    { label: "Red", xy: [0.675, 0.322] },
    { label: "Orange", xy: [0.58, 0.39] },
    { label: "Pink", xy: [0.45, 0.22] },
    { label: "Purple", xy: [0.27, 0.12] },
    { label: "Blue", xy: [0.153, 0.06] },
    { label: "Cyan", xy: [0.17, 0.34] },
    { label: "Green", xy: [0.2, 0.68] },
  ];

  const pct = (bri) => `${Math.round((bri / 254) * 100)}%`;

  // ---- rendering (keyed, in-place so sliders aren't disturbed) --------------
  function renderRooms(s) {
    $("allOff").hidden = !s.rooms.some((r) => r.anyOn);
    if (!s.rooms.length) {
      body.innerHTML = `<div class="empty">No lights found on the bridge.</div>`;
      return;
    }
    if (body.querySelector(".empty")) body.innerHTML = "";

    const seen = new Set();
    s.rooms.forEach((room, idx) => {
      seen.add(room.id);
      let el = body.querySelector(`.room[data-id="${CSS.escape(room.id)}"]`);
      if (!el) {
        el = buildRoom(room, s);
      }
      if (body.children[idx] !== el) body.insertBefore(el, body.children[idx] || null);
      updateRoom(el, room, s);
    });
    [...body.querySelectorAll(".room")].forEach((el) => !seen.has(el.dataset.id) && el.remove());
  }

  function buildRoom(room, s) {
    const el = document.createElement("div");
    el.className = "room";
    el.dataset.id = room.id;
    el.innerHTML = `
      <div class="room-top">
        <div class="room-name" data-act="expand"><div class="n"></div><div class="s"></div></div>
        <button class="expand" data-act="expand" aria-label="Show lights">▾</button>
        <button class="toggle" data-act="room-toggle" aria-label="Toggle room"></button>
      </div>
      <input class="slider" type="range" min="1" max="254" data-act="room-bri" />
      <div class="scenes"></div>
      <div class="light-list"></div>`;
    if (openRooms.has(room.id)) el.classList.add("open");
    return el;
  }

  function updateRoom(el, room, s) {
    const lights = room.lights.map((id) => s.lights[id]).filter(Boolean);
    const onLights = lights.filter((l) => l.on);
    const color = onLights[0] ? lightColor(onLights[0]) : "#ffd9a0";
    const key = `room:${room.id}`;

    if (!isFresh(key)) {
      el.classList.toggle("on", room.anyOn);
      el.querySelector(".toggle").classList.toggle("on", room.anyOn);
    }
    el.style.setProperty("--hue-color", color);
    el.querySelector(".n").textContent = room.name;
    el.querySelector(".s").textContent = room.anyOn
      ? `${onLights.length} of ${lights.length} on · ${pct(room.bri)}`
      : `${lights.length} light${lights.length > 1 ? "s" : ""} · off`;

    const slider = el.querySelector('[data-act="room-bri"]');
    if (dragging !== slider && !isFresh(key)) setSlider(slider, room.bri);

    // scenes
    const sc = el.querySelector(".scenes");
    const sig = room.scenes.map((x) => x.id).join(",");
    if (sc.dataset.sig !== sig) {
      sc.dataset.sig = sig;
      sc.innerHTML = room.scenes
        .map((x) => `<button class="scene" data-act="scene" data-scene="${escapeHtml(x.id)}">${escapeHtml(x.name)}</button>`)
        .join("");
      sc.hidden = !room.scenes.length;
    }

    // individual lights
    const list = el.querySelector(".light-list");
    const lsig = room.lights.join(",");
    if (list.dataset.sig !== lsig) {
      list.dataset.sig = lsig;
      list.innerHTML = lights
        .map(
          (l) => `<div class="light" data-light="${escapeHtml(l.id)}">
            <div class="ln"><i class="dot"></i><span>${escapeHtml(l.name)}</span></div>
            <button class="toggle" data-act="light-toggle" aria-label="Toggle light"></button>
            ${l.dimmable ? `<input class="slider" type="range" min="1" max="254" data-act="light-bri" />` : ""}
            ${
              l.color || l.ct
                ? `<div class="swatches">${SWATCHES.filter((w) => (w.xy ? l.color : l.ct || l.color))
                    .map(
                      (w, i) =>
                        `<button class="swatch" data-act="swatch" data-i="${SWATCHES.indexOf(w)}" aria-label="${w.label}"
                          style="background:${w.xy ? xyToRgb(w.xy) : ctToRgb(w.ct)}"></button>`
                    )
                    .join("")}</div>`
                : ""
            }
          </div>`
        )
        .join("");
    }
    lights.forEach((l) => {
      const le = list.querySelector(`[data-light="${CSS.escape(l.id)}"]`);
      if (!le) return;
      const lkey = `light:${l.id}`;
      le.style.setProperty("--hue-color", lightColor(l));
      le.classList.toggle("unreachable", !l.reachable);
      if (!isFresh(lkey)) {
        le.classList.toggle("on", l.on);
        le.querySelector(".toggle").classList.toggle("on", l.on);
      }
      const ls = le.querySelector('[data-act="light-bri"]');
      if (ls && dragging !== ls && !isFresh(lkey)) setSlider(ls, l.bri);
    });
  }

  function setSlider(slider, v) {
    slider.value = v;
    slider.style.setProperty("--pct", `${((v - 1) / 253) * 100}%`);
  }

  // ---- commands --------------------------------------------------------------
  async function api(method, url, body) {
    try {
      const r = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
    } catch (e) {
      toast(`Hue: ${e.message}`);
    }
  }

  // throttle per key: send at most every `ms`, always send the last value
  const throttles = new Map();
  function throttled(key, ms, fn) {
    const t = throttles.get(key) || { last: 0, timer: null, fn: null };
    t.fn = fn;
    const wait = t.last + ms - Date.now();
    if (wait <= 0) {
      t.last = Date.now();
      fn();
    } else if (!t.timer) {
      t.timer = setTimeout(() => {
        t.timer = null;
        t.last = Date.now();
        t.fn();
      }, wait);
    }
    throttles.set(key, t);
  }

  const roomEl = (t) => t.closest(".room");
  const lightEl = (t) => t.closest(".light");

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-act]");
    if (!t) return;
    const act = t.dataset.act;
    const room = roomEl(t);
    const rid = room?.dataset.id;

    if (act === "pair") {
      api("POST", "/api/hue/pair");
    } else if (act === "expand") {
      room.classList.toggle("open");
      room.classList.contains("open") ? openRooms.add(rid) : openRooms.delete(rid);
      localStorage.setItem("openRooms", JSON.stringify([...openRooms]));
    } else if (act === "room-toggle") {
      const on = !t.classList.contains("on");
      touched(`room:${rid}`);
      t.classList.toggle("on", on);
      room.classList.toggle("on", on);
      api("PUT", `/api/hue/rooms/${encodeURIComponent(rid)}`, { on });
    } else if (act === "light-toggle") {
      const le = lightEl(t);
      const on = !t.classList.contains("on");
      touched(`light:${le.dataset.light}`);
      t.classList.toggle("on", on);
      le.classList.toggle("on", on);
      api("PUT", `/api/hue/lights/${encodeURIComponent(le.dataset.light)}`, { on });
    } else if (act === "scene") {
      touched(`room:${rid}`);
      api("POST", `/api/hue/rooms/${encodeURIComponent(rid)}/scene/${encodeURIComponent(t.dataset.scene)}`);
    } else if (act === "swatch") {
      const le = lightEl(t);
      const w = SWATCHES[Number(t.dataset.i)];
      le.style.setProperty("--hue-color", w.xy ? xyToRgb(w.xy) : ctToRgb(w.ct));
      api("PUT", `/api/hue/lights/${encodeURIComponent(le.dataset.light)}`, w.xy ? { on: true, xy: w.xy } : { on: true, ct: w.ct });
    }
  });

  $("allOff").addEventListener("click", () => {
    if (!hue) return;
    hue.rooms.filter((r) => r.type !== "Zone" && r.anyOn).forEach((r) => {
      touched(`room:${r.id}`);
      api("PUT", `/api/hue/rooms/${encodeURIComponent(r.id)}`, { on: false });
    });
    body.querySelectorAll(".room, .toggle").forEach((e) => e.classList.remove("on"));
  });

  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (!t.matches?.(".slider")) return;
    dragging = t;
    const v = Number(t.value);
    setSlider(t, v);
    if (t.dataset.act === "room-bri") {
      const rid = roomEl(t).dataset.id;
      touched(`room:${rid}`);
      roomEl(t).classList.add("on");
      roomEl(t).querySelector(".room-top .toggle").classList.add("on");
      // Hue recommends max ~1 group command / second
      throttled(`room:${rid}`, 500, () => api("PUT", `/api/hue/rooms/${encodeURIComponent(rid)}`, { on: true, bri: v, transitiontime: 2 }));
    } else if (t.dataset.act === "light-bri") {
      const lid = lightEl(t).dataset.light;
      touched(`light:${lid}`);
      throttled(`light:${lid}`, 150, () => api("PUT", `/api/hue/lights/${encodeURIComponent(lid)}`, { on: true, bri: v, transitiontime: 1 }));
    }
  });
  const endDrag = () => (dragging = null);
  document.addEventListener("change", endDrag);
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("touchend", endDrag);

  // ---- misc -------------------------------------------------------------------
  let toastT;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (el.hidden = true), 3500);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ======================================================================
  // themes: Glass (default) and Atmos. Chosen on screen, saved on the Pi.
  // ======================================================================
  function applyTheme(t) {
    const theme = t === "atmos" ? "atmos" : "glass";
    if (document.body.dataset.theme === theme && applyTheme.done) return;
    applyTheme.done = true;
    document.body.dataset.theme = theme;
    // the Lights panel lives beside the weather in Glass, in a drawer in Atmos
    const lights = $("lights");
    if (theme === "atmos") $("aPanel").appendChild(lights);
    else { $("glassView").appendChild(lights); window.Atmos?.closeDrawer(); }
    document.querySelectorAll("[data-set-theme]").forEach((b) => b.classList.toggle("current", b.dataset.setTheme === theme));
    window.Atmos?.setActive(theme === "atmos");
    if (weather) renderWeather(weather);
  }
  socket.on("theme", applyTheme); // another screen (or this one) changed it

  async function chooseTheme(t) {
    applyTheme(t);
    $("tpick").hidden = true;
    try {
      const r = await fetch("/api/ui/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: t }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      toast(`Theme not saved: ${e.message}`);
    }
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-theme-picker]")) { $("tpick").hidden = false; return; }
    const set = e.target.closest("[data-set-theme]");
    if (set) { chooseTheme(set.dataset.setTheme); return; }
    if (e.target.id === "tpick") $("tpick").hidden = true; // tap outside the card
  });

  // ======================================================================
  // screen brightness: slider + Auto (follow the room light)
  // ======================================================================
  let disp = null;          // last display state from the server
  let sensorOn = false;     // a room light sensor is configured
  let brightDragging = false, brightCloseT;
  const bright = $("bright"), bSlider = $("brightSlider");

  function setBrightSlider(p) {
    if (p == null) return;
    bSlider.value = p;
    bSlider.style.setProperty("--pct", `${((p - 5) / 95) * 100}%`);
    $("brightVal").textContent = `${Math.round(p)}%`;
  }
  function renderBright() {
    if (!disp) return;
    const can = disp.canControl;
    const autoOk = can && disp.autoAvailable && sensorOn;
    bSlider.disabled = !can;
    $("brightAuto").hidden = !autoOk;
    $("brightAuto").setAttribute("aria-pressed", String(!!(disp.auto && autoOk)));
    if (!brightDragging) setBrightSlider(disp.percent ?? disp.targetPercent);
    $("brightNote").textContent = !can
      ? "This screen's brightness can't be controlled."
      : disp.manualOff ? "The screen is switched off (touch sensor)."
      : autoOk && disp.auto ? "Follows the room light. Move the slider to set it yourself."
      : autoOk ? "Fixed level. Tap Auto to follow the room light again."
      : "";
  }
  function keepBrightOpen() { clearTimeout(brightCloseT); brightCloseT = setTimeout(() => (bright.hidden = true), 10_000); }
  socket.on("display", (d) => { disp = d; renderBright(); });
  socket.on("room", (r) => { sensorOn = !!r.configured; renderBright(); });

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-bright]")) { renderBright(); bright.hidden = false; keepBrightOpen(); }
    else if (e.target === bright) bright.hidden = true; // tap outside the card
  });
  bSlider.addEventListener("input", () => {
    brightDragging = true;
    keepBrightOpen();
    const p = Number(bSlider.value);
    setBrightSlider(p);
    $("brightAuto").setAttribute("aria-pressed", "false");
    throttled("brightness", 120, () =>
      fetch("/api/display/brightness", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ percent: p }) }).catch(() => {}));
  });
  bSlider.addEventListener("change", () => { brightDragging = false; });
  ["pointerup", "pointercancel"].forEach((ev) => bSlider.addEventListener(ev, () => (brightDragging = false)));
  $("brightAuto").addEventListener("click", () => {
    keepBrightOpen();
    const on = $("brightAuto").getAttribute("aria-pressed") !== "true";
    fetch("/api/display/auto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ auto: on }) }).catch(() => {});
  });

  window.WaLsApp = { selectDay };

  // ======================================================================
  // hidden kiosk menu: hold the clock 5 s (touch or mouse), or Ctrl+Alt+Q
  // ======================================================================
  (function kioskMenu() {
    const menu = $("kmenu"), text = $("kmText");
    const holders = [$("clock"), ...document.querySelectorAll("[data-hold-menu]")]; // Glass and Atmos clocks
    const defaultText = text.textContent;
    let holdT, cueT, autoClose;

    const open = () => {
      text.textContent = defaultText;
      menu.querySelectorAll("button").forEach((b) => (b.disabled = false));
      menu.hidden = false;
      clearTimeout(autoClose);
      autoClose = setTimeout(close, 15000); // never leave it open by accident
    };
    const close = () => { menu.hidden = true; clearTimeout(autoClose); };
    const cancelHold = () => { clearTimeout(holdT); clearTimeout(cueT); holders.forEach((h) => h.classList.remove("holding")); };

    holders.forEach((clock) => {
      clock.addEventListener("pointerdown", () => {
        cancelHold();
        cueT = setTimeout(() => clock.classList.add("holding"), 1000); // progress bar after 1 s
        holdT = setTimeout(() => { cancelHold(); open(); }, 5000);
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => clock.addEventListener(ev, cancelHold));
    });

    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.altKey && e.code === "KeyQ") { e.preventDefault(); open(); }
      else if (e.key === "Escape" && !menu.hidden) close();
    });

    menu.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-km]");
      if (!b) { if (e.target === menu) close(); return; }
      const action = b.dataset.km;
      if (action === "cancel") return close();
      menu.querySelectorAll("button").forEach((x) => (x.disabled = true));
      text.textContent = action === "exit" ? "Leaving the kiosk…" : "Restarting the kiosk…";
      clearTimeout(autoClose);
      try {
        const r = await fetch(`/api/kiosk/${action}`, { method: "POST" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
      } catch (err) {
        close();
        toast(err.message);
      }
    });
  })();

  // Block context menu / pinch zoom on the kiosk
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("gesturestart", (e) => e.preventDefault());
})();
