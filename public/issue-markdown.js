import {MarkdownIt,createDOMPurify} from './vendor/markdown.js';
import {t} from './i18n.js';
import {commentLimit,descriptionLimit} from './issue-options.js';
import {httpsLink,linkedIds,pageBodyLimit,trackerMarkdown,trackerTarget} from './knowledge-model.js';
import {articleText} from './knowledge-activity.js';

const markdown=trackerMarkdown(MarkdownIt);
export const pageText=body=>articleText(markdown,body);
export const markdownLinks=(source,type)=>linkedIds(markdown,source,type);
export const pageInlineTokens=text=>markdown.parseInline(text,{knowledge:true})[0].children;
export function pageEditorTokens(text){
  const env={knowledge:true,trackMarkers:true,tableCellBudget:512};
  const blocks=markdown.parse(text,env);
  for(const block of blocks){
    if(!block.children?.some(t=>['link_open','code_inline','image'].includes(t.type)))continue;
    // Use the parser's own link, reference and backtick rules to locate
    // complete source ranges, including escaped brackets and nested URLs.
    const state=new markdown.inline.State(block.content,markdown,env,[]);
    block.units=[];
    while(state.pos<state.posMax){
      const start=state.pos;
      markdown.inline.skipToken(state);
      const marker=state.src[start];
      if(state.pos<=start+1||!'[<!`'.includes(marker))continue;
      // A URL or reference can itself contain brackets. Use the parser's
      // label boundary instead of searching backwards from the end.
      let labelEnd;
      if(marker==='['||marker==='!'){
        labelEnd=markdown.helpers.parseLinkLabel(state,start+Number(marker==='!'),false);
        // A shorthand reference uses the visible label as its destination.
        if(labelEnd===state.pos-1||state.src.slice(labelEnd+1,state.pos)==='[]')labelEnd=start;
      }else if(marker==='<')labelEnd=start;
      block.units.push([start,state.pos,labelEnd]);
    }
  }
  return blocks;
}

// Markdown-it reports lines for blocks but no columns for inline tokens. Record
// candidate offsets before pairing and keep only the markers the parser used.
markdown.inline.ruler.before('strikethrough','editor_offsets',(state,silent)=>{
  if(silent||!state.env.trackMarkers)return false;
  const {src,pos}=state, char=src[pos];
  if(!'*_~'.includes(char))return false;
  const offsets=state.editorOffsets??=[];
  // Pushing the next token first flushes pending text. Each star or underscore
  // in an emphasis run then gets its own token until fragments are joined.
  let index=state.tokens.length+Number(!!state.pending);
  if(char==='~'){
    // Tildes are paired into tokens. A single leftover tilde comes
    // before the opening pairs and after the closing pairs.
    const {length}=state.scanDelims(pos,true);
    if(length<2)return false;
    for(let i=0;i<length;i+=2)offsets[index++]={open:pos+i-length%2,close:pos+i};
    return false;
  }
  for(let i=pos;i<state.posMax&&src[i]===char;i++)offsets[index++]=i;
  return false;
});
markdown.inline.ruler2.before('fragments_join','editor_offsets',state=>{
  state.editorOffsets?.forEach((offset,index)=>{
    const token=state.tokens[index];
    if(!token?.nesting)return;
    if(typeof offset==='object')offset=token.nesting===1?offset.open:offset.close;
    // Strong emphasis uses the inner two tokens of the four delimiters.
    token.meta={offset:token.type==='strong_open'?offset-1:offset};
  });
});
// Keep image syntax inert even in the detached document parsed by the sanitizer.
markdown.renderer.rules.image=(tokens,index)=>{
  const image=tokens[index];
  return markdown.utils.escapeHtml('!['+image.content+']('+image.attrGet('src')+')');
};
const allowedTags=[
  'p','br','hr','strong','em','u','s','code','pre','blockquote','ul','ol','li','a',
  'h1','h2','h3','h4','h5','h6','table','thead','tbody','tr','th','td',
];
const purifiers=new WeakMap();

export const isKnowledgeField=field=>field.name==='body'||field.form?.dataset.form==='knowledge-comment';

export function renderKnowledgeComment(host,source,internalLink){
  renderMarkdown(host,source,commentLimit,internalLink,undefined,true);
}

