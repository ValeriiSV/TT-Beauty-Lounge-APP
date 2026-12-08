(() => {
  "use strict";
  const publicKey = "BIH16XZSPf7tzMIzOarmheXkLslBeyD62m-zcjwrM0tPg6tbvTniMUxkP1GWZZU-uYbQ1Irunpl9XoYcSwuFPOw";
  const box = document.getElementById("adminPush");
  const enable = document.getElementById("adminPushEnable");
  const test = document.getElementById("adminPushTest");
  const disable = document.getElementById("adminPushDisable");
  const status = document.getElementById("adminPushStatus");
  const supported = () => "Notification" in window && "PushManager" in window && "serviceWorker" in navigator;
  const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  const appleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  let busy = false;
  const parseKey = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)), c => c.charCodeAt(0));
  const tokenNow = () => sessionStorage.getItem("tt_app_token");
  async function subscriptionManager() {
    const current = await navigator.serviceWorker.getRegistration();
    if (current?.active) return current.pushManager;
    const reg = await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error("worker")),5500))]);
    return reg.pushManager;
  }
  async function apiCall(path, body, auth) {
    if (!auth) throw Error("session");
    const response = await fetch(API+path,{method:"POST", headers:{apikey:KEY, Authorization:"Bearer "+auth,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(14000)});
    if (response.status===401 || response.status===403) throw Error("session");
    if (!response.ok) throw Error(response.status===429?"limit":"network");
    return response.json();
  }
  const device = (action, sub, auth) => {
    const {endpoint,keys} = sub.toJSON();
    return apiCall("/rest/v1/rpc/admin_review_push_device",{
      p_action:action,p_endpoint:endpoint,...(action==="enable"?{p_p256dh:keys?.p256dh,p_auth:keys?.auth}:{}),
    },auth);
  };
  function controls(active, text) {
    enable.hidden=active; test.hidden=disable.hidden=!active;
    status.textContent=text;
  }
  function notSupported() {
    if (appleMobile() && !standalone()) {
      controls(false,"Pe iPhone, adaugă aplicația pe ecranul principal și deschide-o de acolo.");
    } else if (!supported()) {
      controls(false,"Notificările push nu sunt disponibile aici.");
    } else if (Notification.permission==="denied") {
      controls(false,"Permisiunea e blocată. Activează notificările pentru TT Beauty din setările dispozitivului.");
    } else return false;
    enable.disabled=true;return true;
  }
  const canDisable = () => supported() && Notification.permission==="granted";
  async function refresh() {
    if (busy || !tokenNow() || notSupported()) return;
    enable.disabled=false;
    if (Notification.permission!=="granted") {
      controls(false,"Primești o alertă când sosește o recenzie nouă din Telegram.");
      return;
    }
    try {
      const sub=await (await subscriptionManager()).getSubscription();
      const active=sub && await device("check",sub,tokenNow());
      controls(!!active, active?"Notificările sunt active pe acest dispozitiv.":"Notificările sunt oprite pe acest dispozitiv.");
    } catch (e) {
      controls(false,e.message==="session"?"Intră din nou în contul de administrator.":"Nu am putut verifica notificările. Încearcă din nou.");
    }
  }
  async function stop(auth=tokenNow()) {
    if (!canDisable()) return;
    const sub=await (await subscriptionManager()).getSubscription();
    if (!sub) return;
    // Either result stops future delivery to this device. Keep working offline when possible.
    let removed=false, unsubscribed=false;
    try { removed=await device("disable",sub,auth)===true; } catch {}
    try { unsubscribed=await sub.unsubscribe(); } catch {}
    if (!removed && !unsubscribed) throw Error("disable");
  }
  box.addEventListener("toggle",()=>{if(box.open) refresh();});
  enable.addEventListener("click",async()=>{
    if(busy || !tokenNow() || notSupported()) return;
    busy=true;enable.disabled=true;
    let outcome;
    try {
      // iOS requires requestPermission to run directly from the user gesture.
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if (permission!=="granted") { notSupported(); return; }
      const mgr=await subscriptionManager();
      const sub=await mgr.getSubscription() || await mgr.subscribe({userVisibleOnly:true,applicationServerKey:parseKey(publicKey)});
      if (!await device("enable",sub,tokenNow())) throw Error("enable");
      controls(true,"Notificările sunt active pe acest dispozitiv.");
    } catch(e) {
      outcome=e.message==="session"?"Intră din nou în contul de administrator.":"Nu am putut activa notificările. Încearcă din nou.";
      controls(false,outcome);
    } finally {busy=false;enable.disabled=false;if(notSupported()) return;if(outcome) status.textContent=outcome;}
  });
  disable.addEventListener("click",async()=>{
    if(busy)return;busy=true;test.disabled=disable.disabled=true;
    try { await stop(); controls(false,"Notificările sunt oprite pe acest dispozitiv."); }
    catch {status.textContent="Nu am putut dezactiva notificările. Încearcă din nou.";}
    finally {busy=false;test.disabled=disable.disabled=false;}
  });
  test.addEventListener("click",async()=>{
    if(busy)return;busy=true;test.disabled=disable.disabled=true;
    try {
      const sub=await (await subscriptionManager()).getSubscription();
      if (!sub) throw Error("missing");
      const result=await apiCall("/functions/v1/admin-review-push",{action:"test",endpoint:sub.endpoint},tokenNow());
      if(result.sent!==1) throw Error("delivery");
      status.textContent="Notificarea de test a fost trimisă către acest dispozitiv.";
    } catch(e) {
      status.textContent=e.message==="limit"?"Așteaptă 20 de secunde înainte de următorul test.":e.message==="session"?"Intră din nou în contul de administrator.":"Nu am putut trimite testul. Dezactivează și reactivează notificările.";
    } finally {busy=false;test.disabled=disable.disabled=false;}
  });
  window.TTAdminPush={stop};
})();
