import {renderInWorker} from './preview-worker.js';

const types={
  mov:'video/quicktime',m4v:'video/mp4',mp4:'video/mp4','3gp':'video/3gpp',
  mkv:'video/x-matroska',webm:'video/webm',avi:'video/x-msvideo',
  wmv:'video/x-ms-wmv',flv:'video/x-flv',ogv:'video/ogg',mpg:'video/mpeg',mpeg:'video/mpeg',
};
export const videoFormats=Object.keys(types);

function containerOf(bytes){
  const signature=String.fromCharCode(...bytes.subarray(0,12));
  if(signature.startsWith('RIFF')&&signature.endsWith('AVI '))return 'avi';
  if(['ftyp','moov','mdat','wide','free'].includes(signature.slice(4,8)))return 'mov';
  if(signature.startsWith('\x1a\x45\xdf\xa3'))return 'matroska';
  if(signature.startsWith('\x30\x26\xb2\x75'))return 'asf';
  if(signature.startsWith('FLV'))return 'flv';
  if(signature.startsWith('OggS'))return 'ogg';
  if(signature.startsWith('\x00\x00\x01\xba'))return 'mpeg';
  return null;
}

function poster(video){
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,440/video.videoWidth,320/video.videoHeight);
  canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
  canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.85);
}

// Mirror a streamed MP4/WebM frame without starting another stream in history.
export function streamCopy(button,video){
  const copy=button.cloneNode(false);
  const frame=document.createElement('span');
  frame.className='video-frame';
  frame.dataset.video=video.src;
  const image=document.createElement('img');
  image.alt='';
  copy.append(frame,button.querySelector('[data-no-i18n]').cloneNode(true));
  function showFrame(){
    if(!video.videoWidth)return;
    try{image.src=poster(video);frame.replaceChildren(image);}catch{/* Keep the play icon. */}
  }
  if(video.poster){image.src=video.poster;frame.append(image);}
  else if(video.readyState>=2)showFrame();
  else video.addEventListener('loadeddata',showFrame,{once:true});
  return copy;
}

async function playable(blob,signal){
  const url=URL.createObjectURL(blob);
  const release=()=>URL.revokeObjectURL(url);
  const video=document.createElement('video');
  video.muted=true;
  video.playsInline=true;
  video.preload='auto';
  const image=await new Promise(resolve=>{
    function finish(value){
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      video.onerror=video.onloadeddata=null;
      video.removeAttribute('src');
      resolve(value);
    }
    const stop=()=>finish(null);
    const timer=setTimeout(stop,5000);
    signal.addEventListener('abort',stop,{once:true});
    video.onerror=stop;
    video.onloadeddata=()=>{
      if(!video.videoWidth||!video.videoHeight)return stop();
      const frame=document.createElement('img');
      frame.alt='';
      frame.dataset.video=url;
      try{frame.src=poster(video);finish(frame);}catch{stop();}
    };
    video.src=url;
  });
  if(!image||signal.aborted){release();return null;}
  signal.addEventListener('abort',release,{once:true});
  return image;
}

export async function videoPreview(bytes,format,signal){
  const container=containerOf(bytes);
  if(!container)return null;
  const native=await playable(new Blob([bytes],{type:types[format]}),signal);
  if(native||signal.aborted)return native;
  const preview=await renderInWorker('./video-worker.js',bytes,signal,{message:{bytes,container},timeout:45000});
  if(!preview?.length||signal.aborted)return null;
  const frame=await playable(new Blob([preview],{type:'video/mp4'}),signal);
  if(frame)frame.dataset.converted='true';
  return frame;
}
