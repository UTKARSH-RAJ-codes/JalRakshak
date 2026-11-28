import { fetchWeather } from '../../lib/weather.js';
import { handleOptions, send } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ detail: 'Use GET.' });
  try {
    const weather = await fetchWeather(req.query.lat, req.query.lon);
    return send(res, 200, {
      current: weather.current || {},
      hourly: weather.hourly || {},
      daily: weather.daily || {},
      air_quality: weather.air_quality?.current || null,
      timezone: weather.timezone || null,
      source: weather.source || 'Open-Meteo',
      fetched_at: weather.fetched_at || new Date().toISOString()
    });
  } catch (error) {
    return send(res, error.status || 502, { detail: error.status === 400 ? error.message : 'Weather service is temporarily unavailable.' });
  }
}
