(()=>{
  const config=window.visualReportAcceptance;
  if(!config)return;
  const results=document.getElementById('results');if(!results)return;
  const style=document.createElement('style');style.textContent=`.report-acceptance{padding:14px 23px;border-top:1px solid var(--line);background:#f8fbf8;display:flex;align-items:center;justify-content:space-between;gap:16px}.report-acceptance p{margin:0;font-size:12px;line-height:1.7;color:var(--muted);max-width:760px}.report-acceptance button{background:var(--green);border:1px solid var(--green);color:white;border-radius:7px;padding:10px 14px;white-space:nowrap}.report-acceptance button:disabled{cursor:default;background:#edf2ee;border-color:#dce5de;color:#73877a}.report-baseline-date{font-size:12px;line-height:1.7;color:var(--muted);margin:0 0 18px}.report-acceptance-error{color:#ad4e35!important}@media(max-width:720px){.report-acceptance{align-items:stretch;flex-direction:column;padding:12px}.report-acceptance button{align-self:flex-start}.card-title h3{overflow-wrap:anywhere}.card-title{min-width:0}}`;document.head.append(style);
  const meta=document.createElement('p');meta.className='report-baseline-date';meta.setAttribute('aria-live','polite');document.getElementById('run-info').after(meta);
  const date=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК';
  let data=null,loading=false,pendingPage=null,error='';
  async function api(url,body){const response=await fetch(url,{method:body?'POST':'GET',headers:{'X-Visual-Token':config.token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const value=await response.json();if(!response.ok)throw Error(value.error||'Не удалось сохранить изменения.');return value;}
  function render(){
    if(data?.baselineUpdatedAt)meta.textContent='Последнее обновление эталона: '+date(data.baselineUpdatedAt);
    else if(error)meta.textContent=error;
    for(const card of results.querySelectorAll('.test-card')){
      const url=card.querySelector('h3')?.textContent;
      const page=data?.pages.find(page=>page.url===url);
      let panel=card.querySelector('.report-acceptance');
      if(!page){panel?.remove();continue;}
      if(!panel){panel=document.createElement('div');panel.className='report-acceptance';const text=document.createElement('p');text.setAttribute('aria-live','polite');const button=document.createElement('button');button.type='button';button.dataset.acceptPage=url;button.onclick=()=>accept(url);panel.append(text,button);card.querySelector('.card-head').after(panel);}
      const text=panel.querySelector('p'),button=panel.querySelector('button');
      button.disabled=!page.available||!!pendingPage||data.busy;
      button.textContent=page.accepted?'Изменения приняты':pendingPage===url?'Сохраняем…':'Принять изменения';
      text.classList.toggle('report-acceptance-error',!!error);
      text.textContent=error||(page.accepted?'Принято в эталон: '+date(page.acceptedAt)+'. Обе версии страницы сохранены.':page.reason||(data.busy?'Дождитесь завершения текущей проверки.':'Обновит эталон только этой страницы для компьютера и телефона снимками из этой проверки.'));
    }
  }
  async function refresh(){if(loading||pendingPage)return;loading=true;try{data=await api('/api/changes?url='+encodeURIComponent(config.siteUrl)+'&run='+encodeURIComponent(config.run));error='';render();}catch(e){error=e.message;render();}finally{loading=false;}}
  async function accept(url){
    if(pendingPage)return;pendingPage=url;error='';render();
    try{const value=await api('/api/accept',{url:config.siteUrl,run:config.run,pageUrl:url});data=value.changes;}
    catch(e){error=e.message;}
    finally{pendingPage=null;render();}
  }
  // Filters rebuild result cards. Observe only that container, not our own controls.
  new MutationObserver(render).observe(results,{childList:true});
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  setInterval(()=>{if(!document.hidden)refresh()},5000);
  refresh();
})();
