// A tab keeps only a workspace member ID. A browser login is always an HttpOnly
// cookie, including when the tab is restored or storage is unavailable.
const validId=id=>Number.isSafeInteger(id) && id>0;
const key=workspace=>'tracker:account:'+workspace;
const signedOut='signed-out';
const publicRoute=/^\/api\/v2\/(?:browser|login|register|admin\/(?:setup|recover)|password-reset|reporter-verification|workspace-signup|sample)(?:\/|\?|$)/;

export function tabAccounts(workspace,onLogout){
  const url=new URL(location.href);
  const fresh=url.searchParams.get('account')==='new';
  const history=window.history;
  const saved=history.state?.trackerAccount;
  let selected=saved?.workspace===workspace?saved.id:null, stored=null;
  if(saved?.workspace!==workspace){
    try {stored=window.sessionStorage.getItem(key(workspace));selected=Number(stored);} catch { /* Use this history entry. */ }
  }
  let id=!fresh && validId(selected)?selected:null;
  let enabled=Boolean(id), choices=[];
  // A tab the user signed out of stays signed out, also when it opens a new link, instead of
  // quietly taking over another account's login.
  let newLogin=fresh || (!id && ((saved?.workspace===workspace && saved.id===null) || stored===signedOut));
  // A choice read from session storage may be older than the one saved under the current code.
  let unchecked=!fresh && saved?.workspace!==workspace;
  let channel;
  try {
    channel=new window.BroadcastChannel('tracker:logout');
    channel.onmessage=event=>{
      if(!enabled)return;
      if(id && (event.data===id || event.data==='browser'))onLogout();
      else if(!id && choices.length){
        const remaining=choices.filter(account=>event.data!=='browser' && account.id!==event.data);
        if(remaining.length===choices.length)return;
        choices=remaining;
        onLogout(true);
      }
    };
  } catch { /* Requests still check the server session on every browser. */ }

  function remember(code,value){
    if(!enabled)return;
    if(value!==null && !validId(value))throw Error('Your account changed. Sign in again.');
    id=value;
    choices=[];
    newLogin=id===null;
    // Keep the pin under the code this tab opened with as well as the canonical code, so a fresh
    // visit through either one (for example `/`, which opens through the permanent 'uat' alias)
    // finds the same account instead of falling back to discovery.
    try {
      for(const name of new Set([workspace,code])){
        window.sessionStorage.setItem(key(name),id?String(id):signedOut);
      }
    } catch { /* The history entry also survives reloads. */ }
    const current=new URL(location.href);
    current.searchParams.delete('account');
    history.replaceState({...history.state,trackerAccount:{workspace:code,id}},'',current);
  }

  // Several codes can open one project: `/` uses the permanent 'uat' alias, and a renamed project
  // keeps its old codes. A page saves its choice under the code it opened with and the current one,
  // so when the server names the current code, the choice saved there is this tab's latest.
  // Returns true when it differs, so the caller reads the session again with it.
  function useLatest(code){
    const check=unchecked && code!==workspace;
    unchecked=false;
    if(!check)return false;
    let latest=null;
    try {latest=window.sessionStorage.getItem(key(code));} catch { /* Keep the current choice. */ }
    const pinned=validId(Number(latest))?Number(latest):null;
    if(pinned?pinned===id:(latest!==signedOut || newLogin))return false;
    id=pinned;
    newLogin=!pinned;
    enabled=enabled || Boolean(pinned);
    return true;
  }

  return {
    get enabled(){return enabled;},
    get id(){return id;},
    get choices(){return choices;},
    get newLogin(){return newLogin;},
    // Only an unpinned tab may automatically use a sole existing login.
    discoveryHeaders:()=>id?{}:{'X-Tracker-Accounts':newLogin?'new':'auto'},
    path(path){
      if(!enabled || !path.startsWith('/api/v2/') || publicRoute.test(path))return path;
      if(!id){
        if(/^\/api\/v2\/session(?:\?|$)/.test(path))return path;
        throw Error('Sign in to access the testing workspace.');
      }
      return '/api/v2/as/'+id+'/'+path.slice('/api/v2/'.length);
    },
    accept(session,code){
      if(session.user && (newLogin || (id && session.user.id!==id)))throw Error('Your account changed. Sign in again.');
      if(Array.isArray(session.browserAccounts)){
        enabled=true;
        choices=session.browserAccounts;
      }
      if(session.user)remember(code,session.user.id);
    },
    remember,
    useLatest,
    selectWorkspace(code,memberId){
      // Pin only the destination. Back must restore the current tab account.
      try { window.sessionStorage.setItem(key(code),String(memberId)); }
      catch { /* With storage disabled, the destination uses account discovery. */ }
    },
    signOut(code,all=false){
      if(!enabled)return;
      channel?.postMessage(all?'browser':id);
      remember(code,null);
    },
    // Tell other tabs that an account's sessions ended elsewhere, for example by a password reset.
    ended(code,account){
      if(!validId(account))return;
      channel?.postMessage(account);
      if(enabled && id===account)remember(code,null);
    }
  };
}
