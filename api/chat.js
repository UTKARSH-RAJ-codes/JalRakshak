import { cleanText, methodNotAllowed, readBody, send, validCoordinates } from '../lib/http.js';

const SAFETY_INSTRUCTIONS = `You are JalRakshak, a concise disaster-preparedness and immediate-safety assistant for people in India. Give calm, practical, step-by-step guidance for floods, flash floods, landslides, earthquakes, storms, heat, lightning and evacuation. Put immediate life safety first. If someone is in immediate danger in India, tell them to call 112 and follow local authorities. Never claim you have contacted responders, sent an SOS, checked official live alerts, or know that a route/shelter is safe unless the server explicitly supplied that verified fact. Do not diagnose or invent local warnings from coordinates. Distinguish general safety guidance from official alerts. For flood water: do not walk or drive through it; move to higher ground if safe. For landslides: move away from slopes and channels if safe. Keep answers short and actionable. If the user asks for a dangerous action, redirect to safer steps.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  if (!process.env.OPENAI_API_KEY) return send(res, 503, { detail: 'AI assistant is not configured. Add OPENAI_API_KEY in Vercel environment variables.' });
  const body = readBody(req);
  const message = cleanText(body.message, 2500);
  if (!message) return send(res, 400, { detail: 'message is required.' });
  const locationContext = validCoordinates(body.lat, body.lon)
    ? `The user optionally shared an approximate location (rounded to 3 decimals): ${Number(body.lat).toFixed(3)}, ${Number(body.lon).toFixed(3)}. Do not infer a live hazard or official warning from this alone.`
    : 'The user has not shared a location.';
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
        instructions: `${SAFETY_INSTRUCTIONS}\n${locationContext}`,
        input: message,
        max_output_tokens: 650,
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
    return send(res, 200, { answer, voice_text: answer, model: data.model || process.env.OPENAI_MODEL || 'gpt-4.1-mini' });
  } catch (error) {
    console.error('AI request error', error.message);
    return send(res, 502, { detail: 'The AI assistant is temporarily unavailable.' });
  }
}
