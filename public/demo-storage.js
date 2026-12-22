import {cleanDemo, newDemo} from './demo.js';

// Keep the whole private sandbox, including File objects, in a single atomic record.
// It has no correspondence to a signed-in account, a project code or a server session.
function openDatabase(){
  return new Promise((resolve,reject)=>{
    const request=window.indexedDB.open('issue-tracker-demo',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('demo');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

function transaction(db,edit){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('demo','readwrite');
    const store=tx.objectStore('demo');
    const request=store.get('workspace');
    let result;
    request.onsuccess=()=>{
      try{
        result=edit(request.result);
        if(result.write)store.put(result.state,'workspace');
      }catch(error){
        tx.abort();reject(error);
      }
    };
    tx.onabort=()=>reject(tx.error);
    tx.oncomplete=()=>resolve(result);
  });
}

export async function openDemo(){
  let db, state=newDemo();
  async function run(change){
    function edit(saved){
      // Read and modify the latest value in one transaction, even with two tabs open.
      const next=saved??structuredClone(state);
      // A reset starts over at the original issue and member numbers. An old tab must
      // never apply its draft to a different report that now has the same ID and version.
      if(change && next.generation!==state.generation)
        throw Object.assign(Error('The demo was reset in another tab.'),{status:409});
      const revision=next.revision;
      const cleaned=cleanDemo(next,Date.now());
      const value=change?.(next);
      const write=cleaned||Boolean(change);
      if(write)next.revision=revision+1;
      return {state:next,write,value};
    }
    try{
      const result=db?await transaction(db,edit):edit();
      state=result.state;
      return result.value;
    }catch(error){
      if(error instanceof Error && error.name==='Error')throw error;
      // The browser closed the connection (site data cleared, or a newer version in another tab).
      // Keep working in memory until reload instead of failing every save.
      if(db && error?.name==='InvalidStateError'){detach();return run(change);}
      throw Error('Could not save the demo. Check browser storage and try again.');
    }
  }
  function detach(){
    try{db?.close();}catch{ /* Already closed. */ }
    db=null;
  }
  try{
    db=await openDatabase();
    db.onversionchange=detach;
    db.onclose=()=>{db=null;};
    await run();
  }catch{
    // Some embedded or private browsing modes disallow IndexedDB. Tell the visitor before edits.
    db?.close();db=null;
  }
  return {
    get state(){return state;},
    get persistent(){return Boolean(db);},run,
    close(){db?.close();},
  };
}
