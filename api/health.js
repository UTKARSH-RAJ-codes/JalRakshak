import { send } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ detail: 'Use GET.' });
  const configured = {
    database: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    ai: Boolean(process.env.OPENAI_API_KEY),
    email_alerts: Boolean(process.env.RESEND_API_KEY && process.env.SOS_ADMIN_EMAIL && process.env.RESEND_FROM),
    sms_alerts: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
    responder_webhook: Boolean(process.env.SOS_WEBHOOK_URL)
  };
  return send(res, 200, { ok: true, service: 'JalRakshak API', configured });
}
