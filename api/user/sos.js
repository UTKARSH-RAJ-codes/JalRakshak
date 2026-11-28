import { db } from '../../lib/db.js';
import { handleOptions, cleanText, getStaticContacts, methodNotAllowed, readBody, send, validCoordinates, validSessionId } from '../../lib/http.js';

function suggestPriority(message) {
  const text = String(message || '').toLowerCase();
  if (/not breathing|unconscious|severe bleeding|life.?threatening|trapped|building collapse|collapsed building|fire spreading/.test(text)) return 'critical';
  if (/injur|bleeding|accident|flood|fire|earthquake|stuck|missing|medical|evacuat/.test(text)) return 'high';
  return 'medium';
}

function htmlEscape(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function sendSms(to, message) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from } = process.env;
  if (!sid || !token || !from) return { status: 'not_configured' };
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const form = new URLSearchParams({ To: to, From: from, Body: message });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST', headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form, signal: AbortSignal.timeout(9000)
  });
  const data = await response.json().catch(() => ({}));
  return response.ok ? { status: 'accepted_by_provider', provider_id: data.sid || null } : { status: 'failed', error: data.message || `Twilio ${response.status}` };
}

async function sendAdminEmail(incident, link) {
  const { RESEND_API_KEY, RESEND_FROM, SOS_ADMIN_EMAIL } = process.env;
  if (!RESEND_API_KEY || !RESEND_FROM || !SOS_ADMIN_EMAIL) return { status: 'not_configured' };
  const html = `<h2>JalRakshak SOS alert</h2><p><b>Incident:</b> ${htmlEscape(incident.incident_code)}</p><p><b>Message:</b> ${htmlEscape(incident.message)}</p><p><b>Location:</b> ${htmlEscape(incident.latitude)}, ${htmlEscape(incident.longitude)}</p><p><a href="${htmlEscape(link)}">Open location in map</a></p><p>Check the protected JalRakshak responder dashboard for details.</p>`;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: RESEND_FROM, to: [SOS_ADMIN_EMAIL], subject: `JalRakshak SOS ${incident.incident_code}`, html }),
    signal: AbortSignal.timeout(9000)
  });
  const data = await response.json().catch(() => ({}));
  return response.ok ? { status: 'accepted_by_provider', provider_id: data.id || null } : { status: 'failed', error: data.message || `Resend ${response.status}` };
}

async function sendResponderWebhook(incident, mapUrl) {
  if (!process.env.SOS_WEBHOOK_URL) return { status: 'not_configured' };
  try {
    const response = await fetch(process.env.SOS_WEBHOOK_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'jalrakshak.sos.created', incident, map_url: mapUrl }),
      signal: AbortSignal.timeout(9000)
    });
    return response.ok ? { status: 'accepted_by_endpoint', http_status: response.status } : { status: 'failed', http_status: response.status };
  } catch (error) { return { status: 'failed', error: error.message }; }
}

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const body = readBody(req);
  const session_id = validSessionId(body.session_id);
  if (!session_id || !validCoordinates(body.lat, body.lon)) {
    return send(res, 400, { detail: 'session_id, valid lat and lon are required before sending SOS.' });
  }
  try {
    const database = db();
    const { data: row, error } = await database.from('sos_incidents').insert({
      session_id,
      latitude: Number(body.lat),
      longitude: Number(body.lon),
      accuracy_m: Number.isFinite(Number(body.accuracy_m)) ? Number(body.accuracy_m) : null,
      message: cleanText(body.message || 'Emergency assistance requested from citizen app', 1000),
      status: 'open',
      priority: suggestPriority(body.message || 'Emergency assistance requested from citizen app'),
      priority_source: 'suggested'
    }).select('id, session_id, latitude, longitude, message, status, created_at').single();
    if (error) throw error;

    const incident = { ...row, incident_code: `JR-${row.id.slice(0, 8).toUpperCase()}` };
    const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(`${row.latitude},${row.longitude}`)}`;
    const { data: savedContacts, error: contactsError } = await database.from('emergency_contacts')
      .select('contact_name, phone').eq('session_id', session_id).eq('is_active', true);
    if (contactsError) console.error('SOS contact lookup failed', contactsError.message);
    const contacts = [
      ...(savedContacts || []).map(c => ({ name: c.contact_name, number: c.phone })),
      ...getStaticContacts()
    ];
    const testMode = String(process.env.SOS_TEST_MODE || 'true').toLowerCase() !== 'false';
    let smsResults, email, webhook;
    if (testMode) {
      smsResults = contacts.map(contact => ({ contact: contact.name, status: 'test_mode_not_sent' }));
      email = { status: 'test_mode_not_sent' };
      webhook = { status: 'test_mode_not_sent' };
    } else {
      smsResults = await Promise.all(contacts.map(async contact => {
        try {
          const result = await sendSms(contact.number, `JalRakshak SOS ${incident.incident_code}: ${incident.message}. Location: ${mapUrl}. If you can help, contact the person immediately. This is an automated alert; verify the situation.`);
          return { contact: contact.name, ...result };
        } catch (error) { return { contact: contact.name, status: 'failed', error: error.message }; }
      }));
      [email, webhook] = await Promise.all([
        sendAdminEmail(incident, mapUrl),
        sendResponderWebhook(incident, mapUrl)
      ]);
    }

    const notificationSummary = {
      trusted_contact_sms: smsResults,
      admin_email: email,
      responder_webhook: webhook,
      test_mode: testMode,
      note: testMode ? 'Test mode is ON: the incident was recorded but no SMS, email or webhook was sent.' : 'Provider acceptance is not proof that a person received, read, or acted on the alert.'
    };
    await database.from('sos_incidents').update({ notification_status: notificationSummary }).eq('id', row.id);
    return send(res, 201, {
      ok: true,
      incident_code: incident.incident_code,
      status: 'OPEN',
      notifications: notificationSummary,
      message: 'Incident saved. Check notification statuses; use India emergency number 112 for immediate danger.'
    });
  } catch (error) {
    console.error('SOS creation failed', error.message);
    return send(res, 500, { detail: 'SOS could not be recorded. If there is immediate danger in India, call 112 directly.' });
  }
}