export function renderMarkdown(host,source,limit=descriptionLimit,internalLink,fileLink,knowledge=limit===pageBodyLimit){
  const doc=host.ownerDocument, view=doc.defaultView;
  host.classList.remove('markdown');
  if(!source || source.length>limit){host.textContent=source;return;}
  try{
    if(!purifiers.has(view))purifiers.set(view,createDOMPurify(view));
    const purifier=purifiers.get(view);
    if(!purifier.isSupported){host.textContent=source;return;}
    // Limit the number of empty cells the parser can add to sparse tables.
    const html=markdown.render(source,{tableCellBudget:512,knowledge}).trim();
    const content=purifier.sanitize(html,{
      RETURN_DOM_FRAGMENT:true, ALLOWED_TAGS:allowedTags, ALLOWED_ATTR:['href','start'], ADD_URI_SAFE_ATTR:['start'],
      ALLOW_DATA_ATTR:false, ALLOW_ARIA_ATTR:false,
      ALLOWED_URI_REGEXP:/^(?:https:\/\/|\?knowledge=(?:[a-f0-9]{32}|all)$|\?attachment=[a-f0-9]{32}$|\?issue=[1-9]\d{0,15}$)/i,
    });
    if(!content.hasChildNodes()){host.textContent=source;return;}
    for(const link of content.querySelectorAll('a')){
      const target=trackerTarget(link.getAttribute('href'));
      if(target?.type==='attachment'){
        if(fileLink)fileLink(link,target.id);
        else link.replaceWith(...link.childNodes);
        continue;
      }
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
    // Scroll a wide table inside its own box, so the table itself can still fill the page.
    for(const table of content.querySelectorAll('table')){
      const scroller=doc.createElement('div');
      scroller.className='markdown-table';
      table.replaceWith(scroller);
      scroller.append(table);
      // A column of ticket numbers needs no more room than they do.
      const [head,...rows]=table.rows;
      for(const heading of head.cells){
        const cells=rows.map(row=>row.cells[heading.cellIndex]).filter(cell=>cell?.hasChildNodes());
        if(cells.length&&cells.every(cell=>cell.childNodes.length===1&&cell.querySelector(':scope > .kb-key')))
          heading.classList.add('kb-key-column');
      }
    }
    host.replaceChildren(content);
    host.classList.add('markdown');
  }catch{
    // Unsupported browsers and formatting failures must still show the report safely.
    host.textContent=source;
  }
}

export function markdownField(name,{discussion=false,reply=false}={}){
  const comment=name==='comment', page=name==='body';
  const mentions=comment&&!discussion;
  const settings=page
    ? `maxlength="${pageBodyLimit}" rows="14" placeholder="Write your page in Markdown…"`
    : comment
    ? `maxlength="${commentLimit}" rows="${discussion?5:8}"`
    : `maxlength="${descriptionLimit}" rows="5" placeholder="What happened? Include steps to reproduce and the expected result."`;
  return `<div class="markdown-editor">
    <div class="markdown-heading">
      <label id="${name}-label" for="issue-${name}">${page?'Page content':reply?'Reply':comment?'Comment':'Description'}</label>
      <div class="markdown-controls">
        <span id="markdown-support">
          <svg aria-hidden="true" class="icon" width="16" height="10" viewBox="0 0 32 20" fill="currentColor">
            <path fill-rule="evenodd" d="M2 0h28a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2Z M4 16V4h4l3 4 3-4h4v12h-4v-6l-3 4-3-4v6Z M22 4h4v6h3l-5 6-5-6h3Z"/>
          </svg>Markdown supported
        </span>
        <div role="tablist" aria-labelledby="${name}-label">
          <button type="button" role="tab" id="write-tab" aria-controls="write-panel" aria-selected="true">Write</button>
          <button type="button" role="tab" id="preview-tab" aria-controls="preview-panel" aria-selected="false" tabindex="-1">Preview</button>
        </div>
      </div>
    </div>
    <div id="write-panel" role="tabpanel" aria-labelledby="write-tab">
      <textarea name="${name}" id="issue-${name}" dir="auto" data-no-i18n required
        aria-describedby="markdown-support${mentions?' comment-mention-help':''}" ${settings}></textarea>
      ${mentions?'<p class="help" id="comment-mention-help">Type @ to mention a team member.</p>':''}
    </div>
    <div id="preview-panel" role="tabpanel" aria-labelledby="preview-tab" class="body-copy" dir="auto" tabindex="0" hidden></div>
    <div class="markdown-footer">
      <details><summary>Markdown guide</summary><pre dir="ltr"></pre>${comment||page?'':'<span>Use attachments for images and videos.</span>'}</details>
      <span class="markdown-count" dir="ltr"></span>
    </div>
  </div>`;
}

export function enableMarkdown(field,value,internalLink,fileLink){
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
    '## '+t('Heading'),'**'+t('Bold')+'**   *'+t('Italic')+'*'+(isKnowledgeField(field)?'   <u>'+t('Underline')+'</u>':''),
    '- '+t('List item'),'1. '+t('List item'),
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
      renderMarkdown(output,source,field.maxLength,internalLink,fileLink,isKnowledgeField(field));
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
