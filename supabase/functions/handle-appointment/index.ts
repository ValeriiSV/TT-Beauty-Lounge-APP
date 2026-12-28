const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || 'https://azfacbrdujwadnsoasnz.supabase.co';
const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const BREVO_API_KEY = Deno.env.get('BREVO_API_KEY') || '';
const ADMIN_EMAIL = 'valerkasvetlicenco@icloud.com';
const SENDER_EMAIL = Deno.env.get('BREVO_SENDER_EMAIL') || ADMIN_EMAIL;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: corsHeaders
});

function cleanText(value: unknown, maxLength = 1000) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function currentUser(authorization: string, apiKey: string) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: apiKey, Authorization: authorization }
  });
  if (!response.ok) return null;
  return await response.json();
}

async function telegram(chatId: number, text: string) {
  if (!BOT_TOKEN) return false;
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  return response.ok;
}

async function email(recipient: string, subject: string, text: string, html: string) {
  if (!BREVO_API_KEY || !recipient) return false;
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      sender: { name: 'TT Beauty Lounge', email: SENDER_EMAIL },
      to: [{ email: recipient }],
      subject,
      textContent: text,
      htmlContent: html
    })
  });
  return response.ok;
}

function notificationContent(booking: Record<string, unknown>, action: string, comment: string, price: number | null) {
  const name = cleanText(booking.name, 100);
  const service = cleanText(booking.service, 150);
  const date = cleanText(booking.preferred_date, 30);
  const time = cleanText(booking.preferred_time, 20).slice(0, 5);
  const priceLine = action === 'approved' && price !== null ? `\nPreț estimat: ${price.toFixed(0)} MDL` : '';
  const baseText = action === 'approved'
    ? `Bună, ${name}! Programarea ta la TT Beauty Lounge a fost confirmată.\n\nServiciu: ${service}\nData: ${date}\nOra: ${time}${priceLine}\n\nTe așteptăm cu drag!`
    : `Bună, ${name}! Din păcate, programarea solicitată pentru ${date}, la ${time}, nu este disponibilă. Te rugăm să alegi o altă dată sau oră.`;
  const text = comment ? `${baseText}\n\nMesaj de la salon:\n${comment}` : baseText;
  const title = action === 'approved' ? 'Programare confirmată' : 'Actualizare programare';
  const statusText = action === 'approved'
    ? 'Programarea ta a fost confirmată.'
    : 'Intervalul solicitat nu este disponibil.';
  const html = `<!doctype html><html lang="ro"><body style="margin:0;background:#f5efe9;font-family:Arial,sans-serif;color:#2b1c17"><div style="max-width:620px;margin:0 auto;padding:28px 16px"><div style="background:#211713;border:1px solid #b88a47;border-radius:18px;padding:30px;color:#fff8ef"><p style="margin:0 0 10px;color:#d7aa61;font-size:13px;letter-spacing:3px;font-weight:700">TT BEAUTY LOUNGE</p><h1 style="margin:0 0 20px;font-size:28px">${escapeHtml(title)}</h1><p style="font-size:17px;line-height:1.6">Bună, ${escapeHtml(name)}! ${escapeHtml(statusText)}</p><div style="margin:22px 0;padding:18px;background:#30211b;border-radius:12px;line-height:1.8"><strong>Serviciu:</strong> ${escapeHtml(service)}<br><strong>Data:</strong> ${escapeHtml(date)}<br><strong>Ora:</strong> ${escapeHtml(time)}${action === 'approved' && price !== null ? `<br><strong>Preț estimat:</strong> ${escapeHtml(price.toFixed(0))} MDL` : ''}</div>${comment ? `<p style="line-height:1.6"><strong>Mesaj de la salon:</strong><br>${escapeHtml(comment)}</p>` : ''}<p style="margin:24px 0 0;color:#d9c8bb">${action === 'approved' ? 'Te așteptăm cu drag!' : 'Intră din nou în aplicație pentru a alege un alt interval.'}</p></div></div></body></html>`;
  return { text, html, subject: `TT Beauty Lounge — ${title}` };
}

