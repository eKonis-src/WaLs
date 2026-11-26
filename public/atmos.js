/* WaLs "Atmos" theme: editorial layout over an atmospheric, weather-tinted backdrop.
   app.js owns the data and state; it calls Atmos.render / room / hue / clock. */
(function () {
  const $ = (id) => document.getElementById(id);
  const round = (v) => (v == null || Number.isNaN(v) ? "--" : Math.round(v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let active = false;
  let cfg = { locale: "en-GB", location: { name: "Home" } };

  // ---------------------------------------------------------------- background
  // Drawn once per weather type / screen size on a canvas: cheap for the Pi.
  const PALETTES = {
    "clear-day":   { top: "#29496a", bottom: "#0d1a2b", glow: "rgba(246,193,119,.35)", accent: "#f6c177" },
    "clear-night": { top: "#0f1a33", bottom: "#04070f", glow: null, accent: "#a5b4fc", stars: true },
    cloudy:        { top: "#3b4950", bottom: "#141c20", accent: "#b9c8cf" },
    fog:           { top: "#4c5659", bottom: "#1d2326", accent: "#d3dbde", fog: true },
    drizzle:       { top: "#36524d", bottom: "#0f1d1c", accent: "#8fd3c1", rain: 0.55 },
    rain:          { top: "#2f4b47", bottom: "#0c1817", accent: "#8fd3c1", rain: 1 },
    snow:          { top: "#5a6878", bottom: "#222b37", accent: "#dbeafe", snow: true },
    thunder:       { top: "#2a2d3c", bottom: "#090b12", accent: "#c4b5fd", rain: 1 },
  };
  function paletteFor(sky) {
    const night = sky.endsWith("-night") && sky !== "clear-night";
    const base = PALETTES[night ? sky.replace(/-night$/, "") : sky] || PALETTES.cloudy;
    if (!night) return base;
    return { ...base, top: shade(base.top, 0.55), bottom: shade(base.bottom, 0.6), glow: null };
  }
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
    return `rgb(${c.join(",")})`;
  }
  function rng(seed) { // small deterministic PRNG: the backdrop doesn't change on redraw
    return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  let drawnKey = "";
  function drawBackground(force) {
    if (!active) return;
    const cv = $("aBg");
    const W = window.innerWidth, H = window.innerHeight;
    const sky = document.body.dataset.sky || "cloudy";
    const key = `${sky}:${W}x${H}`;
    if (!force && key === drawnKey) return;
    drawnKey = key;
    cv.width = W; cv.height = H; // 1:1 pixels — sharp enough and light on the CPU
    const g = cv.getContext("2d");
    const p = paletteFor(sky);
    const rand = rng(7);
    document.getElementById("atmosView").style.setProperty("--a-accent", p.accent);

    let lg = g.createLinearGradient(0, 0, W * 0.3, H);
    lg.addColorStop(0, p.top); lg.addColorStop(1, p.bottom);
    g.fillStyle = lg; g.fillRect(0, 0, W, H);

    if (p.glow) { // low sun
      const rg = g.createRadialGradient(W * 0.85, H * 0.12, 0, W * 0.85, H * 0.12, Math.max(W, H) * 0.6);
      rg.addColorStop(0, p.glow); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    // soft cloud / mist masses
    const masses = p.fog ? 16 : 9;
    for (let i = 0; i < masses; i++) {
      const x = rand() * W, y = rand() * H * 0.8, r = (0.18 + rand() * 0.35) * Math.max(W, H);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(255,255,255,${(p.fog ? 0.09 : 0.05) + rand() * 0.04})`);
      rg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    if (p.stars) {
      for (let i = 0; i < (W * H) / 2500; i++) {
        g.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.6})`;
        g.fillRect(rand() * W, rand() * H * 0.75, rand() < 0.1 ? 2 : 1, rand() < 0.1 ? 2 : 1);
      }
    }
    if (p.snow) {
      for (let i = 0; i < (W * H) / 1800; i++) {
        const x = rand() * W, y = rand() * H, r = 0.6 + rand() * 2.2;
        g.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.5})`;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
    if (p.rain) drawRainOnGlass(g, W, H, rand, p.rain);

    // vignette so text stays readable at the edges
    const vg = g.createRadialGradient(W * 0.55, H * 0.45, Math.min(W, H) * 0.2, W * 0.55, H * 0.45, Math.max(W, H) * 0.85);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.55)");
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
  }

  function drawRainOnGlass(g, W, H, rand, intensity) {
    // darker cloud texture behind the glass
    for (let i = 0; i < 14; i++) {
      const x = rand() * W, y = rand() * H, r = (0.08 + rand() * 0.22) * Math.max(W, H);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(0,0,0,${0.12 + rand() * 0.14})`); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    const scale = Math.max(1, Math.min(W, H) / 600); // bigger drops on bigger screens
    const count = Math.round(((W * H) / 520) * intensity);
    for (let i = 0; i < count; i++) {
      const x = rand() * W, y = rand() * H;
      const r = (0.7 + Math.pow(rand(), 2.4) * 6.5) * scale; // mostly small, some big drops
      const ry = r * (1.05 + rand() * 0.35);
      // body: a little darker than what's behind it
      g.fillStyle = `rgba(0,0,0,${0.16 + rand() * 0.12})`;
      g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, Math.PI * 2); g.fill();
      if (r < 1.4) continue;
      // refracted light: bright lower edge
      const lo = g.createLinearGradient(x, y - ry, x, y + ry);
      lo.addColorStop(0, "rgba(255,255,255,0)"); lo.addColorStop(0.65, "rgba(255,255,255,.05)"); lo.addColorStop(1, "rgba(255,255,255,.42)");
      g.fillStyle = lo;
      g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, Math.PI * 2); g.fill();
      // dark rim at the top
      g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = Math.max(0.6, r * 0.18);
      g.beginPath(); g.ellipse(x, y, r * 0.92, ry * 0.92, 0, 1.15 * Math.PI, 1.85 * Math.PI); g.stroke();
      // small specular highlight, top-left
      g.fillStyle = "rgba(255,255,255,.65)";
      g.beginPath(); g.ellipse(x - r * 0.35, y - ry * 0.4, Math.max(0.5, r * 0.18), Math.max(0.5, ry * 0.14), -0.5, 0, Math.PI * 2); g.fill();
    }
    // trails running down the glass
    const trails = Math.round((W / 160) * intensity);
    for (let i = 0; i < trails; i++) {
      let x = rand() * W, y = rand() * H * 0.6;
      const len = H * (0.12 + rand() * 0.5), wdt = (1.2 + rand() * 2) * scale;
      g.strokeStyle = "rgba(0,0,0,.18)"; g.lineWidth = wdt + 1;
      g.beginPath(); g.moveTo(x, y);
      const pts = [];
      for (let s = 0; s < len; s += 6) { x += (rand() - 0.5) * 1.8; pts.push([x, y + s]); g.lineTo(x, y + s); }
      g.stroke();
      g.strokeStyle = "rgba(255,255,255,.16)"; g.lineWidth = wdt * 0.45;
      g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px + wdt * 0.25, py) : g.moveTo(px + wdt * 0.25, py))); g.stroke();
      const [ex, ey] = pts[pts.length - 1] || [x, y]; // drop at the end of the trail
      g.fillStyle = "rgba(255,255,255,.35)";
      g.beginPath(); g.ellipse(ex, ey + wdt, wdt * 1.1, wdt * 1.4, 0, 0, Math.PI * 2); g.fill();
    }
  }

  let resizeT;
  window.addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => { drawBackground(false); if (last) render(last); }, 200); });

  // ---------------------------------------------------------------- helpers
  const dayName = (date, style = "long") => new Date(date + "T12:00").toLocaleDateString(cfg.locale, { weekday: style });
  const hhmm = (iso) => (iso || "").slice(11, 16).replace(/^0/, "");
  function tempColor(t) {
    const stops = [[-5, [91, 141, 239]], [5, [108, 195, 213]], [12, [233, 196, 106]], [20, [244, 162, 97]], [28, [231, 111, 81]]];
    if (t <= stops[0][0]) return `rgb(${stops[0][1]})`;
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], f = (t - t0) / (t1 - t0);
        return `rgb(${c0.map((c, k) => Math.round(c + (c1[k] - c) * f)).join(",")})`;
      }
    }
    return `rgb(${stops[stops.length - 1][1]})`;
  }
  function smoothPath(P) {
    let d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  }

  // weather alerts from the hours ahead (or the selected day)
  function alertFor(hours) {
    if (!hours.length) return null;
    const has = (codes) => hours.some((h) => codes.includes(h.code));
    const maxP = Math.max(...hours.map((h) => h.precipProb ?? 0));
    const minT = Math.min(...hours.map((h) => h.temperature));
    const maxW = Math.max(...hours.map((h) => h.wind ?? 0));
    if (has([95, 96, 99])) return "Thunderstorms expected. Better stay inside.";
    if (has([65, 67, 82]) || maxP >= 80) return "Heavy rain expected. Beware of wet streets when going out.";
    if (has([71, 73, 75, 77, 85, 86])) return "Snow expected. Roads and pavements may be slippery.";
    if (has([56, 57, 66, 67])) return "Freezing rain expected. Ice on roads and pavements.";
    if (minT <= 0) return `Freezing temperatures (down to ${round(minT)}°). Roads may be icy.`;
    if (maxW >= 50) return `Strong winds up to ${round(maxW)} km/h.`;
    return null;
  }

  // ---------------------------------------------------------------- render
  let last = null;
  function render(ctx) {
    last = ctx;
    if (!active || !ctx.w) return;
    const { w, selectedDate } = ctx;
    cfg = ctx.cfg || cfg;
    let idx = selectedDate ? w.daily.findIndex((d) => d.date === selectedDate) : -1;
    const isDay = idx > 0;
    if (!isDay) idx = 0;
    const day = w.daily[idx];
    const c = w.current;
    const desc = WeatherIcons.describe(isDay ? day.code : c.code, isDay ? true : c.isDay);
    const place = cfg.location?.name || "Home";

    // hours shown in the mini chart / used for alerts
    let hours;
    if (isDay) hours = w.hourly.filter((h) => h.time.startsWith(day.date));
    else {
      const nowHour = (c.time || "").slice(0, 13);
      let s = w.hourly.findIndex((h) => h.time.slice(0, 13) >= nowHour); if (s < 0) s = 0;
      hours = w.hourly.slice(s, s + 25);
    }

    // headline: condition, last word tinted
    const words = desc.text.replace(/,/g, "").split(" ");
    $("aHeadline").innerHTML = words.length > 1
      ? `${esc(words.slice(0, -1).join(" "))}<br><em>${esc(words[words.length - 1])}</em>`
      : `<em>${esc(words[0])}</em>`;

    $("aWhenIcon").innerHTML = desc.svg;
    const dateLong = new Date((isDay ? day.date : (c.time || "").slice(0, 10)) + "T12:00")
      .toLocaleDateString(cfg.locale, { weekday: "long", day: "numeric", month: "long" });
    $("aWhen").textContent = isDay ? `${place}, ${dateLong}` : `${place}, ${dateLong}, ${hhmm(c.time) || ""}`;

    $("aBig").textContent = `${round(isDay ? day.max : c.temperature)}°`;
    if (isDay) {
      $("aDesc").textContent = `High ${round(day.max)}°, low ${round(day.min)}°. ${day.precipProb != null ? `Rain chance ${round(day.precipProb)}%` : ""}${day.windMax != null ? `, wind up to ${round(day.windMax)} km/h` : ""}. Sunrise ${hhmm(day.sunrise)}, sunset ${hhmm(day.sunset)}.`;
    } else {
      const next6 = hours.slice(1, 7);
      const p6 = Math.max(0, ...next6.map((h) => h.precipProb ?? 0));
      const rainTxt = p6 >= 60 ? "Rain is likely in the next few hours." : p6 >= 25 ? "A chance of showers later on." : "Dry for the next few hours.";
      $("aDesc").textContent = `Feels like ${round(c.apparent)}°, humidity ${round(c.humidity)}%, wind ${round(c.wind)} km/h. ${rainTxt}`;
    }

    // sidebar
    $("aPlace").textContent = place;
    $("aDay").textContent = idx === 0 ? dayName(day.date) : idx === 1 ? "Tomorrow" : dayName(day.date);
    $("aTemp").textContent = `${round(isDay ? day.max : c.temperature)}°`;
    $("aRange").textContent = `${round(day.max)}° / ${round(day.min)}°`;
    $("aHum").innerHTML = isDay
      ? `${round(day.precipProb)}%<small class="a-faint"> rain</small>`
      : `${round(c.humidity)}%<small class="a-faint"> hum.</small>`;
    $("aWind").textContent = `Wind ${round(isDay ? day.windMax : c.wind)} km/h`;
    document.querySelector(".a-stats .a-h").textContent = isDay ? dayName(day.date) : "Next 24 hours";
    renderMini(hours, !isDay);
    const alert = alertFor(isDay ? hours : hours.slice(0, 13));
    $("aAlert").hidden = !alert;
    $("aAlertText").textContent = alert || "";
    const dl = daylight(day);
    $("aSun").textContent = `Sunrise ${hhmm(day.sunrise)} · Sunset ${hhmm(day.sunset)}${dl ? ` · ${dl} of daylight` : ""}`;

    // days row
    $("aDays").innerHTML = w.daily.map((d, i) => `
      <button class="a-dayb ${i === idx ? "active" : ""}" data-date="${d.date}" aria-pressed="${i === idx}">
        <span class="t">${round(d.max)}°</span>
        <span class="n">${i === 0 ? "Today" : dayName(d.date, "long")}</span>
      </button>`).join("");
    renderWave(w);
    drawBackground(false);
  }

  function daylight(day) {
    if (!day.sunrise || !day.sunset) return "";
    const m = (new Date(day.sunset) - new Date(day.sunrise)) / 60000;
    return m > 0 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}` : "";
  }

  // sidebar chart: one thin column per 3 hours, a curve through the temperatures
  function renderMini(hours, fromNow) {
    const el = $("aMini");
    const pts = hours.filter((_, i) => i % 3 === 0).slice(0, 9);
    if (pts.length < 2) return (el.innerHTML = "");
    const W = el.clientWidth || 200, H = el.clientHeight || 100;
    const top = 8, bottom = 16;
    const ts = pts.map((p) => p.temperature);
    let lo = Math.min(...ts), hi = Math.max(...ts); if (hi - lo < 3) { lo -= 1.5; hi += 1.5; }
    const x = (i) => 3 + (i / (pts.length - 1)) * (W - 6);
    const y = (t) => top + (1 - (t - lo) / (hi - lo)) * (H - top - bottom - 6);
    const P = pts.map((p, i) => [x(i), y(p.temperature)]);
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
      ${pts.map((_, i) => `<line x1="${x(i)}" x2="${x(i)}" y1="0" y2="${H - bottom}" stroke="rgba(255,255,255,.55)" stroke-width="1"/>`).join("")}
      <path d="${smoothPath(P)}" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="3" stroke-linecap="round"/>
      ${pts.map((p, i) => `<text class="ml ${fromNow && i === 0 ? "now" : ""}" x="${x(i)}" y="${H - 3}" text-anchor="middle">${round(p.temperature)}°</text>`).join("")}
      <circle cx="${P[0][0]}" cy="${P[0][1]}" r="3" fill="#fff"/>
    </svg>`;
  }

  // the wave at the bottom: the whole week's temperatures, coloured by warmth
  function renderWave(w) {
    const el = $("aWave");
    const W = el.clientWidth || 800, H = el.clientHeight || 80;
    const hrs = w.hourly.filter((_, i) => i % 2 === 0);
    if (hrs.length < 2) return;
    const ts = hrs.map((h) => h.temperature);
    let lo = Math.min(...ts), hi = Math.max(...ts); if (hi - lo < 4) { lo -= 2; hi += 2; }
    const P = hrs.map((h, i) => [(i / (hrs.length - 1)) * W, H * 0.2 + (1 - (h.temperature - lo) / (hi - lo)) * H * 0.7]);
    const stops = hrs.map((h, i) => `<stop offset="${(i / (hrs.length - 1)).toFixed(3)}" stop-color="${tempColor(h.temperature)}"/>`).filter((_, i) => i % 3 === 0).join("");
    el.setAttribute("viewBox", `0 0 ${W} ${H}`);
    el.innerHTML = `<defs><linearGradient id="aWaveG" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient></defs>
      <path d="${smoothPath(P)}" fill="none" stroke="url(#aWaveG)" stroke-width="3" stroke-linecap="round" opacity=".9"/>`;
  }

  // ---------------------------------------------------------------- room / lights / clock
  function room(r) {
    const el = $("aIndoor");
    el.hidden = !r.configured || r.status === "waiting" || r.status === "disabled";
    const offline = r.status === "offline";
    el.classList.toggle("offline", offline);
    el.classList.toggle("dark", !!r.dark && !offline);
    $("aInTemp").textContent = offline || r.temperature == null ? "--°" : `${r.temperature.toFixed(1)}°`;
    $("aInHum").textContent = offline || r.humidity == null ? "--%" : `${Math.round(r.humidity)}%`;
    $("aInLux").textContent = offline || r.lux == null ? "" : `${Math.round(r.lux)} lx`;
    let note = "";
    if (offline) {
      const t = r.offlineSince ? new Date(r.offlineSince).toLocaleTimeString(cfg.locale, { hour: "2-digit", minute: "2-digit" }) : "";
      note = t ? `Sensor offline since ${t}` : "Sensor offline";
    } else if (r.dark) note = "The room is too dark for your eyes.";
    $("aInNote").textContent = note;
  }

  function hue(s) {
    const n = s && s.status === "ok" ? Object.values(s.lights || {}).filter((l) => l.on).length : null;
    $("aLightsCount").textContent = n == null ? (s && s.status !== "ok" ? "· setup" : "") : n ? `· ${n} on` : "· all off";
  }

  function clock(now) {
    $("aClock").textContent = now.toLocaleTimeString(cfg.locale, { hour: "2-digit", minute: "2-digit" });
  }

  function setActive(on) {
    active = on;
    if (on) { drawBackground(true); if (last) render(last); }
  }

  // ---------------------------------------------------------------- interactions
  $("aDays").addEventListener("click", (e) => {
    const b = e.target.closest(".a-dayb");
    if (!b || !last?.w) return;
    const d = b.dataset.date;
    window.WaLsApp?.selectDay(d === last.w.daily[0]?.date || d === last.selectedDate ? null : d);
  });
  const openDrawer = () => { $("aDrawer").hidden = false; };
  const closeDrawer = () => { $("aDrawer").hidden = true; };
  $("aLightsBtn").addEventListener("click", openDrawer);
  $("aEdge").addEventListener("click", openDrawer);
  $("aDrawer").addEventListener("click", (e) => { if (e.target.closest("[data-close-drawer]")) closeDrawer(); });

  window.Atmos = { render, room, hue, clock, setActive, closeDrawer };
})();
