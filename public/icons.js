// Weather icons (inline SVG, no network / font dependency) + WMO code mapping.
(function () {
  const defs = `
  <defs>
    <radialGradient id="gSun" cx="50%" cy="45%" r="55%">
      <stop offset="0" stop-color="#fff6c8"/><stop offset=".55" stop-color="#ffd35a"/><stop offset="1" stop-color="#ff9f2e"/>
    </radialGradient>
    <radialGradient id="gMoon" cx="40%" cy="35%" r="65%">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9d3ff"/>
    </radialGradient>
    <linearGradient id="gCloud" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".98"/><stop offset="1" stop-color="#dfe7f5" stop-opacity=".9"/>
    </linearGradient>
    <linearGradient id="gDark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#c6cfde"/><stop offset="1" stop-color="#8592a8"/>
    </linearGradient>
  </defs>`;

  const sun = (cx = 50, cy = 50, r = 18) => {
    let rays = "";
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const x1 = cx + Math.cos(a) * (r + 7), y1 = cy + Math.sin(a) * (r + 7);
      const x2 = cx + Math.cos(a) * (r + 15), y2 = cy + Math.sin(a) * (r + 15);
      rays += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }
    return `<g class="i-sun"><g stroke="#ffd35a" stroke-width="5" stroke-linecap="round">${rays}</g>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#gSun)"/></g>`;
  };
  const moon = (cx = 50, cy = 46, r = 20) =>
    `<g class="i-moon"><path fill="url(#gMoon)" d="M${cx + r * 0.35} ${cy - r}
      a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55} a${r * 0.82} ${r * 0.82} 0 0 1 -${r * 0.65} -${r * 1.55}z"/></g>`;
  const cloud = (dx = 0, dy = 0, s = 1, fill = "url(#gCloud)") =>
    `<path class="i-cloud" transform="translate(${dx} ${dy}) scale(${s})" fill="${fill}"
      d="M28 78h46a16 16 0 0 0 1-32 22 22 0 0 0-42-6 15 15 0 0 0-5 38z"/>`;
  const drops = (n = 3, color = "#7cc4ff") => {
    let s = "";
    for (let i = 0; i < n; i++) {
      const x = 36 + i * 13;
      s += `<line class="i-drop" style="animation-delay:${i * 0.25}s" x1="${x}" y1="84" x2="${x - 4}" y2="94"/>`;
    }
    return `<g stroke="${color}" stroke-width="4" stroke-linecap="round">${s}</g>`;
  };
  const flakes = (n = 3) => {
    let s = "";
    for (let i = 0; i < n; i++) s += `<circle class="i-drop" style="animation-delay:${i * 0.3}s" cx="${36 + i * 13}" cy="89" r="3.2"/>`;
    return `<g fill="#ffffff">${s}</g>`;
  };
  const bolt = `<path class="i-bolt" fill="#ffd35a" d="M52 70 40 90h10l-4 14 16-22H52l6-12z"/>`;
  const fog = `<g stroke="#e6ecf7" stroke-width="5" stroke-linecap="round" opacity=".9">
      <line x1="22" y1="84" x2="78" y2="84"/><line x1="30" y1="94" x2="70" y2="94"/></g>`;

  const svg = (body) => `<svg viewBox="0 0 100 104" xmlns="http://www.w3.org/2000/svg">${defs}${body}</svg>`;

  const ICONS = {
    "clear-day": svg(sun()),
    "clear-night": svg(moon()),
    "partly-day": svg(sun(36, 38, 15) + cloud(6, 4, 0.9)),
    "partly-night": svg(moon(38, 34, 15) + cloud(6, 4, 0.9)),
    cloudy: svg(cloud(-8, -10, 0.85, "url(#gDark)") + cloud(4, 0)),
    fog: svg(cloud(0, -10) + fog),
    drizzle: svg(cloud(0, -8) + drops(2)),
    rain: svg(cloud(0, -8, 1, "url(#gDark)") + drops(3)),
    snow: svg(cloud(0, -8) + flakes(3)),
    thunder: svg(cloud(0, -14, 1, "url(#gDark)") + bolt),
  };

  // WMO weather interpretation codes (Open-Meteo)
  const WMO = {
    0: ["Clear sky", "clear"],
    1: ["Mainly clear", "partly"],
    2: ["Partly cloudy", "partly"],
    3: ["Overcast", "cloudy"],
    45: ["Fog", "fog"],
    48: ["Rime fog", "fog"],
    51: ["Light drizzle", "drizzle"],
    53: ["Drizzle", "drizzle"],
    55: ["Dense drizzle", "drizzle"],
    56: ["Freezing drizzle", "drizzle"],
    57: ["Freezing drizzle", "drizzle"],
    61: ["Light rain", "rain"],
    63: ["Rain", "rain"],
    65: ["Heavy rain", "rain"],
    66: ["Freezing rain", "rain"],
    67: ["Freezing rain", "rain"],
    71: ["Light snow", "snow"],
    73: ["Snow", "snow"],
    75: ["Heavy snow", "snow"],
    77: ["Snow grains", "snow"],
    80: ["Rain showers", "rain"],
    81: ["Rain showers", "rain"],
    82: ["Violent showers", "rain"],
    85: ["Snow showers", "snow"],
    86: ["Snow showers", "snow"],
    95: ["Thunderstorm", "thunder"],
    96: ["Thunderstorm, hail", "thunder"],
    99: ["Thunderstorm, hail", "thunder"],
  };

  function describe(code, isDay = true) {
    const [text, kind] = WMO[code] || ["—", "cloudy"];
    let icon = kind;
    if (kind === "clear" || kind === "partly") icon = `${kind}-${isDay ? "day" : "night"}`;
    // background "sky" theme
    let sky = kind === "clear" || kind === "partly" ? (isDay ? "clear-day" : "clear-night") : kind;
    if (!isDay && sky !== "clear-night") sky += "-night";
    return { text, icon, svg: ICONS[icon], sky };
  }

  window.WeatherIcons = { describe, ICONS };
})();
