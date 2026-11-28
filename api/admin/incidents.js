import { db } from '../../lib/db.js';
import { handleOptions, methodNotAllowed, send, requireAdmin, readBody, cleanText, validCoordinates } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST', 'PATCH']);
  if (!requireAdmin(req, res)) return;

  if (req.query.resource === 'safe-zones') {
    const database = db();
    if (req.method === 'GET') {
      try {
        const { data, error } = await database.from('safe_zones')
          .select('id,name,category,address,latitude,longitude,capacity,status,verified,source_name,source_url,verified_at,valid_until,created_at,updated_at')
          .order('created_at', { ascending: false }).limit(500);
        if (error) throw error;
        return send(res, 200, { safe_zones: data || [] });
      } catch (error) {
        console.error('admin safe-zone list failed', error.message);
        return send(res, 500, { detail: 'Could not load safe zones. Confirm the safe_zones migration was applied.' });
      }
    }
    const body = readBody(req);
    const name = cleanText(body.name, 160);
    const category = cleanText(body.category || 'designated evacuation centre', 100);
    const address = cleanText(body.address, 300);
    const latitude = Number(body.latitude), longitude = Number(body.longitude);
    const capacity = body.capacity === '' || body.capacity == null ? null : Number(body.capacity);
    const status = cleanText(body.status || 'unknown', 20).toLowerCase();
    const verified = body.verified === true;
    const source_name = cleanText(body.source_name, 160);
    const source_url = cleanText(body.source_url, 500);
    const verified_at = body.verified_at ? new Date(body.verified_at).toISOString() : null;
    const valid_until = body.valid_until ? new Date(body.valid_until).toISOString() : null;
    if (!name || !validCoordinates(latitude, longitude)) return send(res, 400, { detail: 'Name and valid latitude/longitude are required.' });
    if (!['open', 'closed', 'unknown'].includes(status)) return send(res, 400, { detail: 'Status must be open, closed or unknown.' });
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 0)) return send(res, 400, { detail: 'Capacity must be a non-negative whole number.' });
    if (verified) {
      if (status !== 'open' || !source_name || !source_url || !verified_at || !valid_until) return send(res, 400, { detail: 'To verify a centre, set status to open and provide source name, source URL, verification time and validity end.' });
      let parsedUrl;
      try { parsedUrl = new URL(source_url); } catch { return send(res, 400, { detail: 'Source URL must be a valid HTTPS URL.' }); }
      if (parsedUrl.protocol !== 'https:') return send(res, 400, { detail: 'Source URL must use HTTPS.' });
      const now = Date.now();
      if (Date.now() - Date.parse(verified_at) > 7 * 86400000 || Date.parse(verified_at) > now || Date.parse(valid_until) <= now) return send(res, 400, { detail: 'Verification must be within the last 7 days and validity must extend into the future.' });
    }
    const record = { name, category, address: address || null, latitude, longitude, capacity, status, verified,
      source_name: source_name || null, source_url: source_url || null, verified_at, valid_until, updated_at: new Date().toISOString() };
    try {
      if (req.method === 'POST') {
        const { data, error } = await database.from('safe_zones').insert(record).select('*').single();
        if (error) throw error;
        return send(res, 201, { ok: true, safe_zone: data });
      }
      const id = cleanText(body.id, 80);
      if (!id) return send(res, 400, { detail: 'Safe-zone ID is required for editing.' });
      const { data, error } = await database.from('safe_zones').update(record).eq('id', id).select('*').single();
      if (error) throw error;
      return send(res, 200, { ok: true, safe_zone: data });
    } catch (error) {
      console.error('admin safe-zone save failed', error.message);
      return send(res, 500, { detail: 'Could not save this safe zone. Check the database migration and record values.' });
    }
  }

  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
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
