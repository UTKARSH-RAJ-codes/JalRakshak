import { db } from '../../lib/db.js';
import { handleOptions, cleanText, methodNotAllowed, readBody, send, requireAdmin } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  if (!requireAdmin(req, res)) return;
  const body = readBody(req);
  const incident_id = cleanText(body.incident_id, 60);
  const update_message = cleanText(body.update_message, 1000);
  const allowedPriorities = ['critical', 'high', 'medium', 'low'];
  const priority = body.priority == null ? null : cleanText(body.priority, 20).toLowerCase();
  if (priority && !allowedPriorities.includes(priority)) return send(res, 400, { detail: 'Invalid priority.' });
  if (!incident_id || !update_message) return send(res, 400, { detail: 'incident_id and update_message are required.' });
  try {
    const database = db();
    const { data: update, error } = await database.from('responder_updates').insert({
      incident_id,
      responder_name: cleanText(body.responder_name || 'Responder', 100),
      update_message
    }).select('id, incident_id, responder_name, update_message, created_at').single();
    if (error) throw error;
    const incidentChanges = {};
    if (body.status && ['open', 'acknowledged', 'responding', 'resolved', 'cancelled'].includes(body.status)) incidentChanges.status = body.status;
    if (priority) {
      incidentChanges.priority = priority;
      incidentChanges.priority_source = 'responder';
    }
    if (Object.keys(incidentChanges).length) {
      const { error: incidentError } = await database.from('sos_incidents').update(incidentChanges).eq('id', incident_id);
      if (incidentError) throw incidentError;
    }
    return send(res, 201, { ok: true, update });
  } catch (error) {
    console.error('admin update failed', error.message);
    return send(res, 500, { detail: 'Could not save responder update. Check incident ID.' });
  }
}
