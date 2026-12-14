(() => {
  const controls = new WeakMap();
  const format = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? m.slice(1).reverse().join('.') : '';
  };
  function parse(text) {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text.trim());
    if (!m || m[3] === '0000') return '';
    const iso = m.slice(1).reverse().join('-');
    const day = new Date(iso + 'T12:00:00Z');
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === iso ? iso : '';
  }
  function attach(native) {
    if (!native || controls.has(native)) return;
    const container = document.createElement('span');
    container.className = 'tt-date-field';
    const input = document.createElement('input');
    input.type = 'text';
    input.id = native.id + '-text';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.placeholder = 'ZZ.LL.AAAA';
    input.required = native.required;
    input.setAttribute('aria-label', 'Data (zi.lună.an)');
    native.required = false;
    for (const label of native.labels) {
      if (label.htmlFor === native.id) label.htmlFor = input.id;
    }
    const picker = document.createElement('span');
    picker.className = 'tt-date-picker';
    picker.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v5m8-5v5"/></svg>';
    native.setAttribute('aria-label', 'Alege data din calendar');
    native.before(container);
    container.append(input, picker);
    picker.append(native);
    controls.set(native, input);
    function validate() {
      const iso = parse(input.value);
      const rangeOK = !!iso && (!native.min || iso >= native.min) && (!native.max || iso <= native.max);
      let error = '';
      if (input.value.trim() && !rangeOK) {
        const ru = document.documentElement.lang === 'ru';
        error = ru
          ? (iso ? 'Выберите дату в допустимом диапазоне.' : 'Введите корректную дату: ДД.ММ.ГГГГ.')
          : (iso ? 'Alege o dată din intervalul permis.' : 'Introdu o dată validă în formatul ZZ.LL.AAAA.');
      }
      input.setCustomValidity(error);
      return rangeOK ? iso : '';
    }
    let fromText = false;
    function fromNative() {
      input.value = format(native.value);
      validate();
    }
    input.addEventListener('input', () => {
      const raw = input.value;
      // Numeric iPhone keyboards do not always offer a dot.
      if (/^(?:\d{2}\.?\d{2}\.?\d{0,4}|\d{2}\.?\d?|\d?)$/.test(raw)) {
        const digits = raw.replace(/\D/g, '');
        if (digits.length > 2 && !raw.includes('.') || digits.length > 4 && raw.split('.').length < 3) {
          input.value = [digits.slice(0,2), digits.slice(2,4), digits.slice(4)].filter(Boolean).join('.');
        }
      }
      const iso = validate();
      if (native.value === iso) return;
      // Do not clear a partially typed value in the native change handler.
      native.value = iso;
      fromText = true;
      try { native.dispatchEvent(new Event('change', {bubbles:true})); }
      finally { fromText = false; }
    });
    input.addEventListener('change', e => e.stopPropagation());
    native.addEventListener('input', fromNative);
    native.addEventListener('change', () => { if (!fromText) fromNative(); });
    native.form?.addEventListener('reset', () => queueMicrotask(fromNative));
    fromNative();
  }
  function set(native, iso) {
    native.value = iso;
    const input = controls.get(native);
    if (input) {
      input.value = format(native.value);
      input.setCustomValidity('');
    }
  }
  function report(native) { return controls.get(native)?.reportValidity() ?? native.reportValidity(); }
  function hydrate(root) {
    if (root.matches?.('input[data-tt-date]')) attach(root);
    root.querySelectorAll?.('input[data-tt-date]').forEach(attach);
  }
  window.ttBookingDate = {format, parse, attach, set, report};
  hydrate(document);
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) hydrate(node);
  }).observe(document.body,{childList:true,subtree:true});
})();
