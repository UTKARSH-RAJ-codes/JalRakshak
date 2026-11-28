import { db } from '../../lib/db.js';
import { handleOptions, methodNotAllowed, send, validSessionId } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  const session_id = validSessionId(req.query.session_id);
  if (!session_id) return send(res, 400, { detail: 'A valid session_id is required.' });
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
  try {
    const { data, error } = await db().from('hazard_event_history')
      .select('id,event_key,source,hazard_type,severity,title,event_time,distance_km,latitude,longitude,source_url,details,first_seen_at,last_seen_at')
      .eq('session_id', session_id)
      .order('last_seen_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return send(res, 200, { events: data || [], count: (data || []).length, checked_at: new Date().toISOString() });
  } catch (error) {
    console.error('hazard history read failed', error.message);
    return send(res, 503, { detail: 'Alert history is unavailable. Apply the Supabase hazard history migration and try again.' });
  }
}
