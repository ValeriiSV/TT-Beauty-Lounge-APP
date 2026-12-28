/* Supabase native TOTP: secrets are displayed only in the enrollment dialog; no local persistence. */
(function(){
  'use strict';
  const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const factorName='TT Beauty Studio';
  const claims=t=>{try{let p=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(p.padEnd(Math.ceil(p.length/4)*4,'=')))}catch{return {}}};
  const verified=u=>Array.isArray(u?.factors)?u.factors.filter(f=>f.status==='verified'): [];
  const text=(e,s)=>{e.textContent=s;};
  let active=null;
  async function ensure({api,key,token,user,fetcher=window.fetch.bind(window)}){
    const factors=verified(user),totp=factors.filter(f=>f.factor_type==='totp'&&uid.test(f.id));
    if(claims(token).aal==='aal2')return token; // UI hint only; server verifies the token.
    if(active)return active;
    active=new Promise(resolve=>{
      const dlg=document.createElement('dialog');
      dlg.className='tt-mfa-dialog';dlg.setAttribute('aria-labelledby','ttMfaTitle');
      dlg.innerHTML='<div class="tt-mfa-card"><span class="tt-mfa-kicker">TT BEAUTY · STUDIO SECURITY</span><h2 id="ttMfaTitle"></h2><p id="ttMfaLead"></p><div id="ttMfaSetup" hidden><img id="ttMfaQr" alt="Cod QR pentru autentificator" width="216" height="216" hidden><p>Pe același iPhone: Parole → contul TT Beauty → Configurați codul de verificare → Introduceți cheia de configurare.</p><div class="tt-mfa-key"><code id="ttMfaKey"></code><button type="button" class="ghost" id="ttMfaCopy">Copiază cheia</button></div><p class="tt-mfa-warning">Păstrează cheia privat, într-un manager de parole. Nu o trimite nimănui.</p></div><form id="ttMfaForm" hidden><label for="ttMfaCode">Cod din autentificator</label><input id="ttMfaCode" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required placeholder="000000"><button type="submit" id="ttMfaVerify">Verifică și intră</button></form><button type="button" id="ttMfaEnroll" hidden>Conectează autentificatorul</button><button type="button" class="ghost" id="ttMfaLater" hidden>Mai târziu (neprotejat)</button><button type="button" class="ghost" id="ttMfaCancel">Înapoi la autentificare</button><p id="ttMfaMsg" role="status" aria-live="polite"></p></div>';
      const $=id=>dlg.querySelector('#'+id);let factorId=totp[0]?.id||null,ownPending=null,busy=false,done=false,secret='';
      const setBusy=v=>{busy=v;for(const id of ['ttMfaVerify','ttMfaEnroll','ttMfaCancel','ttMfaLater'])$(id).disabled=v};
      async function req(path,method='POST',data={}){
        const res=await fetcher(api+'/auth/v1'+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',...(method==='GET'?{}:{body:JSON.stringify(data)})});
        const d=await res.json().catch(()=>({}));if(!res.ok){const e=new Error('auth');e.status=res.status;throw e;}return d;
      }
      function finish(result){if(done)return;done=true;secret='';$('ttMfaKey').textContent='';$('ttMfaQr').removeAttribute('src');$('ttMfaCode').value='';try{dlg.close()}catch{}dlg.remove();active=null;resolve(result)}
      async function abort(result){if(busy)return;setBusy(true);if(ownPending){try{await req('/factors/'+ownPending,'DELETE')}catch{}}finish(result)}
      dlg.addEventListener('cancel',e=>{e.preventDefault();abort(null)});
      $('ttMfaCancel').onclick=()=>abort(null);
      $('ttMfaLater').onclick=()=>abort(token);
      $('ttMfaCopy').onclick=async()=>{if(!secret)return;try{await navigator.clipboard.writeText(secret);text($('ttMfaMsg'),'Cheie copiată. Salveaz-o numai în autentificator.')}catch{text($('ttMfaMsg'),'Selectează cheia și copiaz-o manual.')}};
      $('ttMfaCode').addEventListener('input',e=>e.target.value=e.target.value.replace(/\D/g,'').slice(0,6));
      if(totp.length){
        text($('ttMfaTitle'),'Confirmă identitatea');
        text($('ttMfaLead'),'Introdu codul de șase cifre din autentificatorul conectat.');
        $('ttMfaForm').hidden=false;
        if(totp.length>1){
          const select=document.createElement('select');select.setAttribute('aria-label','Alege autentificatorul');
          for(const [i,f] of totp.entries()){const o=document.createElement('option');o.value=f.id;o.textContent=f.friendly_name||'Autentificator '+(i+1);select.append(o)}
          select.onchange=()=>{factorId=select.value};$('ttMfaForm').prepend(select);
        }
      } else if(factors.length){
        text($('ttMfaTitle'),'Verificare suplimentară necesară');text($('ttMfaLead'),'Contul are alt tip de factor activ. Nu îl dezactivăm automat. Contactează administratorul proiectului.');
      } else {
        text($('ttMfaTitle'),'Protejează Studio Manager');
        text($('ttMfaLead'),'Conectează gratuit Parole Apple, Google Authenticator sau Microsoft Authenticator. După confirmare, codul va fi solicitat la fiecare autentificare.');
        $('ttMfaEnroll').hidden=false;$('ttMfaLater').hidden=false;
        $('ttMfaEnroll').onclick=async()=>{
          if(busy)return;setBusy(true);text($('ttMfaMsg'),'Se generează codul QR privat…');
          try{
            // Only remove unverified, abandoned factors created by this enrollment flow.
            for(const f of (Array.isArray(user.factors)?user.factors:[]))if(f.status==='unverified'&&f.factor_type==='totp'&&f.friendly_name===factorName&&uid.test(f.id))await req('/factors/'+f.id,'DELETE');
            const d=await req('/factors','POST',{factor_type:'totp',friendly_name:factorName,issuer:'TT Beauty Lounge'});
            if(!uid.test(d.id)||!d.totp||typeof d.totp.secret!=='string'||!/^[A-Z2-7]{16,128}$/i.test(d.totp.secret))throw Error('enrollment');
            ownPending=factorId=d.id;secret=d.totp.secret;text($('ttMfaKey'),secret);
            const svg=d.totp.qr_code;
            if(typeof svg==='string'&&svg.length<100000&&/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg)){$('ttMfaQr').src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);$('ttMfaQr').hidden=false}
            $('ttMfaSetup').hidden=false;$('ttMfaForm').hidden=false;$('ttMfaEnroll').hidden=true;$('ttMfaLater').hidden=true;
            text($('ttMfaLead'),'Scanează codul QR pe alt dispozitiv sau copiază cheia în aplicația de autentificare.');
            text($('ttMfaMsg'),'Introdu primul cod de șase cifre pentru a activa protecția.');$('ttMfaCode').focus();
          }catch(e){text($('ttMfaMsg'),e.status===429?'Prea multe încercări. Așteaptă și reîncearcă.':'Nu am putut pregăti autentificatorul. Contul nu a fost blocat.')}
          finally{setBusy(false)}
        };
      }
      $('ttMfaForm').onsubmit=async e=>{
        e.preventDefault();if(busy||!factorId||!/^\d{6}$/.test($('ttMfaCode').value))return;
        setBusy(true);text($('ttMfaMsg'),'Se verifică…');
        try{
          const c=await req('/factors/'+factorId+'/challenge','POST',{});if(!uid.test(c.id))throw Error('challenge');
          const d=await req('/factors/'+factorId+'/verify','POST',{challenge_id:c.id,code:$('ttMfaCode').value});
          if(typeof d.access_token!=='string'||claims(d.access_token).aal!=='aal2'||claims(d.access_token).sub!==user.id)throw Error('assurance');
          ownPending=null;finish(d.access_token);
        }catch(e){$('ttMfaCode').value='';text($('ttMfaMsg'),e.status===429?'Prea multe încercări. Așteaptă înainte să reîncerci.':'Cod invalid sau expirat. Verifică ora telefonului și încearcă un cod nou.');$('ttMfaCode').focus()}
        finally{if(!done)setBusy(false)}
      };
      document.body.append(dlg);dlg.showModal();
    });return active;
  }
  window.TTAdminMfa={ensure};
})();
