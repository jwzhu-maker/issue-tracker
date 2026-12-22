import {isWorkspaceAdmin} from './project-admins.js';

export const deleteWindow=15*60*1000;
export const descriptionMarker='Description changed. Previous description:\n';

export function commentAccess(post,user,now=Date.now()){
  if(!user||post?.kind!=='comment'||post.deleted)return {};
  const own=user.id===post.actor_id;
  const recent=own && now<post.created+deleteWindow;
  return {edit:own,remove:recent||isWorkspaceAdmin(user),reason:!recent};
}

// Fold append-only edits into the original post. The event version remains its
// stable address even after a correction or moderation action.
export function commentHistory(events){
  const posts=new Map(), history=[];
  for(let i=events.length-1;i>=0;i--){
    const event=events[i];
    if(event.kind==='comment'){
      const post={...event};
      if(event.revisions)post.revisions=[...event.revisions];
      posts.set(event.version,post);
      history.push(post);
    }else if(event.kind==='comment-edit'||event.kind==='comment-delete'){
      const post=posts.get(event.comment_version);
      if(!post||post.deleted)continue;
      if(event.kind==='comment-delete'){
        post.comment=null;
        delete post.revisions;
        delete post.edited_at;
        post.deleted={actor:event.actor,actor_id:event.actor_id,created:event.created,reason:event.comment};
      }else{
        if(!post.revisions)post.revisions=[];
        post.revisions.push({comment:post.comment,created:post.edited_at??post.created});
        post.comment=event.comment;
        post.edited_at=event.created;
      }
    }else history.push(event);
  }
  return history.reverse();
}

// Walk newest first. Each saved "before" is the next older edit's "after".
// Only triage entries use the marker. User discussions can quote it verbatim.
export function descriptionChanges(history,current){
  const changes=new Map();
  for(const event of history){
    if(event.kind!=='triage'||!event.comment)continue;
    const offset=('\n'+event.comment).indexOf('\n'+descriptionMarker);
    if(offset<0)continue;
    const before=event.comment.slice(offset+descriptionMarker.length);
    changes.set(event,{note:event.comment.slice(0,offset).trimEnd(),before,after:current});
    current=before;
  }
  return changes;
}

// Keep matching lines as context. Bound the longest-common-subsequence table
// for descriptions containing thousands of short lines.
export function descriptionDiff(before,after){
  const a=before.split(/\r\n?|\n/), b=after.split(/\r\n?|\n/);
  const rows=[];
  let start=0,endA=a.length,endB=b.length;
  while(start<endA&&start<endB&&a[start]===b[start])rows.push([' ',a[start++]]);
  while(start<endA&&start<endB&&a[endA-1]===b[endB-1]){endA--;endB--;}
  const width=endB-start+1,size=width*(endA-start+1);
  const matches=size<=500000?new Uint16Array(size):null;
  const index=(i,j)=>(i-start)*width+j-start;
  if(matches){
    for(let i=endA-1;i>=start;i--){
      for(let j=endB-1;j>=start;j--){
        const k=index(i,j);
        matches[k]=a[i]===b[j]?1+matches[k+width+1]:Math.max(matches[k+width],matches[k+1]);
      }
    }
  }
  let i=start,j=start;
  while(i<endA||j<endB){
    const k=index(i,j);
    if(i<endA&&j<endB&&a[i]===b[j]){rows.push([' ',a[i++]]);j++;}
    else if(i<endA&&(j===endB||!matches||matches[k+width]>=matches[k+1]))rows.push(['-',a[i++]]);
    else rows.push(['+',b[j++]]);
  }
  while(i<a.length)rows.push([' ',a[i++]]);
  return rows;
}
