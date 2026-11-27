import { validCoordinates } from './http.js';

export async function fetchWeather(lat, lon) {
  if (!validCoordinates(lat, lon)) {
    const error = new Error('Valid latitude and longitude are required.');
    error.status = 400;
    throw error;
  }
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(Number(lat)),
    longitude: String(Number(lon)),
    current: 'temperature_2m,relative_humidity_2m,rain,precipitation,wind_speed_10m,weather_code,is_day',
    hourly: 'precipitation_probability,precipitation,wind_speed_10m,weather_code',
    forecast_days: '1',
    timezone: 'auto'
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error(`Weather provider returned ${response.status}.`);
  return response.json();
}

export function assessRisk(weather) {
  const c = weather?.current || {};
  const rain = Number(c.rain ?? c.precipitation ?? 0);
  const wind = Number(c.wind_speed_10m ?? 0);
  const code = Number(c.weather_code ?? 0);
  const reasons = [];
  let score = 0;
  if (rain >= 15) { score += 2; reasons.push(`Heavy current rain (${rain} mm)`); }
  else if (rain >= 5) { score += 1; reasons.push(`Rain is being recorded (${rain} mm)`); }
  if (wind >= 60) { score += 2; reasons.push(`Strong wind (${wind} km/h)`); }
  else if (wind >= 35) { score += 1; reasons.push(`Elevated wind (${wind} km/h)`); }
  if ([95, 96, 99].includes(code)) { score += 2; reasons.push('Thunderstorm signal in the weather feed'); }
  if ([65, 67, 82].includes(code)) { score += 1; reasons.push('Heavy precipitation signal in the weather feed'); }
  const level = score >= 4 ? 'CRITICAL' : score >= 2 ? 'HIGH' : score === 1 ? 'WATCH' : 'LOW';
  if (!reasons.length) reasons.push('No elevated signal in the current weather snapshot');
  return {
    level,
    reasons,
    source: 'Open-Meteo current weather snapshot; simple screening heuristic, not an official warning or forecast',
    checked_at: new Date().toISOString()
  };
}
