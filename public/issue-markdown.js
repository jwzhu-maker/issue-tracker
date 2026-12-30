import {MarkdownIt,createDOMPurify} from './vendor/markdown.js';
import {t} from './i18n.js';
import {commentLimit,descriptionLimit} from './issue-options.js';
import {httpsLink,linkedIds,pageBodyLimit,trackerMarkdown,trackerTarget} from './knowledge-model.js';

const markdown=trackerMarkdown(MarkdownIt);
export const markdownLinks=(source,type)=>linkedIds(markdown,source,type);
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

export function renderMarkdown(host,source,limit=descriptionLimit,internalLink){
  const doc=host.ownerDocument, view=doc.defaultView;
  host.classList.remove('markdown');
  if(!source || source.length>limit){host.textContent=source;return;}
  try{
    if(!purifiers.has(view))purifiers.set(view,createDOMPurify(view));
    const purifier=purifiers.get(view);
    if(!purifier.isSupported){host.textContent=source;return;}
    // Limit the number of empty cells the parser can add to sparse tables.
    const html=markdown.render(source,{tableCellBudget:512}).trim();
    const content=purifier.sanitize(html,{
      RETURN_DOM_FRAGMENT:true, ALLOWED_TAGS:allowedTags, ALLOWED_ATTR:['href','start'], ADD_URI_SAFE_ATTR:['start'],
      ALLOW_DATA_ATTR:false, ALLOW_ARIA_ATTR:false,
      ALLOWED_URI_REGEXP:/^(?:https:\/\/|\?knowledge=(?:[a-f0-9]{32}|all)$|\?issue=[1-9]\d{0,15}$)/i,
    });
    if(!content.hasChildNodes()){host.textContent=source;return;}
    for(const link of content.querySelectorAll('a')){
      const target=trackerTarget(link.getAttribute('href'));
      if(target&&internalLink){
        internalLink(link,target);
        continue;
      }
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

export function markdownField(name){
  const comment=name==='comment', page=name==='body';
  const settings=page
    ? `maxlength="${pageBodyLimit}" rows="14" placeholder="Write your page in Markdown…"`
    : comment
    ? `maxlength="${commentLimit}" rows="8" aria-describedby="comment-mention-help"`
    : `maxlength="${descriptionLimit}" rows="5" placeholder="What happened? Include steps to reproduce and the expected result. Markdown is supported."`;
  return `<div class="markdown-editor">
    <div class="markdown-heading">
      <label id="${name}-label" for="issue-${name}">${page?'Page content':comment?'Comment':'Description'}</label>
      <div role="tablist" aria-labelledby="${name}-label">
        <button type="button" role="tab" id="write-tab" aria-controls="write-panel" aria-selected="true">Write</button>
        <button type="button" role="tab" id="preview-tab" aria-controls="preview-panel" aria-selected="false" tabindex="-1">Preview</button>
      </div>
    </div>
    <div id="write-panel" role="tabpanel" aria-labelledby="write-tab">
      <textarea name="${name}" id="issue-${name}" dir="auto" data-no-i18n required ${settings}></textarea>
      ${comment?'<p class="help" id="comment-mention-help">Type @ to mention a team member.</p>':''}
    </div>
    <div id="preview-panel" role="tabpanel" aria-labelledby="preview-tab" class="body-copy" dir="auto" tabindex="0" hidden></div>
    <div class="markdown-footer">
      <details><summary>Markdown guide</summary><pre dir="ltr"></pre>${comment||page?'':'<span>Use attachments for images and videos.</span>'}</details>
      <span class="markdown-count" dir="ltr"></span>
    </div>
  </div>`;
}

export function enableMarkdown(field,value,internalLink){
  if(!field)return;
  if(value!==undefined){
    // Match textarea.value line endings so a title-only edit never resends a CRLF description.
    field.defaultValue=value.replace(/\r\n?/g,'\n');
    field.required=field.name==='body'||Boolean(value);
  }
  const editor=field.closest('.markdown-editor');
  const tabs=editor.querySelector('[role="tablist"]');
  const [write,preview]=tabs.querySelectorAll('button');
  const input=editor.querySelector('#write-panel'), output=editor.querySelector('#preview-panel');
  const count=editor.querySelector('.markdown-count');
  const syncField=()=>{
    count.textContent=field.value.length+' / '+field.maxLength;
    if(field.name==='comment'){
      // A whitespace-only draft passes native required validation but previews as empty.
      const invalid=field.value && (!field.value.trim() || field.value.length>field.maxLength);
      field.setCustomValidity(invalid?t('Enter a valid comment (up to 4000 characters).'):'');
    }
  };
  field.addEventListener('input',syncField);
  syncField();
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
      // Page bodies keep leading indentation, including Markdown code blocks.
      const source=field.name==='body'?field.value:field.value.trim();
      renderMarkdown(output,source,field.maxLength,internalLink);
      if(!source.trim())output.textContent=t('Nothing to preview yet.');
      output.scrollTop=0;
      syncField();
    }
  }
  editor.querySelector('label').addEventListener('click',()=>select(write));
  field.addEventListener('invalid',()=>select(write));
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
