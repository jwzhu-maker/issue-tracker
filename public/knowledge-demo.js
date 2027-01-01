import {fileRefs} from './knowledge-media.js';
import {newPageId,pageBatch,pageError,pageFields,pageSize,pageValues,previousVersions,trackerLink} from './knowledge-model.js';
import {checkActivity,commentBatch,commentCursor,commentInput,commentParent,labelFull,labelKey,labelLimit,invalidLabel,
  missingComment,pageChanged,reactions,replyPreview,validLabel} from './knowledge-activity.js';

const hour=3600000;
const sampleId=n=>String(n).padStart(32,'0');

// Give the untouched sample discussions examples of inline page links. Saved
// edits use the visitor's comment history as-is, including deletions.
export function samplePageReference(issue){
  const target={
    61:[2,'Mobile checkout'],
    59:[3,'Keep dashboard filters in the URL'],
    58:[4,'Reconciling CSV totals'],
  }[issue.id];
  if(!target)return;
  const post=issue.history.find(entry=>entry.kind==='comment');
  if(post)post.comment+='\n\n'+trackerLink('knowledge',sampleId(target[0]),target[1]);
}

export function samplePages(members,now=Date.now()){
  const issue=n=>trackerLink('issue',n,'#'+n);
  const page=(n,kind,folder,title,body,age)=>{
    const author=members[n%members.length];
    return {id:sampleId(n),title,kind,folder,body,archived:0,version:1,
      created:now-age*hour,updated:now-age*hour,author:author.name,author_id:author.id,
      editor:author.name,editor_id:author.id,history:[]};
  };
  const scope=page(1,'project','Product','Storefront launch requirements',
    `A shopper should be able to place an order on a phone without creating an account.

## Launch criteria

- Guest checkout works on mobile and desktop.
- A shopper can retry a failed payment without creating another order.
- Each order appears once in the daily report and CSV export.

## Out of scope

Saved payment methods and loyalty points will ship after launch.`,120);
  return [
    page(2,'module','Product','Mobile checkout',
      `The **Pay** button should take a guest to the payment screen on the first tap.

## Expected behavior

| State | What the shopper sees |
| --- | --- |
| Ready | Pay button and order total |
| Processing | Progress message with the button disabled |
| Failed | Reason for the failure and a retry action |

## Acceptance checks

1. Try a guest checkout on a phone.
2. Tap **Pay** twice in quick succession.
3. Confirm that only one order is created.

## Open questions

The first tap sometimes leaves guests on the order summary. Follow ${issue(61)} for the investigation.

See also ${trackerLink('knowledge',scope.id,scope.title)}.`,1),
    page(3,'decision','Engineering','Keep dashboard filters in the URL',
      `## Context

Refreshing the dashboard clears the device filter in ${issue(59)}. Support also needs to share the exact view with a teammate.

## Decision

Store the date range and device filter in the URL. A refresh or a copied link should restore the same view.

## Alternatives

Browser storage would preserve a personal preference, but a teammate opening the link would see different results.

## Consequences

Only include filters that can be shared. Keep customer details out of the URL.`,5),
    page(4,'resolution','Engineering','Reconciling CSV totals',
      `## Symptom

The sales export counted one order twice. The dashboard total was correct. See ${issue(58)}.

## Resolution

Group by order ID before adding amounts. This keeps retries from counting as separate orders.

## Verification

Compare the order count and sum in the CSV file with the daily report. The sample total is **$2,640**.`,23),
    page(5,'release','Releases','Storefront 2.4.1',
      `## Fixed

- Daily sales exports now count retried orders once. ${issue(58)}
- Portrait images keep their original proportions. ${issue(57)}

## Known issues

Password reset messages may arrive after the link expires. Track delivery in ${issue(60)}.`,52),
    scope,
  ];
}

function summary(page){
  // Pages saved by an earlier demo have no visibility.
  const {id,title,folder,kind,archived,visibility='members',version,updated,editor,editor_id,author_id,created}=page;
  return {id,title,folder,kind,archived,visibility,version,updated,editor,editor_id,author_id,created};
}

