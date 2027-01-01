// Stop a slow decoder from blocking the rest of the preview queue.
export function renderInWorker(path,bytes,signal,{message=bytes,timeout=15000}={}){
  const worker=new window.Worker(new URL(path,import.meta.url),{type:'module'});
  return new Promise(resolve=>{
    function finish(value){
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      worker.terminate();
      resolve(value);
    }
    const stop=()=>finish(null);
    const timer=setTimeout(stop,timeout);
    signal.addEventListener('abort',stop,{once:true});
    worker.onerror=stop;
    worker.onmessage=event=>finish(event.data);
    try{worker.postMessage(message,[bytes.buffer]);}
    catch{stop();}
  });
}
