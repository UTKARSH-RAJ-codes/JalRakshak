import { db } from '../../lib/db.js';
import { handleOptions, cleanText, getStaticContacts, methodNotAllowed, readBody, send, validSessionId } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method === 'GET') {
    const session_id = validSessionId(req.query.session_id);
    if (!session_id) return send(res, 400, { detail: 'session_id is required.' });
    try {
      const { data, error } = await db().from('emergency_contacts')
        .select('id, contact_name, phone, email, email_alerts_enabled, kind, available')
        .eq('session_id', session_id).eq('is_active', true).order('created_at', { ascending: true });
      if (error) throw error;
      const personal = (data || []).map(x => ({ id: x.id, name: x.contact_name, number: x.phone, email: x.email || '', email_alerts_enabled: Boolean(x.email_alerts_enabled), kind: x.kind || 'Trusted contact', available: x.available || '' }));
      return send(res, 200, { items: [...personal, ...getStaticContacts()] });
    } catch (error) {
      console.error('contacts read failed', error.message);
      return send(res, 500, { detail: 'Could not load emergency contacts.' });
    }
  }
  if (req.method === 'POST') {
    const body = readBody(req);
    const session_id = validSessionId(body.session_id);
    const contact_name = cleanText(body.name, 100);
    const phone = cleanText(body.number, 30);
    const email = cleanText(body.email || '', 254).toLowerCase();
    const email_alerts_enabled = body.email_alerts_enabled === true;
    if (!session_id || !contact_name || !/^\+?[0-9 ()-]{7,25}$/.test(phone)) {
      return send(res, 400, { detail: 'Provide session_id, contact name and a valid phone number.' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return send(res, 400, { detail: 'Provide a valid email address.' });
    }
    if (email_alerts_enabled && !email) {
      return send(res, 400, { detail: 'An email address is required to enable earthquake email alerts.' });
    }
    try {
      const { data, error } = await db().from('emergency_contacts').insert({
        session_id, contact_name, phone, email: email || null, email_alerts_enabled,
        kind: cleanText(body.kind || 'Trusted contact', 60),
        available: cleanText(body.available || '', 60),
        is_active: true
      }).select('id, contact_name, phone, email, email_alerts_enabled, kind, available').single();
      if (error) throw error;
      return send(res, 201, { ok: true, item: { id: data.id, name: data.contact_name, number: data.phone, email: data.email || '', email_alerts_enabled: Boolean(data.email_alerts_enabled), kind: data.kind, available: data.available } });
    } catch (error) {
      console.error('contact insert failed', error.message);
      return send(res, 500, { detail: 'Could not save contact.' });
    }
  }
  return methodNotAllowed(res, ['GET', 'POST']);
}
