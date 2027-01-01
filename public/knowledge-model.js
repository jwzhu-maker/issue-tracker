// Values shared by the editor, private demo, Worker and archive reader.
export const pageKinds={
  note:'General note',
  project:'Project requirements',
  module:'Module requirements',
  decision:'Decision record',
  resolution:'Issue resolution',
  release:'Release notes',
};
export const pageVisibilities={members:'Team members only',admins:'Admins only'};
export const pageBodyLimit=32000, pageSize=30, previousVersions=20;
export const importPageLimit=50, importTextLimit=256000;
export const importLimitMessage='Import up to 50 pages and 256,000 characters at a time.';
export const isPageId=id=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id);
export const isKnowledgeTarget=id=>id==='all'||isPageId(id);
export const positiveInteger=id=>Number.isSafeInteger(id) && id>0;
export const newPageId=()=>crypto.randomUUID().replaceAll('-','');
export const pageFields=['title','folder','kind','body','visibility'];

export function pageError({title,folder,kind,body,visibility},hasHiddenCharacters){
  const label=value=>typeof value==='string' && value===value.trim() && !/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value);
  if(!label(title)||!title||title.length>160)return 'Enter a page title of up to 160 characters.';
  if(!label(folder)||folder.length>60)return 'Use up to 60 characters for the folder name.';
  if(hasHiddenCharacters?.(title)||hasHiddenCharacters?.(folder))return 'Enter a valid title and folder name.';
  if(typeof kind!=='string'||!Object.hasOwn(pageKinds,kind))return 'Choose a page type.';
  if(typeof visibility!=='string'||!Object.hasOwn(pageVisibilities,visibility))return 'Choose who can see this page.';
  if(typeof body!=='string'||!body.trim()||body.length>pageBodyLimit||body.includes('\0'))return 'Enter page content of up to 32,000 characters.';
}

export function pageValues(input){
  const clean=value=>typeof value==='string'?value.trim():value;
  const {title,folder='',kind='note',body,visibility='members'}=input;
  return {title:clean(title),folder:clean(folder),kind,body,visibility};
}

// A plain-text preview of the first lines. The source is usually cut off part way,
// so the last link can be incomplete.
export function pageExcerpt(source){
  return source.replace(/^(?:#{1,6} .*|\|.*|(?:`{3}|~{3}).*|[-*+] +|> ?)/gm,'')
    .replace(/<\/?(?:u|strong|em)>/g,'')
    .replace(/(^|[^\\])\[((?:\\.|[^\]\\\n])*)(?:\]\([^)\s]*)?$/,'$1$2')
    .replace(/\[((?:\\.|[^\]\\\n])+)\]\((?:\?(?:knowledge|issue|attachment)=|https:\/\/)[^)\s]*\)/g,'$1')
    // Keep escaped punctuation and the underscores inside names such as order_id.
    .replace(/\\([\\`*_[\]<>|~&])|([^\W_]_+(?=[^\W_]))|[*`_]+/g,(match,escaped,name)=>escaped??name??'')
    .replace(/\s+/g,' ').trim();
}

export function pageBatch(rows,offset){
  return {items:rows.slice(0,pageSize),next:rows.length>pageSize?offset+pageSize:null};
}

// Internal Markdown destinations are scoped to the current workspace. No host,
// account, role or workspace is embedded in a document, even after a rename.
export function trackerTarget(href){
  if(typeof href!=='string')return null;
  if(href.startsWith('?attachment=')&&isPageId(href.slice(12)))return {type:'attachment',id:href.slice(12)};
  if(href.startsWith('?knowledge=')&&isKnowledgeTarget(href.slice(11)))return {type:'knowledge',id:href.slice(11)};
  if(/^\?issue=[1-9]\d{0,15}$/.test(href)){
    const id=Number(href.slice(7));
    if(positiveInteger(id))return {type:'issue',id};
  }
  return null;
}

