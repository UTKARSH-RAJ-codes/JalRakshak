import { fetchWeather, assessRisk } from '../../lib/weather.js';
import { handleOptions, send, validSessionId } from '../../lib/http.js';
import { db } from '../../lib/db.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ detail: 'Use GET.' });
  try {
    const weather = await fetchWeather(req.query.lat, req.query.lon);
    const assessment = assessRisk(weather);
    const session_id = validSessionId(req.query.session_id);
    if (session_id) {
      const { error } = await db().from('risk_reports').insert({ session_id, latitude: Number(req.query.lat), longitude: Number(req.query.lon), weather_data: weather.current || {}, risk_level: assessment.level, risk_details: assessment });
      if (error) console.error('risk report save failed', error.message);
    }
    return send(res, 200, assessment);
  } catch (error) {
    return send(res, error.status || 502, { detail: error.status === 400 ? error.message : 'Risk service is temporarily unavailable.' });
  }
}
