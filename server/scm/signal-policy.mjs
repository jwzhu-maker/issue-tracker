// A site operator can withhold either permission independently. A connection
// always starts with neither permission, including upgrades from Phase 1.
export const kinds=['reviews','checks'];
export function siteSignals(env){
  const selected=env.SCM_SIGNALS?.split(',').map(s=>s.trim());
  return kinds.filter(kind=>!selected||selected.includes(kind));
}
export function enabledSignals(env,row){
  return row?.id?siteSignals(env).filter(kind=>row[kind]===1):[];
}
export function sourceHash(value){
  return typeof value==='string'&&/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)?value.toLowerCase():null;
}

// Only expose summaries to the existing authorized issue reader. On errors do
// not present the last successful run as the outcome of a retry or a new push.
export function publicSignals(env,row,now){
  const visible={};
  // Open PRs refresh every 15 minutes, closed PRs every 12 hours. Age
  // closed summaries with their base snapshots unless a refresh fails first.
  const maximumAge=row.active?3600000:86400000;
  for(const kind of siteSignals(env)){
    if(!row[kind])continue;
    const slot=row[kind+'Data']?JSON.parse(row[kind+'Data']):null;
    if(!slot){
      visible[kind]={state:'pending'};
      continue;
    }
    const {source,verified,error,summary}=slot;
    const result={source,verified};
    if(!source||error==='access'||error==='unsupported'||error==='incomplete'){
      visible[kind]={...result,state:'unavailable'};
    }else if(!summary){
      visible[kind]={...result,state:error?'unavailable':'pending'};
    }else if(error||!verified||now-verified>maximumAge){
      visible[kind]={...result,state:'stale'};
    }else visible[kind]={...result,...JSON.parse(summary)};
  }
  return Object.keys(visible).length?{signals:visible}:{};
}
