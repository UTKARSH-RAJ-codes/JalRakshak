export function send(res, status, payload) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(payload);
}

export function methodNotAllowed(req, res, allowed) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(204).end();
  }

  res.setHeader('Allow', [...allowed, 'OPTIONS'].join(', '));
  return send(res, 405, { detail: `Method not allowed. Use ${allowed.join(' or ')}.` });
}

export function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}

export function validCoordinates(lat, lon) {
  return Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) &&
    Number(lat) >= -90 && Number(lat) <= 90 &&
    Number(lon) >= -180 && Number(lon) <= 180;
}

export function cleanText(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

export function validSessionId(value) {
  const s = cleanText(value, 80);
  return /^[a-zA-Z0-9_-]{8,80}$/.test(s) ? s : null;
}

export function requireAdmin(req, res) {
  const expected = process.env.ADMIN_API_TOKEN;
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\\s+/i, '');
  if (!expected || supplied !== expected) {
    send(res, 401, { detail: 'Unauthorized. Admin token missing or invalid.' });
    return false;
  }
  return true;
}

export function getStaticContacts() {
  try {
    const parsed = JSON.parse(process.env.EMERGENCY_CONTACTS_JSON || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(x => x && x.name && x.number).map(x => ({
      name: cleanText(x.name, 100),
      number: cleanText(x.number, 30),
      kind: cleanText(x.kind || 'Emergency contact', 60),
      available: cleanText(x.available || '', 60)
    }));
  } catch {
    return [];
  }
}
