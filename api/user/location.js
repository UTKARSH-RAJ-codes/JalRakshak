import { db } from '../../lib/db.js';
import { cleanText, methodNotAllowed, readBody, send, validCoordinates, validSessionId } from '../../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const body = readBody(req);
  const session_id = validSessionId(body.session_id);
  if (!session_id || !validCoordinates(body.lat, body.lon)) {
    return send(res, 400, { detail: 'session_id, valid lat and lon are required.' });
  }
  try {
    const { data, error } = await db().from('user_locations').insert({
      session_id,
      latitude: Number(body.lat),
      longitude: Number(body.lon),
      accuracy_m: Number.isFinite(Number(body.accuracy_m)) ? Number(body.accuracy_m) : null
    }).select('id, recorded_at').single();
    if (error) throw error;
    return send(res, 201, { ok: true, saved: true, id: data.id, recorded_at: data.recorded_at });
  } catch (error) {
    console.error('location insert failed', error.message);
    return send(res, 500, { detail: 'Could not save location. Check database setup.' });
  }
}
