// Weather data from Open-Meteo (https://open-meteo.com) — free, no API key.
// Open-Meteo JSON API
// so no extra client library is needed.

const URL = "https://api.open-meteo.com/v1/forecast";

export async function fetchWeather({ latitude, longitude }) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: [
      "temperature_2m",
      "apparent_temperature",
      "relative_humidity_2m",
      "is_day",
      "weather_code",
      "wind_speed_10m",
      "precipitation",
    ].join(","),
    hourly: [
      "temperature_2m",
      "weather_code",
      "precipitation_probability",
      "is_day",
      "apparent_temperature",
      "relative_humidity_2m",
      "wind_speed_10m",
    ].join(","),
    daily: [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "sunrise",
      "sunset",
      "precipitation_probability_max",
      "wind_speed_10m_max",
    ].join(","),
    timezone: "auto",
    forecast_days: "7",
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  let res;
  try {
    res = await fetch(`${URL}?${params}`, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const j = await res.json();

  const h = j.hourly;
  const hourly = h.time.map((t, i) => ({
    time: t, // local time of the location, ISO without offset
    temperature: h.temperature_2m[i],
    code: h.weather_code[i],
    precipProb: h.precipitation_probability?.[i] ?? null,
    isDay: h.is_day?.[i] === 1,
    apparent: h.apparent_temperature?.[i] ?? null,
    humidity: h.relative_humidity_2m?.[i] ?? null,
    wind: h.wind_speed_10m?.[i] ?? null,
  }));

  const d = j.daily;
  const daily = d.time.map((t, i) => ({
    date: t,
    code: d.weather_code[i],
    max: d.temperature_2m_max[i],
    min: d.temperature_2m_min[i],
    sunrise: d.sunrise[i],
    sunset: d.sunset[i],
    precipProb: d.precipitation_probability_max?.[i] ?? null,
    windMax: d.wind_speed_10m_max?.[i] ?? null,
  }));

  const c = j.current;
  return {
    fetchedAt: new Date().toISOString(),
    latitude: j.latitude,
    longitude: j.longitude,
    elevation: j.elevation,
    timezone: j.timezone,
    utcOffsetSeconds: j.utc_offset_seconds,
    current: {
      time: c.time,
      temperature: c.temperature_2m,
      apparent: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      isDay: c.is_day === 1,
      code: c.weather_code,
      wind: c.wind_speed_10m,
      precipitation: c.precipitation,
    },
    hourly,
    daily,
  };
}