async function studioMfaAllowed(base:string, key:string, authorization:string):Promise<boolean> {
  try {
    const response=await fetch(base+"/rest/v1/rpc/tt_admin_mfa_allowed",{method:"POST",headers:{apikey:key,Authorization:authorization,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(6000)});
    return response.ok && (await response.json())===true;
  } catch {return false;}
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Metodă nepermisă.' }, 405);

  const authorization = req.headers.get('authorization') || '';
  const apiKey = req.headers.get('apikey') || '';
  if (!authorization || !apiKey) return json({ error: 'Autentificare necesară.' }, 401);

  const user = await currentUser(authorization, apiKey);
  if (String(user?.email || '').toLowerCase() !== ADMIN_EMAIL || !user?.email_confirmed_at || !await studioMfaAllowed(SUPABASE_URL,apiKey,authorization)) {
    return json({ error: 'Acces interzis.' }, 403);
  }

  const body = await req.json().catch(() => ({}));
  const bookingId = cleanText(body.booking_id, 64);
  const action = cleanText(body.action, 20);
  const comment = cleanText(body.comment, 1000);
  const price = body.quoted_price === null || body.quoted_price === undefined || body.quoted_price === ''
    ? null
    : Number(body.quoted_price);

  if (!/^[0-9a-f-]{36}$/i.test(bookingId) || !['approved', 'rejected'].includes(action)) {
    return json({ error: 'Date invalide.' }, 400);
  }
  if (action === 'approved' && (!Number.isFinite(price) || Number(price) <= 0)) {
    return json({ error: 'Introdu un preț estimat valid.' }, 400);
  }

  const bookingResponse = await fetch(
    `${SUPABASE_URL}/rest/v1/appointments?id=eq.${encodeURIComponent(bookingId)}&select=*`,
    { headers: { apikey: apiKey, Authorization: authorization } }
  );
  if (!bookingResponse.ok) return json({ error: 'Programarea nu a putut fi încărcată.' }, 502);
  const [booking] = await bookingResponse.json();
  if (!booking) return json({ error: 'Programarea nu există.' }, 404);
  if (booking.status !== 'pending') return json({ error: 'Programarea a fost deja procesată.' }, 409);

  const decidedAt = new Date().toISOString();
  const updateResponse = await fetch(
    `${SUPABASE_URL}/rest/v1/appointments?id=eq.${encodeURIComponent(bookingId)}&status=eq.pending`,
    {
      method: 'PATCH',
      headers: {
        apikey: apiKey,
        Authorization: authorization,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify({
        status: action,
        decided_at: decidedAt,
        quoted_price: action === 'approved' ? Number(price) : booking.quoted_price
      })
    }
  );
  if (!updateResponse.ok) return json({ error: 'Programarea nu a putut fi actualizată.' }, 502);
  const updatedRows = await updateResponse.json();
  if (!updatedRows.length) return json({ error: 'Programarea a fost deja procesată.' }, 409);

  const content = notificationContent(booking, action, comment, action === 'approved' ? Number(price) : null);
  const requestedChannel = booking.notification_channel === 'telegram' ? 'telegram' : 'email';
  let sent = false;
  let usedChannel = requestedChannel;

  if (requestedChannel === 'telegram' && booking.telegram_chat_id) {
    sent = await telegram(Number(booking.telegram_chat_id), content.text);
  }
  if (!sent && booking.client_email) {
    usedChannel = requestedChannel === 'telegram' ? 'email_fallback' : 'email';
    sent = await email(String(booking.client_email), content.subject, content.text, content.html);
  }

  if (sent) {
    await fetch(`${SUPABASE_URL}/rest/v1/appointments?id=eq.${encodeURIComponent(bookingId)}`, {
      method: 'PATCH',
      headers: {
        apikey: apiKey,
        Authorization: authorization,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ notification_sent_at: new Date().toISOString() })
    });
  }

  return json({
    ok: true,
    notification_sent: sent,
    channel: usedChannel,
    warning: sent ? null : 'Programarea a fost actualizată, dar notificarea nu a putut fi trimisă. Contactează clientul manual.'
  });
});
