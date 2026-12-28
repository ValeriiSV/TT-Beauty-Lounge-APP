const SUPABASE_URL = 'https://azfacbrdujwadnsoasnz.supabase.co';
const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
const WEBHOOK_SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET')!;
const ADMIN_EMAIL = 'valerkasvetlicenco@icloud.com';
const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Content-Type': 'application/json' };

function claimsFromToken(authorization: string | null) {
  try {
    const tokenPart = authorization?.split(' ')[1].split('.')[1] || '';
    const payload = tokenPart.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - tokenPart.length % 4) % 4);
    return JSON.parse(atob(payload));
  } catch {
    return {};
  }
}

async function studioMfaAllowed(base:string, key:string, authorization:string):Promise<boolean> {
  try {
    const response=await fetch(base+"/rest/v1/rpc/tt_admin_mfa_allowed",{method:"POST",headers:{apikey:key,Authorization:authorization,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(6000)});
    return response.ok && (await response.json())===true;
  } catch {return false;}
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const claims = claimsFromToken(req.headers.get('authorization'));
  const isTrustedRequest = claims.email === ADMIN_EMAIL || claims.role === 'service_role' || claims.role === 'postgres';
  if (!isTrustedRequest) return new Response(JSON.stringify({ error: 'Acces interzis.' }), { status: 403, headers: corsHeaders });
  if (claims.role !== 'service_role' && claims.role !== 'postgres') {
    const key=req.headers.get('apikey') || '';
    const authorization=req.headers.get('authorization') || '';
    if (!key || !authorization || !await studioMfaAllowed(SUPABASE_URL,key,authorization)) return new Response(JSON.stringify({error:'Autentificare suplimentară necesară.'}),{status:403,headers:corsHeaders});
  }
  if (!BOT_TOKEN || !WEBHOOK_SECRET) return new Response(JSON.stringify({ error: 'Lipsesc secretele Telegram.' }), { status: 500, headers: corsHeaders });
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: `${SUPABASE_URL}/functions/v1/telegram-webhook`,
      secret_token: WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false
    })
  });
  const data = await response.json();
  return new Response(JSON.stringify(data), { status: response.ok ? 200 : 502, headers: corsHeaders });
});
