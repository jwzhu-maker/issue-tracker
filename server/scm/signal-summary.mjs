import {sourceHash} from './signal-policy.mjs';

// Only accept complete responses. A truncated set can hide the failed check,
// a dismissal, or the replacement run that supersedes an old success.
export function incomplete(){
  throw Object.assign(Error('Incomplete repository signal'),{reason:'incomplete'});
}
export function sameHead(actual,expected){
  if(!expected||sourceHash(actual)!==expected)
    throw Object.assign(Error('Source revision changed'),{reason:'revision'});
}
export async function collect(read){
  const results=[];
  for(let page=1;page<=2;page++){
    const data=await read(page);
    const items=data?.items;
    if(!Array.isArray(items)||items.length>100)incomplete();
    results.push(...items);
    if(!(data.more??(items.length===100)))return results;
  }
  incomplete();
}

export const timestamp=value=>Date.parse(value)||0;
export const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;

export function reviews({approvals,changes=0,previous=0,required,satisfied,updated=0},url){
  if(![approvals,changes,previous].every(count)||(required!=null&&!count(required)))incomplete();
  const state=changes?'changes_requested':satisfied===false||required>approvals?'pending':
    approvals?'approved':previous?'outdated':'pending';
  return {state,approvals,changes,previous,...(count(required)?{required}:{}),
    ...(typeof satisfied==='boolean'?{satisfied}:{}),updated,url};
}

export const checkStates=['failed','pending','cancelled','unknown','skipped','passed'];
export function checks(items,url,overall,required){
  const counts={};
  let updated=0;
  for(const item of items){
    const state=checkStates.includes(item.state)?item.state:'unknown';
    counts[state]=(counts[state]||0)+1;
    updated=Math.max(updated,item.updated||0);
  }
  // A pipeline can be pending or blocked even if all returned jobs have passed.
  // A skipped run alone, no results, or a missing state never means success.
  let state=checkStates.find(k=>counts[k])||'unknown';
  if(overall&&checkStates.includes(overall)&&checkStates.indexOf(overall)<checkStates.indexOf(state))state=overall;
  if(counts.passed&&state==='skipped'&&(!overall||overall==='passed'))state='passed';
  return {state,total:items.length,failed:counts.failed||0,pending:counts.pending||0,
    cancelled:counts.cancelled||0,skipped:counts.skipped||0,passed:counts.passed||0,
    ...(count(required)?{required}:{}),updated,url};
}
