import {sourceHash} from './signal-policy.mjs';

// The PR lease and new evidence are committed together. A connection whose
// owner has not opted in keeps exactly the Phase 1/2 projection.
export const evidenceFields=`(head,destination,merged_commit,merged_at,requested)=(
  SELECT ?,?,?,
    CASE WHEN ? THEN coalesce(?,CASE WHEN head=? THEN
      CASE WHEN json_extract(snapshot,'$.state') IN ('Open','Draft') THEN ? ELSE merged_at END END) END,
    CASE WHEN c.reviews=1 THEN ? END
  FROM scm_policies b JOIN scm_connections c ON c.id=b.connection
  WHERE b.connection=scm_pulls.binding AND c.state='active' AND c.lifecycle=scm_pulls.lifecycle)`;

export function evidenceValues(env,pr,now){
  const {destination,mergedCommit,mergedAt,requested}=pr.workflow||{};
  const head=env.SCM_WORKFLOWS==='false'?null:sourceHash(pr.source);
  const merged=pr.state==='Merged'&&!!head;
  // A PR's last activity time can be a later comment. Without a trusted
  // merge time only an observed open-to-merged transition starts a new rule.
  return [head,head&&typeof destination==='string'&&destination.length<=255?destination:null,
    merged?sourceHash(mergedCommit):null,Number(merged),
    Number.isSafeInteger(mergedAt)&&mergedAt>0?mergedAt:null,head,now,
    head&&pr.state==='Open'&&requested===true?1:0];
}
