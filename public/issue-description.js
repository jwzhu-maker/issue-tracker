import {MarkdownIt,createDOMPurify} from './vendor/markdown.js';
import {t} from './i18n.js';
import {descriptionLimit} from './issue-options.js';

const markdown=new MarkdownIt({html:false,breaks:true,linkify:false});
function httpsLink(value){
  if(!/^https:\/\/[^/\\\s]/i.test(value))return false;
  try{
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password;
  }catch{return false;}
}
markdown.validateLink=httpsLink;
// Keep image syntax inert even in the detached document parsed by the sanitizer.
markdown.renderer.rules.image=(tokens,index)=>{
  const image=tokens[index];
  return markdown.utils.escapeHtml('!['+image.content+']('+image.attrGet('src')+')');
};
const allowedTags=[
  'p','br','hr','strong','em','s','code','pre','blockquote','ul','ol','li','a',
  'h1','h2','h3','h4','h5','h6','table','thead','tbody','tr','th','td',
];
const purifiers=new WeakMap();

export function renderDescription(host,source){
  const doc=host.ownerDocument, view=doc.defaultView;
  host.classList.remove('markdown');
  if(!source || source.length>descriptionLimit){host.textContent=source;return;}
  try{
    if(!purifiers.has(view))purifiers.set(view,createDOMPurify(view));
    const purifier=purifiers.get(view);
    if(!purifier.isSupported){host.textContent=source;return;}
    // Limit the number of empty cells the parser can add to sparse tables.
    const html=markdown.render(source,{tableCellBudget:512}).trim();
    const content=purifier.sanitize(html,{
      RETURN_DOM_FRAGMENT:true, ALLOWED_TAGS:allowedTags, ALLOWED_ATTR:['href','start'], ADD_URI_SAFE_ATTR:['start'],
      ALLOW_DATA_ATTR:false, ALLOW_ARIA_ATTR:false, ALLOWED_URI_REGEXP:/^https:\/\//i,
    });
    if(!content.hasChildNodes()){host.textContent=source;return;}
    for(const link of content.querySelectorAll('a')){
      if(!httpsLink(link.getAttribute('href'))){
        link.replaceWith(...link.childNodes);
        continue;
      }
      link.target='_blank';
      link.rel='noopener noreferrer nofollow ugc';
      // Make the actual destination visible even when the label is misleading.
      const destination=doc.createElement('small');
      destination.dir='ltr';
      destination.textContent='('+link.host+')';
      link.append(' ',destination);
    }
    host.replaceChildren(content);
    host.classList.add('markdown');
  }catch{
    // Unsupported browsers and formatting failures must still show the report safely.
    host.textContent=source;
  }
}

export function descriptionField(){
  return `<div class="description-editor">
    <div class="description-heading">
      <label id="description-label" for="issue-description">Description</label>
      <div role="tablist" aria-labelledby="description-label">
        <button type="button" role="tab" id="write-tab" aria-controls="write-panel" aria-selected="true">Write</button>
        <button type="button" role="tab" id="preview-tab" aria-controls="preview-panel" aria-selected="false" tabindex="-1">Preview</button>
      </div>
    </div>
    <div id="write-panel" role="tabpanel" aria-labelledby="write-tab">
      <textarea name="description" id="issue-description" dir="auto" data-no-i18n required maxlength="${descriptionLimit}" rows="5" placeholder="What happened? Include steps to reproduce and the expected result."></textarea>
    </div>
    <div id="preview-panel" role="tabpanel" aria-labelledby="preview-tab" class="body-copy" dir="auto" tabindex="0" hidden></div>
    <div class="description-footer">
      <details><summary>Markdown guide</summary><pre dir="ltr"></pre><span>Use attachments for images and videos.</span></details>
      <span class="description-count" dir="ltr"></span>
    </div>
  </div>`;
}

export function enableDescription(form,value){
  const field=form.elements.description;
  if(!field)return;
  if(value!==undefined){
    // Match textarea.value line endings so a title-only edit never resends a CRLF description.
    field.defaultValue=value.replace(/\r\n?/g,'\n');
    field.required=Boolean(value);
  }
  const editor=field.closest('.description-editor');
  const tabs=editor.querySelector('[role="tablist"]');
  const [write,preview]=tabs.querySelectorAll('button');
  const input=editor.querySelector('#write-panel'), output=editor.querySelector('#preview-panel');
  const count=editor.querySelector('.description-count');
  const updateCount=()=>{count.textContent=field.value.length+' / '+field.maxLength;};
  field.addEventListener('input',updateCount);
  updateCount();
  editor.querySelector('details pre').textContent=[
    '## '+t('Heading'),'**'+t('Bold')+'**   *'+t('Italic')+'*','- '+t('List item'),'1. '+t('List item'),
    '> '+t('Quote'),'['+t('Link')+'](https://example.com)','`'+t('Code')+'`','```','console.log(42)','```',
    '| A | B |','|---|---|','| 1 | 2 |','','---',
  ].join('\n');
  function select(tab){
    for(const button of [write,preview]){
      button.setAttribute('aria-selected',String(button===tab));
      button.tabIndex=button===tab?0:-1;
    }
    input.hidden=tab===preview;
    output.hidden=tab===write;
    if(tab===preview){
      const source=field.value.trim();
      if(source)renderDescription(output,source);
      else output.textContent=t('Nothing to preview yet.');
      output.scrollTop=0;
      updateCount();
    }
  }
  editor.querySelector('label').addEventListener('click',()=>select(write));
  write.addEventListener('click',()=>select(write));
  preview.addEventListener('click',()=>select(preview));
  tabs.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    let next;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight')next=event.target===write?preview:write;
    else if(event.key==='Home')next=write;
    else if(event.key==='End')next=preview;
    else return;
    event.preventDefault();
    select(next);
    next.focus();
  });
}
