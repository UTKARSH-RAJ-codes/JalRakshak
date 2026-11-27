import { validCoordinates } from './http.js';

async function fetchJson(url, label) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(9000), headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 350));
    }
  }
  throw lastError;
}

export async function fetchWeather(lat, lon) {
  if (!validCoordinates(lat, lon)) {
    const error = new Error('Valid latitude and longitude are required.');
    error.status = 400;
    throw error;
  }
  const coords = { latitude: String(Number(lat)), longitude: String(Number(lon)) };
  const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
  forecastUrl.search = new URLSearchParams({
    ...coords,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,rain,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,is_day,uv_index',
    hourly: 'temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,rain,wind_speed_10m,wind_gusts_10m,weather_code,uv_index',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max,sunrise,sunset',
    forecast_days: '7',
    past_hours: '3',
    timezone: 'auto'
  }).toString();
  const airUrl = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  airUrl.search = new URLSearchParams({
    ...coords,
    current: 'us_aqi,european_aqi,pm2_5,pm10',
    hourly: 'us_aqi,pm2_5,pm10',
    forecast_days: '2',
    timezone: 'auto'
  }).toString();

  const [forecast, airQuality] = await Promise.all([
    fetchJson(forecastUrl, 'Open-Meteo forecast'),
    fetchJson(airUrl, 'Open-Meteo air quality').catch(error => {
      console.warn('Air quality unavailable:', error.message);
      return null;
    })
  ]);
  return { ...forecast, air_quality: airQuality, source: 'Open-Meteo', fetched_at: new Date().toISOString() };
}

export function assessRisk(weather) {
  const c = weather?.current || {};
  const rain = Number(c.rain ?? c.precipitation ?? 0);
  const wind = Number(c.wind_speed_10m ?? 0);
  const gust = Number(c.wind_gusts_10m ?? wind);
  const code = Number(c.weather_code ?? 0);
  const uv = Number(c.uv_index ?? 0);
  const reasons = [];
  let score = 0;
  if (rain >= 30) { score += 3; reasons.push(`Very heavy current precipitation (${rain} mm)`); }
  else if (rain >= 15) { score += 2; reasons.push(`Heavy current precipitation (${rain} mm)`); }
  else if (rain >= 5) { score += 1; reasons.push(`Rain is being recorded (${rain} mm)`); }
  if (gust >= 90 || wind >= 75) { score += 3; reasons.push(`Very strong wind/gusts (${Math.round(Math.max(gust, wind))} km/h)`); }
  else if (wind >= 60 || gust >= 70) { score += 2; reasons.push(`Strong wind/gust signal (${Math.round(Math.max(gust, wind))} km/h)`); }
  else if (wind >= 35) { score += 1; reasons.push(`Elevated wind (${Math.round(wind)} km/h)`); }
  if ([95, 96, 99].includes(code)) { score += 2; reasons.push('Thunderstorm signal in the weather feed'); }
  if ([65, 67, 82].includes(code)) { score += 1; reasons.push('Heavy precipitation signal in the weather feed'); }
  if (uv >= 8) { score += 1; reasons.push(`Very high UV index (${uv})`); }
  const level = score >= 6 ? 'CRITICAL' : score >= 4 ? 'HIGH' : score >= 2 ? 'WATCH' : 'LOW';
  if (!reasons.length) reasons.push('No elevated signal in the current weather snapshot');
  const maxDailyRain = Math.max(0, ...(weather?.daily?.precipitation_sum || []).slice(0, 2).map(Number).filter(Number.isFinite));
  const maxTemp = Math.max(Number(c.temperature_2m ?? 0), ...(weather?.daily?.temperature_2m_max || []).slice(0, 2).map(Number).filter(Number.isFinite));
  const humidity = Number(c.relative_humidity_2m ?? 50);
  const hazard = (value) => ({ score: value, level: value >= 4 ? 'HIGH' : value >= 2 ? 'WATCH' : 'LOW' });
  const floodScore = (rain >= 15 ? 2 : rain >= 5 ? 1 : 0) + (maxDailyRain >= 50 ? 2 : maxDailyRain >= 25 ? 1 : 0) + ([65,67,82,95,96,99].includes(code) ? 1 : 0);
  const stormScore = (gust >= 70 ? 2 : gust >= 45 ? 1 : 0) + ([95,96,99,82].includes(code) ? 2 : 0);
  const heatScore = (maxTemp >= 45 ? 3 : maxTemp >= 40 ? 2 : maxTemp >= 35 ? 1 : 0) + (uv >= 8 ? 1 : 0);
  const landslideScore = (maxDailyRain >= 100 ? 3 : maxDailyRain >= 50 ? 2 : maxDailyRain >= 25 ? 1 : 0) + (rain >= 15 ? 1 : 0);
  const wildfireScore = (maxTemp >= 38 ? 2 : maxTemp >= 33 ? 1 : 0) + (humidity <= 25 ? 2 : humidity <= 35 ? 1 : 0) + (rain === 0 ? 1 : 0);
  return {
    level, score, reasons,
    hazard_signals: {
      flood: hazard(floodScore), storm: hazard(stormScore), heatwave: hazard(heatScore),
      landslide: hazard(landslideScore), wildfire_weather: hazard(wildfireScore),
      earthquake: { score: null, level: 'DATA_REQUIRED', note: 'Requires seismic event data; weather cannot assess earthquake hazard.' }
    },
    hazard_signal_note: 'Weather-based screening indicators only. They do not detect an active wildfire, predict a landslide, or replace official warnings. Local terrain, river levels, soil conditions and official advisories are not included.',
    components: { precipitation_mm: rain, next_two_day_max_rain_mm: maxDailyRain, temperature_c: Number(c.temperature_2m ?? 0), next_two_day_max_temperature_c: maxTemp, humidity_percent: humidity, wind_kmh: wind, gust_kmh: gust, weather_code: code, uv_index: uv },
    source: 'Open-Meteo current conditions and forecast; transparent screening heuristic, not an official warning or forecast',
    checked_at: new Date().toISOString()
  };
}
