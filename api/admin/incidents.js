import { db } from '../../lib/db.js';
import { handleOptions, methodNotAllowed, send, requireAdmin } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  if (!requireAdmin(req, res)) return;
  try {
    const { data, error } = await db().from('sos_incidents')
      .select('id, session_id, latitude, longitude, accuracy_m, message, status, priority, priority_source, notification_status, created_at')
      .order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return send(res, 200, { incidents: (data || []).map(row => ({ ...row, incident_code: `JR-${row.id.slice(0, 8).toUpperCase()}` })) });
  } catch (error) {
    console.error('admin incident list failed', error.message);
    return send(res, 500, { detail: 'Could not load incidents.' });
  }
}
