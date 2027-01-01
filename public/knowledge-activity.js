import {commentLimit} from './issue-options.js';
import {isPageId,newPageId,pageBodyLimit,pageSize,positiveInteger} from './knowledge-model.js';

export const reactions={like:['👍','Like'],love:['❤️','Love'],celebrate:['🎉','Celebrate'],idea:['💡','Insightful']};
export const labelLimit=12, labelLength=40;
export const labelKey=label=>label.normalize('NFC').toLowerCase();
export const labelFull='A page can have up to 12 labels.';
export const invalidLabel='Enter a label of up to 40 characters.';
export const invalidPassage='Select text from this version of the page.';
export const pageChanged='This page changed. Open the latest version before saving.';
export const replyPreview=3;
export const missingComment='Comment not found.';

// In Unicode mode a surrogate pair is a single character. Reject isolated
// halves before storing text or deriving an offset in the database.
const validText=text=>!text.includes('\0')&&!/\p{Cs}/u.test(text);

export function validLabel(label,hasHiddenCharacters){
  return typeof label==='string'&&label.length>0&&label.length<=labelLength&&label===label.trim()&&
    validText(label)&&!/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(label)&&!hasHiddenCharacters?.(label);
}

export function validComment(text){
  return typeof text==='string'&&text.length>0&&text.length<=commentLimit&&text===text.trim()&&validText(text);
}

// Coordinates use the article's Markdown text, not its source punctuation,
// link targets, or localized UI added by the browser. One line per block.
export function articleText(markdown,source){
  const lines=[];
  for(const token of markdown.parse(source,{knowledge:true,tableCellBudget:512})){
    if(token.type==='code_block'||token.type==='fence')lines.push(token.content.trimEnd());
    if(token.type!=='inline')continue;
    lines.push(token.children.map(child=>{
      if(child.type==='softbreak'||child.type==='hardbreak')return '\n';
      if(child.type==='image')return '!['+child.content+']('+child.attrGet('src')+')';
      return child.content;
    }).join(''));
  }
  return lines.join('\n');
}

// Allow for scripts without word separators. Punctuation and formatting do
// not cost a word, and even a very short note gets a one-minute estimate.
export function readingMinutes(text){
  const ideographs=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
  const characters=text.match(ideographs)?.length??0;
  const words=text.replace(ideographs,' ').match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’_-]*/gu)?.length??0;
  return Math.max(1,Math.ceil((words+characters/2)/200));
}

const contextLength=32;
export function validAnchor(anchor){
  return Number.isSafeInteger(anchor?.start)&&anchor.start>=0&&anchor.start<=pageBodyLimit*2&&Object.keys(anchor).length===5&&
    typeof anchor.quote==='string'&&anchor.quote.trim()===anchor.quote&&anchor.quote.length>0&&
    anchor.quote.length<=pageBodyLimit&&validText(anchor.quote)&&typeof anchor.repeated==='boolean'&&
    [anchor.before,anchor.after].every(s=>typeof s==='string'&&s.length<=contextLength&&validText(s))&&
    anchor.before.length<=anchor.start;
}

// Always derive the context from the saved version, even for API callers.
export function passage(text,start,quote){
  if(!Number.isSafeInteger(start)||start<0||typeof quote!=='string'||!text.startsWith(quote,start))return null;
  const end=start+quote.length;
  const repeated=text.indexOf(quote)!==start||text.indexOf(quote,start+1)>=0;
  const anchor={start,quote,repeated,before:text.slice(Math.max(0,start-contextLength),start).replace(/^\p{Cs}/u,''),
    after:text.slice(end,end+contextLength).replace(/\p{Cs}$/u,'')};
  return validAnchor(anchor)?anchor:null;
}

export function locatePassage(text,{anchor,version},currentVersion){
  const {start,quote,repeated,before,after}=anchor;
  if(version===currentVersion)return text.startsWith(quote,start)?start:null;
  // Edits may move a paragraph. Never guess between repeated sentences.
  const first=text.indexOf(quote);
  if(first<0)return null;
  if(!repeated&&text.indexOf(quote,first+1)<0)return first;
  const context=before+quote+after, at=text.indexOf(context);
  return at>=0&&text.indexOf(context,at+1)<0?at+before.length:null;
}

export function commentInput(input,text,fail){
  const {requestId=newPageId(),anchor=null}=input;
  const parentId=commentParent(input.parentId,fail);
  const comment=typeof input.comment==='string'?input.comment.trim():'';
  if(!isPageId(requestId))fail(400,'Choose a page action.');
  if(parentId&&(parentId===requestId||anchor!==null))fail(400,'Choose a page action.');
  if(!validComment(comment))fail(400,'Enter a valid comment (up to 4000 characters).');
  const selected=anchor===null?null:passage(text,anchor.start,anchor.quote);
  if(anchor!==null&&!selected)fail(400,invalidPassage);
  return {id:requestId,comment,anchor:selected,parentId};
}

export function commentParent(value,fail){
  if(value==null)return null;
  if(!isPageId(value))fail(400,'Choose a page action.');
  return value;
}

export function commentCursor(value,fail){
  if(value===null)return null;
  const [time,id,...extra]=value.split('.');
  if(!/^\d+$/.test(time)||!Number.isSafeInteger(Number(time))||!isPageId(id)||extra.length)fail(400,'Invalid page offset.');
  return {created:Number(time),id};
}

export const commentPosition=row=>row.created+'.'+row.id;

export function commentBatch(rows){
  const items=rows.slice(0,pageSize), last=items.at(-1);
  return {items,next:rows.length>pageSize?commentPosition(last):null};
}

export function checkActivity(page,input,fail){
  if(!page)fail(404,'Knowledge page not found.');
  if(!positiveInteger(input.version))fail(400,'Provide the current page version.');
  if(input.version!==page.version)fail(409,pageChanged);
  if(page.archived)fail(409,'Reopen this page before editing.');
}
