(() => {
  const API = 'https://azfacbrdujwadnsoasnz.supabase.co';
  const KEY = 'sb_publishable_AwJd2SUhBwiL3OMaGGhkQw_j2kycR6X';
  const ADMIN_EMAIL = 'valerkasvetlicenco@icloud.com';
  const redirectUrl = 'https://ttbeautylounge-app.pages.dev/';

  const byId = id => document.getElementById(id);
  const recoveryParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  const recoveryToken = recoveryParams.get('access_token');
  const isRecovery = recoveryParams.get('type') === 'recovery' && !!recoveryToken;

  function setMessage(element, text) {
    if (element) element.textContent = text;
  }

  async function sendRecovery(email, messageElement) {
    if (!email) {
      setMessage(messageElement, 'Introdu adresa de email.');
      return;
    }
    setMessage(messageElement, 'Se trimite emailul de resetare…');
    const response = await fetch(`${API}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectUrl)}`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setMessage(messageElement, data.msg || data.error_description || 'Emailul de resetare nu a putut fi trimis.');
      return;
    }
    setMessage(messageElement, 'Ți-am trimis un email. Deschide linkul nou din mesaj pentru a seta o parolă nouă.');
  }

  function showResetPassword() {
    const overlay = document.createElement('div');
    overlay.id = 'passwordRecoveryOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#211915;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = `
      <div style="width:min(440px,100%);background:#fff;border-radius:22px;padding:28px;box-shadow:0 20px 70px rgba(0,0,0,.35);font-family:inherit;color:#211915">
        <div style="font-size:38px;font-weight:700;margin-bottom:8px">TT</div>
        <h2 style="margin:0 0 8px">Setează parola nouă</h2>
        <p style="margin:0 0 20px;opacity:.72">Introdu parola nouă pentru contul tău TT Beauty Lounge.</p>
        <form id="passwordRecoveryForm">
          <label style="display:block;margin-bottom:12px">Parolă nouă
            <input id="newRecoveryPassword" type="password" minlength="6" required autocomplete="new-password" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:12px;border:1px solid #d8d0cb;border-radius:12px">
          </label>
          <label style="display:block;margin-bottom:16px">Repetă parola
            <input id="confirmRecoveryPassword" type="password" minlength="6" required autocomplete="new-password" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:12px;border:1px solid #d8d0cb;border-radius:12px">
          </label>
          <button type="submit" style="width:100%;padding:13px;border:0;border-radius:12px;background:#211915;color:white;font-weight:700">Salvează parola</button>
          <p id="passwordRecoveryMessage" style="margin:14px 0 0;min-height:20px"></p>
        </form>
      </div>`;
    document.body.appendChild(overlay);

    byId('passwordRecoveryForm').addEventListener('submit', async event => {
      event.preventDefault();
      const password = byId('newRecoveryPassword').value;
      const confirm = byId('confirmRecoveryPassword').value;
      const message = byId('passwordRecoveryMessage');
      if (password.length < 6) { message.textContent = 'Parola trebuie să aibă cel puțin 6 caractere.'; return; }
      if (password !== confirm) { message.textContent = 'Parolele nu coincid.'; return; }
      message.textContent = 'Se salvează parola…';
      const response = await fetch(`${API}/auth/v1/user`, {
        method: 'PUT',
        headers: { apikey: KEY, Authorization: `Bearer ${recoveryToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        message.textContent = data.msg || data.error_description || 'Parola nu a putut fi schimbată.';
        return;
      }
      history.replaceState(null, '', `${location.pathname}${location.search}`);
      sessionStorage.removeItem('tt_app_token');
      localStorage.removeItem('tt_client_session');
      message.textContent = 'Parola a fost schimbată. Poți intra acum cu parola nouă.';
      setTimeout(() => location.replace(redirectUrl), 1400);
    });
  }

  function bindAdminRecovery() {
    const panel = byId('login');
    const turn = byId('ttAuthTurn');
    const front = byId('ttAuthSignIn');
    const rear = byId('ttAuthRecovery');
    const signInEmail = byId('email');
    const resetEmail = byId('ttAdminRecoveryEmail');
    const resetForm = byId('ttAdminRecoveryForm');
    const open = byId('adminForgotPassword');
    const close = byId('ttAdminBackToSignIn');
    const message = byId('ttAdminRecoveryMsg');
    if (!turn || !front || !rear || !signInEmail || !resetEmail || !resetForm || !open || !close) return;

    function showRecovery(active, focus = true) {
      (active ? rear : front).inert = false;
      (active ? rear : front).removeAttribute('aria-hidden');
      if (focus) {
        // Move focus to the new face immediately, without popping the mobile keyboard.
        (active ? close : open).focus({preventScroll:true});
      }
      (active ? front : rear).inert = true;
      (active ? front : rear).setAttribute('aria-hidden','true');
      turn.classList.toggle('is-flipped',active);
    }

    open.addEventListener('click', () => {
      if (signInEmail.value && !resetEmail.value) resetEmail.value = signInEmail.value.trim();
      showRecovery(true);
    });
    close.addEventListener('click', () => showRecovery(false));
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape' && turn.classList.contains('is-flipped')) showRecovery(false);
    });
    panel.querySelector('[data-home]')?.addEventListener('click', () => showRecovery(false,false));
    resetForm.addEventListener('submit', async event => {
      event.preventDefault();
      const email = resetEmail.value.trim().toLowerCase();
      if (email !== ADMIN_EMAIL) {
        setMessage(message, 'Introdu emailul de administrator.');
        return;
      }
      const submit = resetForm.querySelector('button[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        await sendRecovery(email, message);
      } catch {
        setMessage(message, 'Nu am putut trimite emailul. Încearcă din nou.');
      } finally {
        submit.disabled = false;
      }
    });
  }

  function injectClientRecovery() {
    const form = byId('clientAuthForm');
    const emailInput = byId('accountEmail');
    const message = byId('accountMsg') || byId('clientAuthMessage');
    if (!form || !emailInput || byId('clientForgotPassword')) return;
    const button = document.createElement('button');
    button.id = 'clientForgotPassword';
    button.type = 'button';
    button.className = 'ghost';
    button.textContent = 'Am uitat parola';
    button.style.marginTop = '10px';
    form.querySelector('button[type="submit"], #accountSubmit, #clientAuthSubmit')?.insertAdjacentElement('afterend', button);
    button.addEventListener('click', () => sendRecovery(emailInput.value.trim().toLowerCase(), message));

    const updateVisibility = () => {
      const loginTab = document.querySelector('[data-auth="login"], [data-auth-mode="login"]');
      if (loginTab) button.hidden = !loginTab.classList.contains('active');
    };
    document.querySelector('.auth-tabs')?.addEventListener('click', () => setTimeout(updateVisibility, 0));
    updateVisibility();
  }

  if (isRecovery) {
    showResetPassword();
  } else {
    bindAdminRecovery();
    injectClientRecovery();
    setTimeout(injectClientRecovery, 250);
  }
})();