// A label such as SHOP-012 or #12, or none, rather than a sentence or a page title.
export const isTicketNumber=label=>/^[#\w-]{0,40}$/.test(label.trim());

// Only convert a share URL generated for this site and project. A number alone
// from another project could silently point to a different issue.
export function sharedTarget(text,origin,workspace,demo){
  if(!/^https?:\/\/\S+$/i.test(text))return null;
  try{
    const url=new URL(text), params=url.searchParams;
    if(url.origin!==origin||url.username||url.password||url.pathname!=='/'||
      params.get('workspace')!==workspace||params.has('demo')!==demo)return null;
    const type=params.has('knowledge')?'knowledge':'issue';
    if(params.getAll('workspace').length!==1||params.getAll(type).length!==1||
      (type==='knowledge'&&params.has('issue')))return null;
    return trackerTarget('?'+type+'='+params.get(type));
  }catch{return null;}
}

export function trackerLink(type,id,label){
  // A title is data even when it contains Markdown punctuation or a table separator.
  const escaped=String(label).replace(/\s+/g,' ').replace(/[\\`*_[\]<>|~&]/g,'\\$&');
  return `[${escaped}](?${type}=${id})`;
}

export function httpsLink(value){
  if(!/^https:\/\/[^/\\\s]/i.test(value))return false;
  try{
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password;
  }catch{return false;}
}

// Only these exact, paired markers are supported in Knowledge. Raw HTML
// stays disabled. Strong and em also work at punctuation boundaries where
// asterisks would be literal. Let Markdown handle nesting and escapes.
function knowledgeInlineStyles(markdown){
  const tags=new Map([['u',1],['strong',2],['em',3]]);
  markdown.inline.ruler.before('html_inline','knowledge_styles',(state,silent)=>{
    if(silent||!state.env.knowledge||state.src[state.pos]!=='<')return false;
    const match=state.src.slice(state.pos,Math.min(state.pos+9,state.posMax)).match(/^<(\/?)(u|strong|em)>/);
    if(!match)return false;
    const [markup,slash,tag]=match;
    const token=state.push('text','',0);
    token.content=markup;
    if(state.env.trackMarkers)token.meta={offset:state.pos};
    state.delimiters.push({marker:tags.get(tag),length:0,token:state.tokens.length-1,end:-1,
      open:!slash,close:!!slash,tag});
    state.pos+=markup.length;
    return true;
  });
  markdown.inline.ruler2.after('balance_pairs','knowledge_styles',state=>{
    if(!state.env.knowledge)return;
    function pair(delimiters){
      for(const {tag,end,token} of delimiters){
        if(!tag||end<0)continue;
        const left=state.tokens[token],right=state.tokens[delimiters[end].token];
        Object.assign(left,{type:tag+'_open',tag,nesting:1,markup:left.content,content:''});
        Object.assign(right,{type:tag+'_close',tag,nesting:-1,markup:right.content,content:''});
      }
    }
    pair(state.delimiters);
    for(const meta of state.tokens_meta)if(meta?.delimiters)pair(meta.delimiters);
  });
}

export function trackerMarkdown(MarkdownIt){
  const markdown=new MarkdownIt({html:false,breaks:true,linkify:false}).use(knowledgeInlineStyles);
  markdown.validateLink=value=>Boolean(trackerTarget(value))||httpsLink(value);
  return markdown;
}

// Index parsed Markdown links only. Examples in code blocks, image syntax and
// escaped text must not create a reference. Only one row per source and target.
export function linkedIds(markdown,source,type){
  const ids=new Set();
  if(!source?.includes('[')||(!source.includes('?')&&!source.includes('&')))return [];
  for(const block of markdown.parse(source,{tableCellBudget:512})){
    for(const token of block.children??[]){
      if(token.type!=='link_open')continue;
      const target=trackerTarget(token.attrGet('href'));
      if(target?.type===type&&target.id!=='all')ids.add(target.id);
    }
  }
  return [...ids];
}
