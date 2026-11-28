
import { handleOptions, methodNotAllowed, send, requireAdmin } from '../../lib/http.js';

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (req.method !== 'POST') {
    return methodNotAllowed(res, ['POST']);
  }

  if (!requireAdmin(req, res)) return;

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  const to = process.env.SOS_ADMIN_EMAIL;

  if (!apiKey || !from || !to) {
    return send(res, 500, {
      ok: false,
      detail: 'Resend environment variables are missing.'
    });
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: 'JalRakshak: Email configuration test',
        html: `
          <h2>JalRakshak email test successful</h2>
          <p>Your Resend email connection is working.</p>
          <p>This is a configuration test, not a real SOS alert.</p>
        `
      })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error('Resend test failed:', result);
      return send(res, 502, {
        ok: false,
        detail: result.message || 'Resend rejected the test email.'
      });
    }

    return send(res, 200, {
      ok: true,
      message: 'Test email accepted by Resend.',
      email_id: result.id
    });

  } catch (error) {
    console.error('Email test failed:', error.message);
    return send(res, 500, {
      ok: false,
      detail: 'Email test request failed.'
    });
  }
}
