import {t,tf} from './i18n.js';
import {size} from './storage.js';
import {ic} from './visuals.js';

export const archiveFormats=['zip','zipx','rar','7z','tar','tgz','tar.gz','jar','apk','cbz','cbr'];

// Share metadata without duplicating hundreds of DOM rows in the gallery and history.
const listings=new WeakMap();
const countText=count=>tf(count===1?'{count} file':'{count} files',{count});

function row({path,size:bytes},compact){
  const item=document.createElement('span');
  item.className='archive-row';
  item.innerHTML=ic('file',compact?14:17);
  const name=document.createElement('bdi');
  name.textContent=path;
  item.append(name);
  if(!compact&&bytes!==null){
    const amount=document.createElement('small');
    amount.textContent=size(bytes);
    item.append(amount);
  }
  return item;
}

export function bindArchive(button,listing){
  const summary=document.createElement('span');
  summary.className='document-excerpt archive-summary';
  const title=document.createElement('span');
  title.innerHTML=ic('archive',16);
  title.append(countText(listing.total));
  summary.append(title);
  for(const file of listing.files.slice(0,3))summary.append(row(file,true));
  listings.set(summary,listing);
  button.replaceChildren(summary);
  button.disabled=false;
}

export function archiveViewer(summary){
  const {files,total}=listings.get(summary);
  const panel=document.createElement('div');
  panel.className='archive-browser';
  panel.dataset.noI18n='';
  const header=document.createElement('div');
  const label=document.createElement('strong');
  label.setAttribute('role','status');
  const search=document.createElement('input');
  search.type='search';
  search.placeholder=t('Search');
  search.setAttribute('aria-label',search.placeholder);
  header.append(label,search);
  const list=document.createElement('div');
  list.className='archive-entries';
  list.tabIndex=0;
  panel.append(header,list);
  function show(){
    const query=search.value.trim().toLowerCase();
    const matches=query?files.filter(file=>file.path.toLowerCase().includes(query)):files;
    label.textContent=matches.length===total?countText(total):tf('Showing {shown} of {total}',{shown:matches.length,total});
    list.replaceChildren(...matches.map(file=>row(file,false)));
    list.scrollTop=0;
  }
  search.addEventListener('input',show);
  show();
  return panel;
}
