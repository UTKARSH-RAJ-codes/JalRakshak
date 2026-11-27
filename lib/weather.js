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
  return {
    level, score, reasons,
    components: { precipitation_mm: rain, wind_kmh: wind, gust_kmh: gust, weather_code: code, uv_index: uv },
    source: 'Open-Meteo current conditions; transparent screening heuristic, not an official warning or forecast',
    checked_at: new Date().toISOString()
  };
}
