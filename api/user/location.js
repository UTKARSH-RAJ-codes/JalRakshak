import { db } from '../../lib/db.js';
import { handleOptions, methodNotAllowed, readBody, send, validCoordinates, validSessionId } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  const body = readBody(req);
  const session_id = validSessionId(body.session_id);
  if (!session_id || !validCoordinates(body.lat, body.lon)) {
    return send(res, 400, { detail: 'A valid session_id, latitude and longitude are required.' });
  }

  const latitude = Number(body.lat);
  const longitude = Number(body.lon);
  const accuracy = body.accuracy_m == null || body.accuracy_m === ''
    ? null
    : Number(body.accuracy_m);

  if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) {
    return send(res, 400, { detail: 'GPS accuracy must be a non-negative number.' });
  }

  try {
    const { data, error } = await db()
      .from('user_locations')
      .insert({
        session_id,
        latitude,
        longitude,
        accuracy_m: accuracy
      })
      .select('id, recorded_at')
      .single();

    if (error) {
      console.error('location insert failed', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint
      });
      return send(res, 500, {
        detail: 'Supabase rejected the location save.',
        code: error.code || 'DATABASE_ERROR',
        database_message: String(error.message || 'Unknown database error').slice(0, 240),
        hint: error.code === '42P01' || error.code === 'PGRST205'
          ? 'The public.user_locations table is missing. Run database.sql in the Supabase SQL Editor.'
          : error.code === '42501'
            ? 'Database permission was denied. Confirm the Vercel service-role key is configured correctly.'
            : 'Check the Supabase user_locations table and the Vercel database environment variables.'
      });
    }

    return send(res, 201, {
      ok: true,
      saved: true,
      id: data.id,
      recorded_at: data.recorded_at
    });
  } catch (error) {
    console.error('location API failed', error.message);
    return send(res, 500, {
      detail: 'Location service could not reach the database.',
      database_message: String(error.message || 'Unknown server error').slice(0, 200)
    });
  }
}
