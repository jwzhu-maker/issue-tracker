import {fileRefs} from './knowledge-media.js';
import {newPageId,pageBatch,pageError,pageFields,pageValues,previousVersions,trackerLink} from './knowledge-model.js';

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
    if(section==='versions'){
      if(!version)return {items:page.history.map(summary)};
      return page.history.find(v=>v.version===Number(version))??missing();
    }
    if(section==='issues'){
      const referenced=new Set(links(page.body,'issue'));
      const rows=issues.filter(issue=>referenced.has(issue.id)||mentions(issue).has(id));
      return pageBatch(rows.slice(offset),offset);
    }
    return {...summary(page),author:page.author,body:page.body,files:page.files};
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
    [page.title,page.folder,page.body].some(value=>value.toLowerCase().includes(q)));
  return {...pageBatch(filtered.slice(offset).map(p=>({...summary(p),excerpt:p.body.slice(0,240)})),offset),groups};
}

// The demo store applies this callback to its most recent copy in one IndexedDB transaction.
export function saveDemoPage(state,id,fields,guest,now=Date.now(),uploads=[]){
  const current=state.pages.find(p=>p.id===id);
  if(id&&(!current||current.version!==fields.version))
    throw Object.assign(Error('This page changed. Open the latest version before saving.'),{status:409});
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
