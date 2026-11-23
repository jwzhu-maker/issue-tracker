// Each visible tab measures idle time. Tabs sharing a login also share its acknowledgements.
export function scheduleHealthReminder({accountId,sessionExpires,canShow,readReport,show,updateDeadline}){
  const issueKey='project-health-seen:'+accountId, deadlineKey='project-deadline-seen:'+accountId;
  const memory=new Map();
  function seen(key,value){
    if(memory.get(key)===value)return true;
    try {return sessionExpires!=null && window.localStorage.getItem(key)===value;}
    catch {return false;}
  }
  function remember(key,value){
    memory.set(key,value);
    try {if(sessionExpires!=null)window.localStorage.setItem(key,value);} catch { /* Storage is optional. */ }
  }
  const login=String(sessionExpires);
  const milestone=notice=>[login,notice.deadline,notice.days].join('/');
  let timer, revision=0, stopped=false, checkedIssues=false, nextCheck=0;
  const activity=['pointerdown','pointermove','keydown','input','wheel','touchstart','touchmove','scroll','click'];
  function stop(){
    stopped=true;
    revision++;
    window.clearTimeout(timer);
    for(const event of activity)document.removeEventListener(event,schedule,true);
    document.removeEventListener('visibilitychange',schedule);
    window.removeEventListener('focus',schedule);
  }
  function deferCheck(){
    // Deadlines can change during a login. Only check the date after the first full report.
    const now=Date.now(), nextDay=(Math.floor(now/86400000)+1)*86400000;
    nextCheck=Math.min(nextDay,now+15*60000);
    schedule();
  }
  function acknowledge(report){
    remember(issueKey,login);
    if(report.deadlineNotice)remember(deadlineKey,milestone(report.deadlineNotice));
    deferCheck();
  }
  function schedule(){
    const current=++revision;
    window.clearTimeout(timer);
    if(stopped||document.hidden)return;
    timer=window.setTimeout(async()=>{
      if(!document.hasFocus()||!canShow()){schedule();return;}
      const isCurrent=()=>!stopped && revision===current && !document.hidden && document.hasFocus() && canShow();
      try {
        const deadlineOnly=checkedIssues||seen(issueKey,login);
        const report=await readReport(isCurrent,deadlineOnly);
        if(isCurrent()){
          checkedIssues=true;
          const notice=report.deadlineNotice;
          updateDeadline(notice);
          const due=notice && !seen(deadlineKey,milestone(notice));
          const issues=!deadlineOnly && !seen(issueKey,login) && report.items?.length>0;
          if(due||issues){
            show(due?notice:null,issues);
            acknowledge(report);
          }else deferCheck();
          return;
        }
      } catch { /* Retry after another idle period. */ }
      if(revision===current)schedule();
    },Math.max(120000,nextCheck-Date.now()));
  }
  for(const event of activity)document.addEventListener(event,schedule,{capture:true,passive:true});
  document.addEventListener('visibilitychange',schedule);
  window.addEventListener('focus',schedule);
  schedule();
  return {stop,acknowledge,recheck(){nextCheck=0;schedule();}};
}
