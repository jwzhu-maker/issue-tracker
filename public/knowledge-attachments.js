import {attachmentNames} from './attachment-names.js';
import {clipboardFiles,selectionError} from './attachments.js';
import {appleKeyboard} from './shortcuts.js';
import {fileRefs,mediaType} from './knowledge-media.js';
import {newPageId,trackerLink} from './knowledge-model.js';
import {batchMiB} from './upload-limits.js';
import {ic} from './visuals.js';
import {t,tf} from './i18n.js';
import {bindDocumentPreviews} from './document-previews.js';

// The editor strip, Markdown preview and saved page each own their media.
// Release local URLs and stop decoders when that group is replaced or closed.
function cardsFor(options){
  const cards=[], urls=[], documents=[], originals=[], urlApi=window.URL;
  queueMicrotask(()=>{
    if(!cards.length)return;
    let stop;
    const observer=new window.MutationObserver(cleanup);
    function cleanup(){
      if(cards.some(card=>card.isConnected&&!card.closest('dialog:not([open])')))return false;
      observer.disconnect();
      stop?.();
      for(const url of urls)urlApi.revokeObjectURL(url);
      return true;
    }
    if(cleanup())return;
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
    stop=bindDocumentPreviews(cards[0],originals,documents);
  });
  return file=>{
    const directImage=['image/png','image/jpeg','image/webp','image/bmp'].includes(file.type);
    const stream=['video/mp4','video/webm'].includes(file.type)&&!/[.]m4v$/i.test(file.name);
    let url;
    if(file.blob){
      const type=directImage||stream?file.type:'application/octet-stream';
      url=urlApi.createObjectURL?.(file.blob.slice(0,file.size,type));
      if(url)urls.push(url);
    }else url=options.fileUrl(file.ref);
    const template=document.createElement('template');
    template.innerHTML=options.documentCard(file.name,file.ref,'',url??'',true,directImage||stream);
    const card=template.content.firstElementChild;
    if(!url)card.querySelector('a').removeAttribute('href');
    cards.push(card);
    if(directImage||stream){
      const button=card.querySelector('button');
      const media=document.createElement(stream?'video':'img');
      if(stream){media.preload='metadata';media.muted=true;media.playsInline=true;}
      else{media.alt='';media.loading='lazy';}
      media.onerror=()=>button.remove();
      if(url)media.src=url;
      button.replaceChildren(media);
      button.disabled=false;
    }else if(card.querySelector('button,audio')){
      documents.push(card);
      originals.push({...file,id:file.ref});
    }
    return card;
  };
}

export function fileRenderer(files,options){
  if(!files||!options)return;
  let card;
  return (link,ref)=>{
    const file=files.find(entry=>entry.ref===ref);
    if(!file){link.replaceWith(...link.childNodes);return;}
    if(!card){
      card=cardsFor(options);
      queueMicrotask(()=>{card=null;});
    }
    const preview=card(file);
    // Passage offsets use the Markdown label, which can differ from the filename.
    preview.dataset.passageLabel=link.textContent;
    link.replaceWith(preview);
  };
}

export function enablePageFiles(field,tools,insert,options){
  const {saved,videoMiB,toast}=options;
  const files=[...saved], pending=new Set();
  const input=document.createElement('input'), button=document.createElement('button');
  input.type='file';
  input.multiple=true;
  input.hidden=true;
  input.setAttribute('aria-label',t('Choose attachments'));
  button.type='button';
  button.dataset.insert='file';
  button.innerHTML=ic('clip',15);
  button.append(t('Insert file'));
  button.onclick=()=>input.click();
  tools.append(button);
  const help=document.createElement('small'), strip=document.createElement('div');
  help.className='kb-file-help';
  help.textContent=tf('Paste a screenshot with {shortcut}.',{shortcut:appleKeyboard()?'Cmd+V':'Ctrl+V'})+' '+
    tf('Up to 10 files. Files and images up to 5 MB each, videos up to {video} MB each, {batch} MB per upload.',
      {video:videoMiB,batch:batchMiB(videoMiB)});
  strip.className='kb-file-strip';
  field.after(input,strip,help);
  const active=()=>{
    const refs=fileRefs(field.value);
    return files.filter(file=>refs.has(file.ref));
  };
  const uploads=()=>active().filter(file=>pending.has(file.ref));
  field.form.pageUploads=uploads;
  let displayed='';
  function refresh(){
    const selected=active(), key=selected.map(file=>file.ref).join(',');
    if(key===displayed)return;
    displayed=key;
    strip.replaceChildren();
    const createCard=cardsFor(options);
    for(const file of selected){
      const item=document.createElement('div'), remove=document.createElement('button');
      remove.type='button';
      remove.className='text-btn';
      remove.textContent=t('Remove');
      remove.setAttribute('aria-label',tf('Remove {name}',{name:file.name}));
      remove.onclick=()=>{
        const link=/\[((?:\\.|[^\]\\\n])*)\]\(\?attachment=([0-9a-f]{32})\)/g;
        field.value=field.value.replace(link,(text,label,ref)=>ref===file.ref?'':text);
        if(!fileRefs(field.value).has(file.ref)&&pending.delete(file.ref))files.splice(files.indexOf(file),1);
        field.dispatchEvent(new window.Event('input',{bubbles:true}));
        field.focus();
      };
      item.append(createCard(file),remove);
      strip.append(item);
    }
  }
  refresh();
  field.addEventListener('input',refresh);
  function add(incoming){
    if(!incoming.length||field.form.inert)return;
    if(active().length+incoming.length>10)return toast('Choose up to 10 files per page.','error');
    const reserve=attachmentNames(active());
    const added=Array.from(incoming,blob=>({blob,ref:newPageId(),type:mediaType(blob),name:reserve(blob.name),size:blob.size}));
    const error=selectionError([...uploads(),...added],videoMiB,type=>type.startsWith('video/'));
    if(error)return toast(error,'error');
    const text=added.map(file=>trackerLink('attachment',file.ref,file.name)).join('\n\n');
    const before=field.selectionStart&&!field.value.slice(0,field.selectionStart).endsWith('\n\n')?'\n\n':'';
    const value=before+text+'\n\n';
    if(field.value.length+value.length-(field.selectionEnd-field.selectionStart)>field.maxLength)
      return toast('The link or formatting would exceed the character limit.','error');
    for(const file of added){files.push(file);pending.add(file.ref);}
    insert(value);
  }
  input.onchange=()=>{add(input.files);input.value='';};
  field.addEventListener('paste',event=>{
    const data=event.clipboardData;
    // A screenshot can advertise text/plain with no text. Leave real text
    // and links to the editor, even if the clipboard also has an image.
    if(event.defaultPrevented||!data||data.getData?.('text/plain'))return;
    const incoming=clipboardFiles(data);
    if(!incoming.length)return;
    event.preventDefault();
    add(incoming);
  });
  field.addEventListener('dragover',event=>{
    if(Array.from(event.dataTransfer.types).includes('Files'))event.preventDefault();
  });
  field.addEventListener('drop',event=>{
    if(!event.dataTransfer.files.length)return;
    event.preventDefault();
    add(event.dataTransfer.files);
  });
  return fileRenderer(files,options);
}
