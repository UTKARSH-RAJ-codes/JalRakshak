import { handleOptions, send, validCoordinates, validSessionId } from '../../lib/http.js';
import { db } from '../../lib/db.js';

const USGS = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
const GDACS = 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH';

function distanceKm(aLat, aLon, bLat, bLon) {
  const rad = value => value * Math.PI / 180;
  const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
async function getJson(url, label) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/geo+json, application/json' } });
  if (!response.ok) throw new Error(label + ' returned HTTP ' + response.status);
  return response.json();
}
function pointOf(feature) {
  const geometry = feature?.geometry;
  const coords = geometry?.coordinates;
  if (geometry?.type === 'Point' && Array.isArray(coords) && coords.length >= 2) return { lon: Number(coords[0]), lat: Number(coords[1]) };
  // GDACS commonly publishes event polygons. Use a simple ring centroid for proximity screening.
  const ring = geometry?.type === 'Polygon' ? coords?.[0] : geometry?.type === 'MultiPolygon' ? coords?.[0]?.[0] : null;
  if (Array.isArray(ring) && ring.length) {
    const valid = ring.filter(pair => Array.isArray(pair) && Number.isFinite(Number(pair[0])) && Number.isFinite(Number(pair[1])));
    if (valid.length) return { lon: valid.reduce((sum, pair) => sum + Number(pair[0]), 0) / valid.length, lat: valid.reduce((sum, pair) => sum + Number(pair[1]), 0) / valid.length };
  }
  const p = feature?.properties || {};
  const lat = Number(p.latitude ?? p.lat), lon = Number(p.longitude ?? p.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}
function riskLevel(score) { return score >= 7 ? 'SEVERE' : score >= 5 ? 'HIGH' : score >= 2 ? 'MODERATE' : 'LOW'; }

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ detail: 'Use GET.' });
  const lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (!validCoordinates(lat, lon)) return send(res, 400, { detail: 'Valid latitude and longitude are required.' });
  const radius = Math.min(500, Math.max(5, Number(req.query.radius_km) || 100));
  if (req.query.mode === 'safe-zones') {
    try {
      const now = new Date();
      const freshSince = new Date(now.getTime() - 7 * 86400000).toISOString();
      const { data, error } = await db().from('safe_zones')
        .select('id,name,category,address,latitude,longitude,capacity,source_name,source_url,verified_at,valid_until')
        .eq('verified', true).eq('status', 'open')
        .gt('verified_at', freshSince).gt('valid_until', now.toISOString())
        .limit(200);
      if (error) throw error;
      const safe_zones = (data || []).map(zone => ({ ...zone, distance_km: Math.round(distanceKm(lat, lon, Number(zone.latitude), Number(zone.longitude)) * 10) / 10 }))
        .filter(zone => Number.isFinite(zone.latitude) && Number.isFinite(zone.longitude) && zone.distance_km <= radius)
        .sort((a, b) => a.distance_km - b.distance_km);
      return send(res, 200, { checked_at: now.toISOString(), radius_km: radius, safe_zones,
        message: safe_zones.length ? safe_zones.length + ' recently verified open safe-zone listing(s) found.' : 'No safe zones passed the verification, open-status and freshness checks in this radius.',
        safety: 'Listings require an authorised source, verification within 7 days, and a future validity time. This directory does not confirm real-time road safety or replace official evacuation instructions.' });
    } catch (error) {
      console.error('safe-zone lookup failed:', error.message);
      return send(res, 503, { detail: 'Verified safe-zone directory is not configured or temporarily unavailable. Apply safe-zones-migration.sql and add authority-verified records.' });
    }
  }
  const [quakeResult, gdacsResult] = await Promise.allSettled([
    getJson(USGS, 'USGS earthquake feed'),
    (() => {
      const url = new URL(GDACS);
      const from = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      url.search = new URLSearchParams({ eventlist: 'EQ;TC;FL;WF;VO', fromdate: from, todate: new Date().toISOString().slice(0, 10), alertlevel: 'red;orange;green' }).toString();
      return getJson(url, 'GDACS');
    })()
  ]);
  const earthquakes = quakeResult.status === 'fulfilled' ? (quakeResult.value.features || []).map(f => {
    const p = f.properties || {}, point = pointOf(f);
    if (!point) return null;
    const distance_km = distanceKm(lat, lon, point.lat, point.lon);
    return { id: f.id, magnitude: Number(p.mag), place: p.place || 'Location unavailable', time: p.time, updated: p.updated, depth_km: Number(f.geometry.coordinates[2] || 0), lat: point.lat, lon: point.lon, distance_km: Math.round(distance_km), url: p.url || null, felt: p.felt ?? null };
  }).filter(x => x && x.distance_km <= radius).sort((a, b) => b.time - a.time) : [];
  let globalAlerts = [];
  if (gdacsResult.status === 'fulfilled') {
    const raw = gdacsResult.value.features || gdacsResult.value.data || [];
    globalAlerts = raw.map((f, i) => {
      const p = f.properties || f;
      const point = pointOf(f);
      const distance_km = point ? Math.round(distanceKm(lat, lon, point.lat, point.lon)) : null;
      return { id: f.id || p.eventid || p.id || 'gdacs-' + i, type: p.eventtype || p.event_type || p.type || 'Hazard', name: p.name || p.eventname || p.title || 'Global disaster event', alert_level: String(p.alertlevel || p.alert_level || p.alert || 'unknown').toLowerCase(), from: p.fromdate || p.from || p.eventdate || null, to: p.todate || p.to || null, distance_km, url: p.url || p.link || null, lat: point?.lat ?? null, lon: point?.lon ?? null };
    }).filter(x => x.distance_km == null || x.distance_km <= Math.max(radius, 1000));
  }
  const nearest = earthquakes.reduce((best, q) => !best || q.distance_km < best.distance_km ? q : best, null);
  let score = 0;
  const drivers = [];
  if (nearest && nearest.distance_km <= radius && nearest.magnitude >= 4.5) {
    const quakePoints = nearest.magnitude >= 6.5 ? 4 : nearest.magnitude >= 5.5 ? 3 : 2;
    score += quakePoints;
    drivers.push({ hazard: 'Earthquake', score: quakePoints, detail: 'M' + nearest.magnitude.toFixed(1) + ' reported ' + nearest.distance_km + ' km away', source: 'USGS' });
  }
  const severeAlerts = globalAlerts.filter(a => ['red', 'orange'].includes(a.alert_level));
  if (severeAlerts.length) {
    const points = Math.min(4, severeAlerts.reduce((n, a) => n + (a.alert_level === 'red' ? 3 : 1), 0));
    score += points;
    drivers.push({ hazard: 'Global alerts', score: points, detail: severeAlerts.length + ' orange/red GDACS event(s) in the regional search', source: 'GDACS' });
  }
  const session_id = validSessionId(req.query.session_id);
  let history_saved = 0;
  let history_warning = null;
  if (session_id) {
    const rows = [
      ...earthquakes.map(q => ({
        session_id, event_key: 'USGS:' + q.id, source: 'USGS', hazard_type: 'earthquake', last_seen_at: new Date().toISOString(),
        severity: q.magnitude >= 6 ? 'high' : q.magnitude >= 4.5 ? 'moderate' : 'low',
        title: 'M' + q.magnitude.toFixed(1) + ' · ' + q.place,
        event_time: q.time ? new Date(q.time).toISOString() : null,
        distance_km: q.distance_km, latitude: q.lat, longitude: q.lon, source_url: q.url,
        details: { magnitude: q.magnitude, depth_km: q.depth_km, felt: q.felt }
      })),
      ...globalAlerts.map(a => ({
        session_id, event_key: 'GDACS:' + a.id, source: 'GDACS', last_seen_at: new Date().toISOString(),
        hazard_type: String(a.type || 'hazard').toLowerCase(),
        severity: ['red','orange','green'].includes(a.alert_level) ? a.alert_level : 'unknown',
        title: a.name, event_time: a.from ? new Date(a.from).toISOString() : null,
        distance_km: a.distance_km, latitude: a.lat, longitude: a.lon, source_url: a.url,
        details: { alert_level: a.alert_level, event_type: a.type, valid_to: a.to }
      }))
    ];
    if (rows.length) {
      try {
        const { data, error } = await db().from('hazard_event_history')
          .upsert(rows, { onConflict: 'session_id,event_key', ignoreDuplicates: false })
          .select('id');
        if (error) throw error;
        history_saved = data?.length || rows.length;
      } catch (error) {
        history_warning = 'Hazard history could not be saved. Apply the Supabase migration.';
        console.warn('hazard history save failed:', error.message);
      }
    }
  }
  return send(res, 200, {
    checked_at: new Date().toISOString(), history_saved, history_warning, center: { lat, lon }, radius_km: radius,
    earthquakes, global_alerts: globalAlerts, drivers,
    risk: { score, level: riskLevel(score), explanation: 'Screening score combines the nearest reported M4.5+ earthquake within the selected radius and orange/red GDACS events. It is not a forecast, official warning, or probability of impact.' },
    sources: { earthquakes: quakeResult.status === 'fulfilled' ? 'USGS' : 'unavailable', global_alerts: gdacsResult.status === 'fulfilled' ? 'GDACS' : 'unavailable' },
    warnings: [quakeResult, gdacsResult].some(x => x.status === 'rejected') ? ['One or more external hazard feeds could not be reached. Results may be incomplete.'] : []
  });
}
