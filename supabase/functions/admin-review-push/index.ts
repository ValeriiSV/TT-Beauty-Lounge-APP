import webpush from "npm:web-push@3.6.7";

const ORIGIN = "https://ttbeautylounge-app.pages.dev";
const api = Deno.env.get("SUPABASE_URL")!;
const secret = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default as string || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!; }
  catch { return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!; }
})();
const publishable = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default as string || Deno.env.get("SUPABASE_ANON_KEY")!; }
  catch { return Deno.env.get("SUPABASE_ANON_KEY")!; }
})();
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const json = (value: unknown, status=200) => Response.json(value,{status,headers:cors});
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const hosts = new Set(["web.push.apple.com","fcm.googleapis.com","web.push.services.mozilla.com","updates.push.services.mozilla.com"]);
function validEndpoint(s: unknown): s is string {
  if (typeof s !== "string" || s.length>1600) return false;
  try {
    const u=new URL(s);
    return u.protocol==="https:" && !u.port && !u.username && !u.password && !u.hash && hosts.has(u.hostname) && u.pathname!=="/";
  } catch { return false; }
}
type Device={id:string;endpoint:string;p256dh:string;auth:string};
type Vapid={publicKey:string;privateKey:string};
async function rpc(payload: Record<string, unknown>) {
  const res=await fetch(api+"/rest/v1/rpc/admin_review_push_server", {
    method:"POST",headers:{apikey:secret, ...(secret.startsWith("eyJ")?{Authorization:"Bearer "+secret}:{}), "Content-Type":"application/json"},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(5000),
  });
  if(!res.ok) throw new Error("push_rpc_"+res.status);
  return res.json();
}
async function deliver(d:Device,keys:Vapid,test:boolean) {
  if (!validEndpoint(d.endpoint)) return false;
  try {
    const request=webpush.generateRequestDetails({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth}},
      JSON.stringify({type:test?"review-test":"telegram-review"}),{
        TTL:test?60:3600,urgency:"high",contentEncoding:"aes128gcm",
        vapidDetails:{subject:"mailto:valerkasvetlicenco@icloud.com",...keys},
      });
    const headers = new Headers(request.headers as HeadersInit);
    headers.delete("Content-Length");
    const res=await fetch(d.endpoint,{method:"POST",headers,body:new Uint8Array(request.body),redirect:"error",signal:AbortSignal.timeout(6500)});
    if(res.status===404||res.status===410) await rpc({p_action:"prune",p_id:d.id});
    if (res.body) await res.body.cancel().catch(()=>{});
    return res.ok;
  } catch {
    return false;
  }
}
async function studioMfaAllowed(base:string, key:string, authorization:string):Promise<boolean> {
  try {
    const response=await fetch(base+"/rest/v1/rpc/tt_admin_mfa_allowed",{method:"POST",headers:{apikey:key,Authorization:authorization,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(6000)});
    return response.ok && (await response.json())===true;
  } catch {return false;}
}

Deno.serve(async (req:Request)=>{
  if (req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
  if (req.method!=="POST") return json({error:"method"},405);
  if (req.headers.get("origin") && req.headers.get("origin")!==ORIGIN) return json({error:"origin"},403);
  try {
    const raw=await req.text();
    if (raw.length>2300) return json({error:"body"},400);
    const body=JSON.parse(raw);
    const test=body?.action==="test";
    let data;
    if (test) {
      if (!validEndpoint(body.endpoint)) return json({error:"endpoint"},400);
      const auth=req.headers.get("authorization") || "";
      if (!auth.startsWith("Bearer ")) return json({error:"auth"},401);
      const user=await fetch(api+"/auth/v1/user",{headers:{apikey:publishable,authorization:auth},signal:AbortSignal.timeout(5000)});
      if (!user.ok) return json({error:"auth"},401);
      const identity=await user.json();
      if (identity.email?.toLowerCase()!=="valerkasvetlicenco@icloud.com" || !uuid.test(identity.id)) return json({error:"auth"},403);
      if (!identity.email_confirmed_at || !await studioMfaAllowed(api,publishable,auth)) return json({error:"mfa_required"},403);
      data=await rpc({p_action:"test",p_user:identity.id,p_endpoint:body.endpoint});
    } else if (body?.action==="dispatch" && typeof body.capability==="string" && uuid.test(body.capability)) {
      data=await rpc({p_action:"dispatch",p_capability:body.capability});
    } else return json({error:"action"},400);
    if (!data) return json({error:test?"not_ready":"invalid_event"},test?429:403);
    if (!data.keys?.privateKey || !data.keys?.publicKey) return json({error:"configuration"},503);
    const results=await Promise.all((data.recipients as Device[]).map(d=>deliver(d,data.keys,test)));
    const sent=results.filter(Boolean).length;
    return json({sent,total:results.length},(results.length>0&&!sent)||test&&!sent?502:200);
  } catch (e) {
    if (e instanceof SyntaxError) return json({error:"body"},400);
    console.error("admin_review_push_unavailable");
    return json({error:"unavailable"},503);
  }
});
