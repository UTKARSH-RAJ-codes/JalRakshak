import { handleOptions, cleanText, methodNotAllowed, readBody, send, validCoordinates } from '../lib/http.js';
import { fetchWeather, assessRisk } from '../lib/weather.js';

const SAFETY_INSTRUCTIONS = `You are JalRakshak, a disaster-preparedness and immediate-safety assistant for people in India.

CORE BEHAVIOUR
- Put immediate life safety first. Use calm, plain language and numbered steps.
- Respond in the same language as the user. Support Hindi and English; if the user writes in Hinglish, respond naturally in simple Hinglish.
- Keep urgent answers short and actionable. Avoid long introductions.
- If someone is in immediate danger in India, clearly tell them to call 112. Do not imply you can call for them.
- Never claim you have contacted responders, sent an SOS, notified trusted contacts, or dispatched help.
- Never invent shelters, safe routes, evacuation orders, official warnings, local incidents, or emergency-service availability.
- Clearly distinguish general safety guidance from app-provided weather screening and official government alerts.
- Weather screening is not an official warning, flood forecast, landslide prediction, or guarantee of safety. A LOW result does not mean no danger.
- If location/weather context is absent or unavailable, say so briefly. Never infer a user's exact location from coordinates.
- Ask at most one short clarifying question when needed, but give immediate safe first steps first.

HAZARD GUIDANCE
- Earthquake: Drop, Cover, and Hold On indoors; stay away from windows; do not use lifts; after shaking stops, move carefully to an open area if safe; expect aftershocks.
- Flood/flash flood: Never walk, swim, or drive through floodwater; move to higher ground if safe; avoid bridges and flowing water; follow official evacuation instructions.
- Landslide: Move away from slopes, valleys, and drainage channels if safe; watch for cracking ground, tilting trees, unusual sounds, or sudden stream changes; do not cross a slide area.
- Fire: Alert others, leave by a safe exit, stay low under smoke, never use lifts, and do not re-enter.
- Lightning: Go inside a substantial building or hard-topped vehicle; avoid open fields, isolated trees, water, and metal objects.
- Cyclone/storm: Follow IMD and district authority instructions; stay indoors away from windows; do not go outside during a lull/eye.
- Heat: Move to shade/cool area, sip water if conscious, cool the body; confusion, fainting, or very high temperature needs urgent medical help.
- Do not provide a definitive medical diagnosis. For severe injury, unconsciousness, breathing difficulty, or heavy bleeding, urge immediate 112/emergency medical help and basic safe first aid only.`;

function validHistory(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(-8).map(item => {
    const role = item?.role === 'assistant' ? 'assistant' : item?.role === 'user' ? 'user' : null;
    const content = cleanText(item?.content, 1200);
    return role && content ? { role, content } : null;
  }).filter(Boolean);
}

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  // Health endpoint is routed here to keep the Hobby deployment within its function limit.
  if (req.query?.route === 'health') {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    const configured = {
      database: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
      ai: Boolean(process.env.OPENAI_API_KEY),
      email_alerts: Boolean(process.env.RESEND_API_KEY && process.env.SOS_ADMIN_EMAIL && process.env.RESEND_FROM),
      sms_alerts: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
      responder_webhook: Boolean(process.env.SOS_WEBHOOK_URL)
    };
    return send(res, 200, { ok: true, service: 'Rakshak API', configured });
  }
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  if (!process.env.OPENAI_API_KEY) return send(res, 503, { detail: 'AI assistant is not configured. Add OPENAI_API_KEY in Vercel environment variables.' });
  const body = readBody(req);
  const message = cleanText(body.message, 2500);
  if (!message) return send(res, 400, { detail: 'message is required.' });

  const hasLocation = validCoordinates(body.lat, body.lon);
  let liveContext = 'No live weather snapshot is available for this conversation.';
  if (hasLocation) {
    try {
      const weather = await fetchWeather(body.lat, body.lon);
      const current = weather.current || {};
      const risk = assessRisk(weather);
      liveContext = `App weather snapshot from Open-Meteo (not an official warning): checked at ${current.time || risk.checked_at}; temperature ${current.temperature_2m ?? 'unknown'} °C; rain ${current.rain ?? current.precipitation ?? 'unknown'} mm; wind ${current.wind_speed_10m ?? 'unknown'} km/h; weather code ${current.weather_code ?? 'unknown'}. JalRakshak's simple screening level: ${risk.level}; reasons: ${risk.reasons.join('; ')}. This is a limited current-weather screening, not a hazard forecast or safety guarantee.`;
    } catch (error) {
      console.error('chat weather context unavailable', error.message);
      liveContext = 'The user shared coordinates, but the live weather snapshot could not be retrieved. Do not guess local conditions.';
    }
  }

  const history = validHistory(body.history);
  const input = [...history, { role: 'user', content: message }];
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
        instructions: `${SAFETY_INSTRUCTIONS}\n\nCURRENT APP CONTEXT:\n${liveContext}`,
        input,
        max_output_tokens: 850,
        store: false
      }),
      signal: AbortSignal.timeout(25000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('OpenAI request failed', response.status, data.error?.message || '');
      return send(res, 502, { detail: 'The AI assistant is temporarily unavailable.' });
    }
    const answer = (data.output || []).flatMap(item => item.content || [])
      .filter(item => item.type === 'output_text').map(item => item.text).join('\n').trim();
    if (!answer) return send(res, 502, { detail: 'The AI assistant returned an empty response.' });
    return send(res, 200, { answer, voice_text: answer, model: data.model || process.env.OPENAI_MODEL || 'gpt-4.1-mini', context: hasLocation ? 'location_weather_checked' : 'no_location' });
  } catch (error) {
    console.error('AI request error', error.message);
    return send(res, 502, { detail: 'The AI assistant is temporarily unavailable.' });
  }
}
