import { fetchWeather } from '../../lib/weather.js';
import { send } from '../../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ detail: 'Use GET.' });
  try {
    const weather = await fetchWeather(req.query.lat, req.query.lon);
    return send(res, 200, { current: weather.current || {}, hourly: weather.hourly || {}, timezone: weather.timezone || null, source: 'Open-Meteo' });
  } catch (error) {
    return send(res, error.status || 502, { detail: error.status === 400 ? error.message : 'Weather service is temporarily unavailable.' });
  }
}
