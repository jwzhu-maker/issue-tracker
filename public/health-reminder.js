// Each visible tab measures idle time. Tabs sharing a login also share its dismissal.
export function scheduleHealthReminder({accountId, sessionExpires, canShow, readReport, show}) {
  const key='project-health-seen:'+accountId;
  const seen=()=>{
    try {return sessionExpires!=null && window.localStorage.getItem(key)===String(sessionExpires);}
    catch {return false;}
  };
  let timer, revision=0, stopped=false;
  const activity=['pointerdown','pointermove','keydown','input','wheel','touchstart','touchmove','scroll','click'];
  function stop(){
    stopped=true;
    revision++;
    window.clearTimeout(timer);
    for(const event of activity)document.removeEventListener(event,schedule,true);
    document.removeEventListener('visibilitychange',schedule);
    window.removeEventListener('focus',schedule);
  }
  function acknowledge(){
    if(sessionExpires!=null){
      try {window.localStorage.setItem(key,String(sessionExpires));} catch { /* Storage is optional. */ }
    }
    stop();
  }
  function schedule(){
    const current=++revision;
    window.clearTimeout(timer);
    if(stopped||document.hidden)return;
    timer=window.setTimeout(async()=>{
      if(seen()){stop();return;}
      if(!document.hasFocus()||!canShow()){schedule();return;}
      const isCurrent=()=>!stopped && revision===current && !document.hidden && document.hasFocus() && canShow();
      try {
        const report=await readReport(isCurrent);
        if(isCurrent()){
          if(!seen() && report.items.length){show();acknowledge();}
          else stop();
          return;
        }
      } catch { /* Retry after another idle period. */ }
      if(revision===current)schedule();
    },120000);
  }
  if(!seen()){
    for(const event of activity)document.addEventListener(event,schedule,{capture:true,passive:true});
    document.addEventListener('visibilitychange',schedule);
    window.addEventListener('focus',schedule);
    schedule();
  }
  return {stop,acknowledge};
}
