import {archiveFormats,bindArchive} from './archive-previews.js';
import {audioFormats,bindAudio} from './audio-previews.js';
import {renderInWorker} from './preview-worker.js';
import {streamCopy,videoFormats,videoPreview} from './video-previews.js';
import {MiB,maxVideoMiB} from './upload-limits.js';

// Only render page one. Keep the raster small enough to share with the zoom viewer.
async function firstPage(bytes,signal){
  const {loadPdf}=await import('./knowledge-import.js');
  if(signal.aborted)return null;
  const task=await loadPdf(bytes,{disableFontFace:false,maxImageSize:16_000_000});
  try{
    const pdf=await task.promise;
    if(signal.aborted)return null;
    const page=await pdf.getPage(1);
    if(signal.aborted)return null;
    const {width,height}=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:1280/Math.max(width,height)});
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);
    canvas.height=Math.ceil(viewport.height);
    const render=page.render({canvas,viewport});
    const cancel=()=>render.cancel();
    signal.addEventListener('abort',cancel,{once:true});
    try{await render.promise;}
    finally{signal.removeEventListener('abort',cancel);}
    return snapshot(canvas);
  }finally{await task.destroy();}
}

function snapshot(canvas){
  const image=document.createElement('img');
  image.alt='';
  image.src=canvas.toDataURL('image/jpeg',.9);
  return image;
}

async function firstSlide(bytes,signal){
  const result=await renderInWorker('./powerpoint-worker.js',bytes,signal);
  if(!result||signal.aborted)return null;

  // Decode SVG only as an image. Never insert presentation markup into the page.
  const {svg,width,height}=result;
  if(!(width>0&&height>0))return null;
  const scale=1280/Math.max(width,height);
  if(!Number.isFinite(scale)||width*scale<1||height*scale<1)return null;
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(width*scale);
  canvas.height=Math.round(height*scale);
  const context=canvas.getContext('2d');
  context.fillStyle='white';
  context.fillRect(0,0,canvas.width,canvas.height);
  const image=document.createElement('img');
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await image.decode();
  context.drawImage(image,0,0,canvas.width,canvas.height);
  return snapshot(canvas);
}

async function excerpt(bytes,format){
  const {officePreview}=await import('./knowledge-import.js');
  const data=await officePreview(bytes,format);
  if(!data)return null;
  const content=document.createElement('span');
  content.className='document-excerpt';
  const line=text=>{
    const item=document.createElement('span');
    item.dir='auto';
    item.textContent=text;
    content.append(item);
    return item;
  };
  if(data.paragraphs){
    for(const paragraph of data.paragraphs)line(paragraph);
  }else{
    line(data.title);
    const width=Math.max(...data.rows.map(row=>row.length));
    for(const row of data.rows){
      const cells=line('');
      cells.className='document-row';
      for(let i=0;i<width;i++){
        const cell=document.createElement('span');
        cell.textContent=row[i]??'';
        cells.append(cell);
      }
    }
  }
  return content;
}

export const previewImageFormats=['gif','svg','ico','avif','tif','tiff','heic','heif'];

// Keep SVG in an isolated image context. Only the rasterized pixels reach
// the page and viewer, never the uploaded markup or a navigable SVG blob.
async function stillPreview(bytes,format,signal){
  let source,width,height,orientation=1;
  if(['tif','tiff','heic','heif'].includes(format)){
    const result=await renderInWorker('./image-worker.js',bytes,signal);
    if(!result||signal.aborted)return null;
    ({width,height,orientation=1}=result);
    source=await createImageBitmap(new ImageData(result.data,width,height));
  }else{
    source=document.createElement('img');
    if(format==='svg'){
      source.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new TextDecoder().decode(bytes));
      await source.decode();
    }else{
      const type=format==='ico'?'image/x-icon':'image/avif';
      const url=URL.createObjectURL(new Blob([bytes],{type}));
      try{
        source.src=url;
        await source.decode();
      }finally{URL.revokeObjectURL(url);}
    }
    width=source.naturalWidth;
    height=source.naturalHeight;
  }

  const canvas=document.createElement('canvas');
  try{
    if(signal.aborted||!width||!height)return null;
    const scale=Math.min(format==='svg'?Infinity:1,1600/Math.max(width,height));
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    canvas.width=orientation>=5?h:w;
    canvas.height=orientation>=5?w:h;
    const context=canvas.getContext('2d');
    // TIFF orientation includes mirrored scans and quarter turns.
    const transforms=[null,null,[-1,0,0,1,w,0],[-1,0,0,-1,w,h],[1,0,0,-1,0,h],
      [0,1,1,0,0,0],[0,1,-1,0,h,0],[0,-1,-1,0,h,w],[0,-1,1,0,0,w]];
    if(transforms[orientation])context.transform(...transforms[orientation]);
    context.drawImage(source,0,0,w,h);
  }finally{source.close?.();}
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob||signal.aborted)return null;
  const image=document.createElement('img');
  image.alt='';
  const url=URL.createObjectURL(blob);
  signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
  image.src=url;
  return image;
}