// TT Beauty WOW Suite loader
(() => {
  if (!document.querySelector('link[href*="wow-suite.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'wow-suite.css?v=2';
    document.head.appendChild(link);
  }
  if (!document.querySelector('script[src*="wow-suite.js"]')) {
    const script = document.createElement('script');
    script.src = 'wow-suite.js?v=2';
    script.defer = true;
    document.body.appendChild(script);
  }
})();

// Privacy notice — Moldova Law 195/2024
(() => {
  const applyPrivacyNotice = () => {
    const consent = document.querySelector('label.consent span');
    if (consent) consent.innerHTML = 'Am luat cunoștință de <a href="politica-confidentialitate.html" target="_blank" rel="noopener">Politica de confidențialitate</a> și înțeleg că datele necesare programării sunt prelucrate pentru furnizarea serviciului.';
    const welcome = document.querySelector('.welcome .location');
    if (welcome && !document.getElementById('appPrivacyLink')) {
      const a = document.createElement('a');
      a.id = 'appPrivacyLink';
      a.href = 'politica-confidentialitate.html';
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'Politica de confidențialitate';
      a.style.cssText = 'display:inline-block;margin-top:10px;color:var(--gold);font-size:13px';
      welcome.insertAdjacentElement('afterend', a);
    }
  };
  applyPrivacyNotice();
  document.addEventListener('tt-language-change', applyPrivacyNotice);
  setTimeout(applyPrivacyNotice, 250);
})();
