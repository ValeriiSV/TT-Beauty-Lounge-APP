(() => {
  'use strict';
  const zone='Europe/Chisinau';
  const words={
    ro:{title:'Agenda de azi',lead:'Programările și cererile importante, într-un singur loc.',manual:'Programare nouă',calendar:'Vezi calendarul',today:'Confirmate azi',todayHint:'Programări active și finalizate',pending:'Cereri în așteptare',pendingHint:'Necesită verificare',reviews:'Recenzii noi',reviewsHint:'Așteaptă moderarea',next:'Următoarea programare',noNext:'Nu mai sunt programări confirmate pentru astăzi.',schedule:'Programările zilei',showAll:'Toate programările',noToday:'Nu există programări active pentru astăzi.',confirmed:'Confirmată',waiting:'În așteptare',completed:'Finalizată',ready:'Ultima actualizare',loading:'Se încarcă agenda…',unavailable:'Agenda nu a putut fi încărcată.',retry:'Încearcă din nou',goPending:'Vezi cererile',goReviews:'Vezi recenziile',private:'Doar în panoul privat',count:'programări',reviewSingular:'recenzii',day:'Astăzi'},
    ru:{title:'Расписание на сегодня',lead:'Записи и важные заявки в одном месте.',manual:'Новая запись',calendar:'Открыть календарь',today:'Подтверждено сегодня',todayHint:'Активные и завершённые визиты',pending:'Заявки в ожидании',pendingHint:'Требуют проверки',reviews:'Новые отзывы',reviewsHint:'Ожидают модерации',next:'Следующая запись',noNext:'Подтверждённых предстоящих записей сегодня нет.',schedule:'Записи на сегодня',showAll:'Все записи',noToday:'На сегодня нет активных записей.',confirmed:'Подтверждена',waiting:'В ожидании',completed:'Завершена',ready:'Обновлено',loading:'Загружаем расписание…',unavailable:'Не удалось загрузить расписание.',retry:'Повторить',goPending:'Открыть заявки',goReviews:'Открыть отзывы',private:'Только в личном кабинете',count:'записей',reviewSingular:'отзывов',day:'Сегодня'}
  };
  const locale=()=>window.ttI18n?.language==='ru'?'ru':'ro';
  const t=k=>words[locale()][k]||words.ro[k]||k;
  function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])}
  function dayParts(now=new Date()){return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]))}
  function today(now=new Date()){const p=dayParts(now);return p.year+'-'+p.month+'-'+p.day}
  const time=a=>String(a?.preferred_time||'').slice(0,5);
  const validRow=a=>a&&typeof a.preferred_date==='string'&&/^\d{2}:\d{2}$/.test(time(a));
  function derive(items=[],reviews=[],now=new Date()){
    const p=dayParts(now),date=p.year+'-'+p.month+'-'+p.day,clock=p.hour+':'+p.minute;
    const active=a=>a.status==='approved'||a.status==='pending';
    const included=a=>!['cancelled','no_show'].includes(a.visit_status);
    const all=Array.isArray(items)?items.filter(Boolean):[];
    const rows=all.filter(a=>validRow(a)&&a.preferred_date===date&&active(a)&&included(a)).sort((a,b)=>time(a).localeCompare(time(b)));
    const confirmed=rows.filter(a=>a.status==='approved');
    const next=confirmed.find(a=>(a.visit_status||'scheduled')==='scheduled'&&time(a)>=clock)||null;
    return {date,rows,confirmed:confirmed.length,pending:all.filter(a=>a.status==='pending').length,reviews:(Array.isArray(reviews)?reviews:[]).filter(r=>r?.status==='pending').length,next};
  }
  const icons={
    calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h2m4 0h2"/>',
    inbox:'<path d="M4 5h16v12H8l-4 4zM8 9h8m-8 4h5"/>',
    star:'<path d="m12 3 2.8 6 6.6.8-4.8 4.6 1.2 6.6-5.8-3.2-5.8 3.2 1.2-6.6-4.8-4.6 6.6-.8z"/>',
    arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
  };
  const icon=k=>'<svg class="noir-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
  const btn=(view,label,kind='secondary',key='arrow')=>'<button type="button" class="noir-action '+kind+'" data-noir-view="'+view+'">'+icon(key)+'<span>'+esc(label)+'</span></button>';
  const dateLabel=now=>new Intl.DateTimeFormat(locale()==='ru'?'ru-RU':'ro-MD',{timeZone:zone,weekday:'long'}).format(now)+', '+today(now).split('-').reverse().join('.');
  function kpi(iconKey,value,label,hint,view){
    return '<button class="noir-kpi" type="button" data-noir-view="'+view+'"><span class="noir-kpi-top"><span class="noir-iconbox">'+icon(iconKey)+'</span>'+icon('arrow')+'</span><strong class="noir-number">'+esc(value)+'</strong><span class="noir-kpi-label">'+esc(label)+'</span><span class="noir-kpi-hint">'+esc(hint)+'</span></button>';
  }
  function loading(){return '<div class="noir-loading" role="status"><span class="noir-spinner" aria-hidden="true"></span>'+esc(t('loading'))+'</div>'}
  function overview({items=[],reviews=[],ready=false,updatedAt=null,now=new Date()}={}){
    if(!ready)return loading();
    const d=derive(items,reviews,now);
    const stamp=updatedAt instanceof Date&&Number.isFinite(+updatedAt)?new Intl.DateTimeFormat(locale()==='ru'?'ru-RU':'ro-MD',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(updatedAt):'—';
    const next=d.next?'<div class="noir-next-time">'+esc(time(d.next))+'</div><strong class="noir-next-name">'+esc(d.next.name||'—')+'</strong><p>'+esc(d.next.service||'—')+'</p>':'<div class="noir-next-empty">'+icon('clock')+'<p>'+esc(t('noNext'))+'</p></div>';
    const row=a=>{
      const state=a.visit_status==='completed'?'completed':a.status==='approved'?'confirmed':'waiting';
      return '<li class="noir-day-row"><time>'+esc(time(a))+'</time><span class="noir-day-info"><strong>'+esc(a.name||'—')+'</strong><small>'+esc(a.service||'—')+'</small></span><span class="noir-day-status '+state+'">'+esc(t(state))+'</span></li>';
    };
    return '<section class="noir-overview" aria-label="'+esc(t('title'))+'">'+
      '<div class="noir-overview-hero"><div class="noir-intro"><p class="noir-date">'+icon('calendar')+'<span>'+esc(dateLabel(now))+'</span></p><h2>'+esc(t('title'))+'</h2><p class="noir-intro-copy">'+esc(t('lead'))+'</p><div class="noir-quick-actions">'+btn('manual',t('manual'),'primary','plus')+btn('calendar',t('calendar'))+'</div></div><aside class="noir-next"><span class="noir-next-head">'+icon('clock')+esc(t('next'))+'</span>'+next+'</aside></div>'+
      '<div class="noir-kpi-grid">'+kpi('calendar',d.confirmed,t('today'),t('todayHint'),'calendar')+kpi('inbox',d.pending,t('pending'),t('pendingHint'),'pending')+kpi('star',d.reviews,t('reviews'),t('reviewsHint'),'reviews')+'</div>'+
      '<div class="noir-day"><div class="noir-day-head"><div><h3>'+esc(t('schedule'))+'</h3><p>'+esc(d.rows.length)+' '+esc(t('count'))+'</p></div>'+btn('calendar',t('showAll'))+'</div>'+
      (d.rows.length?'<ul class="noir-day-list">'+d.rows.slice(0,6).map(row).join('')+'</ul>':'<div class="noir-empty">'+icon('calendar')+'<p>'+esc(t('noToday'))+'</p>'+btn('manual',t('manual'),'secondary','plus')+'</div>')+'</div>'+
      '<p class="noir-freshness">'+esc(t('ready'))+' '+esc(stamp)+' · '+esc(t('private'))+'</p></section>';
  }
  const unavailable=()=>'<div class="noir-loading noir-unavailable" role="status">'+esc(t('unavailable'))+'<button type="button" class="noir-action secondary" data-noir-retry>'+esc(t('retry'))+'</button></div>';
  window.TTAdminNoir={overview,derive,today,loading,unavailable};
  // Keep the selected item accessible in the horizontally scrolling mobile rail.
  const nav=document.querySelector('#adminApp .admin-nav');
  if(nav){function sync(){const active=nav.querySelector('button.active');nav.querySelectorAll('button').forEach(b=>b===active?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));if(active&&innerWidth<900){const n=nav.getBoundingClientRect(),a=active.getBoundingClientRect();if(a.left<n.left||a.right>n.right)nav.scrollLeft+=a.left-n.left-12;}}new MutationObserver(sync).observe(nav,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});sync()}
})();