// Existing GIFs are served as generic downloads. Retain the original frames
// and timing, and only give the image decoder bytes with a valid GIF header.
async function gifPreview(bytes,signal){
  if(bytes.length<13||!/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0,6))))return null;
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const width=header.getUint16(6,true),height=header.getUint16(8,true);
  if(!width||!height||width*height>8_500_000)return null;

  const image=document.createElement('img');
  image.alt='';
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/gif'}));
  const release=()=>URL.revokeObjectURL(url);
  try{
    image.src=url;
    await image.decode();
    if(signal.aborted){release();return null;}
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
      // Show a still in both cards. Opening the viewer explicitly plays the GIF.
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,368/width,220/height);
      canvas.width=Math.max(1,Math.round(width*scale));
      canvas.height=Math.max(1,Math.round(height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      image.src=canvas.toDataURL();
      image.dataset.original=url;
    }
    signal.addEventListener('abort',release,{once:true});
    return image;
  }catch(error){
    release();
    throw error;
  }
}

async function preview(card,file,signal){
  // Demo uploads already live in this tab. For saved files use the very same
  // account- and workspace-scoped URL as the original download.
  const limit=(file.type?.startsWith('video/')?maxVideoMiB:5)*MiB;
  let source=file.blob;
  if(!source){
    source=await fetch(card.querySelector('a').href,{signal,mode:'same-origin'});
    if(!source.ok || Number(source.headers.get('Content-Length'))>limit)return null;
  }
  const bytes=new Uint8Array(await source.arrayBuffer());
  if(!bytes.length||bytes.length>limit||signal.aborted)return null;
  const format=card.dataset.format;
  if(archiveFormats.includes(format))return renderInWorker('./archive-worker.js',bytes,signal,{message:{bytes,format}});
  if(audioFormats.includes(format))return bytes;
  if(videoFormats.includes(format))return videoPreview(bytes,format,signal);
  if(format==='gif')return gifPreview(bytes,signal);
  if(previewImageFormats.includes(format))return stillPreview(bytes,format,signal);
  if(format==='ppt'||format==='pptx')return firstSlide(bytes,signal);
  return format==='pdf'?firstPage(bytes,signal):excerpt(bytes,format);
}

export function copyHistoryCard(card,link){
  let group=link.parentElement.querySelector('.history-documents');
  if(!group){
    group=document.createElement('div');
    group.className='history-documents';
    link.after(group);
  }
  const video=card.querySelector('video');
  const copy=video?streamCopy(card,video):card.cloneNode(true);
  // A stream can fail after history has already shown its play button.
  const previous=Array.from(group.children).find(item=>item.dataset.fileId===card.dataset.fileId);
  if(previous){
    const focused=previous===document.activeElement;
    previous.replaceWith(copy);
    if(focused)copy.querySelector('a')?.focus({preventScroll:true});
  }else group.append(copy);
  return copy;
}

// Both copies share one download and one render. A long issue can have many
// uploads, so process only visible documents, one at a time, until dismissal.
export function bindDocumentPreviews(details,files,cards=details.querySelectorAll('[data-issue-files] .document-card, [data-issue-files] .attachment-preview')){
  if(!cards.length)return;
  const controller=new AbortController();
  const {signal}=controller;
  const originals=new Map(files.map(file=>[String(file.id),file]));
  const links=new Map(Array.from(details.querySelectorAll('.history-attachments'),link=>[link.dataset.eventVersion,link]));
  const copies=new Map();
  // A clip needing local conversion must not delay unrelated documents.
  const documents=new Set(),videos=new Set();
  const queue=card=>videoFormats.includes(card.dataset.format)?videos:documents;
  const running=new Set();
  async function drain(pending){
    if(running.has(pending))return;
    running.add(pending);
    while(pending.size&&!signal.aborted){
      const first=pending.values().next().value;
      const job=copies.get(first.dataset.fileId);
      for(const card of job){
        pending.delete(card);
        observer?.unobserve(card);
      }
      const file=originals.get(first.dataset.fileId);
      const content=await preview(first,file,signal).catch(()=>null);
      if(signal.aborted)return;
      if(audioFormats.includes(first.dataset.format)){
        bindAudio(job,content,signal);
        continue;
      }
      for(const card of job){
        const button=card.querySelector('button');
        if(!content){button.remove();continue;}
        if(archiveFormats.includes(first.dataset.format)){
          bindArchive(button,content);
          continue;
        }
        button.replaceChildren(content.cloneNode(true));
        button.disabled=false;
      }
    }
    running.delete(pending);
  }
  const observer=window.IntersectionObserver&&new window.IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting)queue(target).add(target);
      else queue(target).delete(target);
    }
    void drain(documents);
    void drain(videos);
  });
  for(const card of cards){
    if(card.classList.contains('attachment-preview')&&!card.querySelector('video'))continue;
    const job=[card];
    const link=links.get(card.dataset.eventVersion);
    if(link)job.push(copyHistoryCard(card,link));
    // Download-only cards belong in history too, but need no network request.
    if(!card.querySelector('button,audio'))continue;
    // A Knowledge attachment may appear more than once in the same Markdown.
    const previous=copies.get(card.dataset.fileId);
    if(previous)previous.push(...job);
    else copies.set(card.dataset.fileId,job);
    for(const item of job){
      if(observer)observer.observe(item);
      else queue(item).add(item);
    }
  }
  if(!observer){void drain(documents);void drain(videos);}
  return ()=>{observer?.disconnect();controller.abort();};
}