// The private demo has one local reader. Activity is never copied into page history.
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const audience=page=>page.visibility??'members';
const savedActivity=page=>page.activity?.[audience(page)]??{labels:[],comments:[],reactions:[]};
const messageCount=rows=>rows.filter(row=>row.comment!==null).length;
function activity(page){
  const data=savedActivity(page), read=Number(data.readVersion===page.version);
  return {viewers:Number(!!data.viewed),viewed:Number(!!data.viewed),readers:read,read,comments:messageCount(data.comments),
    labels:data.labels.slice(),reactions:data.reactions.map(reaction=>({reaction,count:1,mine:1}))};
}

function discussion(page,params){
  const {comments}=savedActivity(page), cursor=commentCursor(params.get('before'),fail);
  const parent=commentParent(params.get('parentId'),fail), byParent=new Map();
  if(parent&&!comments.some(c=>c.id===parent))fail(404,missingComment);
  for(const row of comments){
    const key=row.parentId??null;
    if(!byParent.has(key))byParent.set(key,[]);
    byParent.get(key).push(row);
  }
  const replies=id=>byParent.get(id)??[];
  const message=row=>({...row,parentId:row.parentId??null,replyCount:replies(row.id).length});
  const rows=replies(parent);
  const batch=commentBatch(cursor?rows.filter(c=>c.created<cursor.created||c.created===cursor.created&&c.id<cursor.id):rows);
  const items=batch.items.map(message);
  for(const row of items)if(row.replyCount)row.replies=replies(row.id).slice(0,replyPreview).map(message);
  return {version:page.version,total:messageCount(comments),items,next:batch.next};
}

function removeComment(rows,id){
  let row=rows.find(c=>c.id===id);
  if(!row||row.comment===null)fail(404,missingComment);
  const removed=[];
  Object.assign(row,{comment:null,anchor:null,author:null,author_id:null});
  while(row?.comment===null&&!rows.some(c=>c.parentId===row.id)){
    removed.push(row.id);
    rows.splice(rows.indexOf(row),1);
    row=rows.find(c=>c.id===row.parentId);
  }
  return removed;
}

export function saveDemoActivity(state,id,action,input,guest,pageText,now=Date.now()){
  const page=state.pages.find(p=>p.id===id);
  checkActivity(page,input,fail);
  const data=savedActivity(page);
  let comment,removed;
  if(action==='readership'){
    data.viewed=true;
    if(Object.hasOwn(input,'read'))data.readVersion=input.read?page.version:0;
  }else if(action==='labels'){
    const label=input.label.trim().normalize('NFC');
    if(!validLabel(label))fail(400,invalidLabel);
    const matches=value=>labelKey(value)===labelKey(label);
    if(!input.active)data.labels=data.labels.filter(value=>!matches(value));
    else if(!data.labels.some(matches)){
      if(data.labels.length>=labelLimit)fail(409,labelFull);
      data.labels.push(label);
      data.labels.sort((a,b)=>labelKey(a).localeCompare(labelKey(b)));
    }
  }else if(action==='reactions'){
    if(!Object.hasOwn(reactions,input.reaction))fail(400,'Choose a reaction.');
    const choices=new Set(data.reactions);
    if(input.active)choices.add(input.reaction);
    else choices.delete(input.reaction);
    data.reactions=[...choices];
  }else if(action==='comments'){
    const draft=commentInput(input,input.anchor?pageText(page.body):'',fail);
    comment=data.comments.find(c=>c.id===draft.id);
    if(comment){
      if(comment.comment!==draft.comment||comment.version!==page.version||(comment.parentId??null)!==draft.parentId||
        JSON.stringify(draft.anchor)!==JSON.stringify(comment.anchor))fail(409,pageChanged);
    }else{
      if(draft.parentId&&!data.comments.some(c=>c.id===draft.parentId&&c.comment!==null))fail(404,missingComment);
      comment={...draft,version:page.version,author_id:guest.id,author:guest.name,created:now};
      data.comments.push(comment);
      data.comments.sort((a,b)=>b.created-a.created||b.id.localeCompare(a.id));
    }
  }else if(action.startsWith('comments/')){
    removed=removeComment(data.comments,action.slice(9));
  }
  page.activity??={};
  page.activity[audience(page)]=data;
  if(comment)comment={...comment,parentId:comment.parentId??null,replyCount:data.comments.filter(c=>c.parentId===comment.id).length};
  return {activity:activity(page),comment,removed};
}

