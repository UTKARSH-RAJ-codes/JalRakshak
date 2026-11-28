import { db } from '../../lib/db.js';
import { handleOptions, methodNotAllowed, send, validSessionId } from '../../lib/http.js';

const FEED_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';

function distanceKm(lat1, lon1, lat2, lon2) {
  const radians = value => value * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) *
    Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function qualifies(magnitude, distance) {
  // These are conservative notification filters, not impact or safety predictions.
  return (magnitude >= 4.5 && distance <= 100) ||
    (magnitude >= 5.5 && distance <= 250);
}

async function emailContacts(contacts, event, distance) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (process.env.EARTHQUAKE_EMAILS_ENABLED !== 'true') {
    return { status: 'disabled_by_configuration', accepted: 0 };
  }
  if (!apiKey || !from) {
    return { status: 'not_configured', accepted: 0 };
  }

  const recipients = contacts.filter(contact =>
    contact.email && contact.email_alerts_enabled === true
  );
  if (!recipients.length) return { status: 'no_consented_recipients', accepted: 0 };

  let accepted = 0;
  const failures = [];
  for (const contact of recipients) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from,
          to: [contact.email],
          subject: 'JalRakshak: nearby earthquake report',
          text: [
            'JalRakshak has detected a qualifying nearby earthquake report from the USGS feed.',
            '',
            'Magnitude: ' + event.properties.mag,
            'Reported location: ' + (event.properties.place || 'Location unavailable'),
            'Approximate distance from the saved app location: ' + Math.round(distance) + ' km',
            'Event time: ' + new Date(event.properties.time).toISOString(),
            'USGS details: ' + (event.properties.url || 'https://earthquake.usgs.gov/'),
            '',
            'This is an automated notice about a reported event, not a prediction, official impact assessment, or guaranteed early warning. If shaking occurs, Drop, Cover and Hold On. Follow local authorities. In India, call 112 for immediate emergency assistance.',
            '',
            'You are receiving this because the app user added your email and confirmed your consent to earthquake email alerts.'
          ].join('\\n')
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        failures.push({ status: response.status, message: String(result.message || 'Email provider rejected request').slice(0, 200) });
      } else {
        accepted += 1;
      }
    } catch (error) {
      failures.push({ message: String(error.message || 'Network error').slice(0, 200) });
    }
  }
  return {
    status: failures.length ? (accepted ? 'partially_accepted' : 'failed') : 'accepted_by_provider',
    accepted,
    failed: failures.length
  };
}

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  const session_id = validSessionId(req.query.session_id);
  if (!session_id) return send(res, 400, { detail: 'A valid session_id is required.' });

  try {
    const client = db();
    const [{ data: locationRows, error: locationError }, { data: contacts, error: contactsError }] = await Promise.all([
      client.from('user_locations')
        .select('latitude, longitude, accuracy_m, recorded_at')
        .eq('session_id', session_id)
        .order('recorded_at', { ascending: false })
        .limit(1),
      client.from('emergency_contacts')
        .select('email, email_alerts_enabled')
        .eq('session_id', session_id)
        .eq('is_active', true)
    ]);
    if (locationError) throw locationError;
    if (contactsError) throw contactsError;
    const location = locationRows?.[0];
    if (!location) {
      return send(res, 200, { ok: true, location_required: true, alerts: [], checked_at: new Date().toISOString() });
    }

    const feedResponse = await fetch(FEED_URL, { headers: { Accept: 'application/geo+json' } });
    if (!feedResponse.ok) throw new Error('USGS feed returned HTTP ' + feedResponse.status);
    const feed = await feedResponse.json();
    const now = Date.now();
    const recent = (feed.features || []).filter(event =>
      event?.id && event.geometry?.coordinates?.length >= 2 &&
      Number.isFinite(Number(event.properties?.mag)) &&
      Number.isFinite(Number(event.properties?.time)) &&
      now - Number(event.properties.time) <= 24 * 60 * 60 * 1000
    );

    const alerts = [];
    for (const event of recent) {
      const [longitude, latitude] = event.geometry.coordinates;
      const magnitude = Number(event.properties.mag);
      const distance = distanceKm(
        Number(location.latitude), Number(location.longitude),
        Number(latitude), Number(longitude)
      );
      if (!qualifies(magnitude, distance)) continue;

      const { data: inserted, error: insertError } = await client
        .from('earthquake_alerts')
        .insert({
          session_id,
          event_id: String(event.id),
          magnitude,
          distance_km: Math.round(distance * 10) / 10,
          event_place: String(event.properties.place || 'Location unavailable').slice(0, 250),
          event_time: new Date(Number(event.properties.time)).toISOString(),
          email_status: 'checking'
        })
        .select('id')
        .single();

      if (insertError?.code === '23505') continue;
      if (insertError) throw insertError;

      const email = await emailContacts(contacts || [], event, distance);
      await client.from('earthquake_alerts').update({
        email_status: email.status,
        email_result: { accepted: email.accepted, failed: email.failed || 0 }
      }).eq('id', inserted.id);

      alerts.push({
        event_id: String(event.id),
        magnitude,
        distance_km: Math.round(distance * 10) / 10,
        place: String(event.properties.place || 'Location unavailable'),
        event_time: new Date(Number(event.properties.time)).toISOString(),
        event_url: event.properties.url || null,
        email_status: email.status,
        email_accepted_count: email.accepted
      });
    }

    return send(res, 200, {
      ok: true,
      location_required: false,
      checked_at: new Date().toISOString(),
      feed_generated_at: feed.metadata?.generated ? new Date(feed.metadata.generated).toISOString() : null,
      qualifying_alerts: alerts
    });
  } catch (error) {
    console.error('earthquake alert check failed', error.message);
    return send(res, 502, { detail: 'Earthquake report check failed. Please retry later.' });
  }
}