export function readDemoKnowledge(state,issues,path,links){
  const {pathname,searchParams:params}=new URL(path,'https://demo.invalid/');
  const [,id,section,version]=pathname.slice(1).split('/');
  const pages=state.pages, offset=Number(params.get('offset')??0);
  const missing=()=>{throw Object.assign(Error('Knowledge page not found.'),{status:404});};
  const mentions=issue=>new Set([issue.description,...issue.history.filter(post=>post.kind==='comment'&&!post.deleted)
    .map(post=>post.comment)].flatMap(text=>links(text,'knowledge')));
  if(id){
    const page=pages.find(p=>p.id===id);
    if(!page)return missing();
    if(section==='comments')return discussion(page,params);
    if(section==='versions'){
      if(!version)return {items:page.history.map(summary)};
      return page.history.find(v=>v.version===Number(version))??missing();
    }
    if(section==='issues'){
      const referenced=new Set(links(page.body,'issue'));
      const rows=issues.filter(issue=>referenced.has(issue.id)||mentions(issue).has(id));
      return pageBatch(rows.slice(offset),offset);
    }
    return {...summary(page),author:page.author,body:page.body,activity:activity(page),files:page.files};
  }
  const recent=[...pages].sort((a,b)=>b.updated-a.updated||b.id.localeCompare(a.id));
  if(params.has('issue')){
    const number=Number(params.get('issue')), issue=issues.find(i=>i.id===number);
    if(!issue)return pageBatch([],offset);
    const mentioned=mentions(issue);
    const rows=recent.filter(page=>mentioned.has(page.id)||links(page.body,'issue').includes(number));
    return pageBatch(rows.slice(offset).map(summary),offset);
  }
  const groups=[];
  for(const {folder,archived} of pages){
    const group=groups.find(g=>g.folder===folder&&g.archived===archived);
    if(group)group.count++;
    else groups.push({folder,archived,count:1});
  }
  const q=params.get('q')?.trim().toLowerCase()??'';
  const filtered=recent.filter(page=>page.archived===Number(params.get('archived')==='1')&&
    (!params.has('folder')||params.get('folder')===page.folder)&&(!params.get('kind')||params.get('kind')===page.kind)&&
    ([page.title,page.folder,page.body].some(value=>value.toLowerCase().includes(q))||
      savedActivity(page).labels.some(label=>labelKey(label).includes(labelKey(q)))));
  return {...pageBatch(filtered.slice(offset,offset+pageSize+1).map(p=>({...summary(p),excerpt:p.body.slice(0,240),activity:activity(p)})),offset),groups};
}

// The demo store applies this callback to its most recent copy in one IndexedDB transaction.
export function saveDemoPage(state,id,fields,guest,now=Date.now(),uploads=[]){
  const current=state.pages.find(p=>p.id===id);
  if(id&&(!current||current.version!==fields.version))
    fail(409,pageChanged);
  if(current)current.visibility??='members';
  const values=pageValues({...current,...fields}), error=pageError(values);
  if(error)throw Error(error);
  if(current?.archived&&fields.archived!==false)throw Error('Reopen this page before editing.');
  const archived=Number(fields.archived??false);
  if(current&&current.archived===archived&&pageFields.every(key=>current[key]===values[key]))
    return {id,version:current.version};
  const page=current??{id:newPageId(),created:now,author:guest.name,author_id:guest.id,version:0,history:[]};
  if(current){
    page.history.unshift({...summary(current),body:current.body,files:current.files});
    page.history.length=Math.min(previousVersions,page.history.length);
  }else state.pages.push(page);
  const refs=fileRefs(values.body);
  const files=[...uploads,...(page.files??[]),...page.history.flatMap(snapshot=>snapshot.files??[])];
  page.files=[...new Map(files.filter(file=>refs.has(file.ref)).map(file=>[file.ref,file])).values()];
  Object.assign(page,values,{version:page.version+1,updated:now,editor_id:guest.id,editor:guest.name,archived});
  return {id:page.id,version:page.version};
}
