import {issueTarget} from '../issue-reads.mjs';
import {positive} from './http.mjs';

export const projects="(SELECT id,workspace,delete_at FROM workspace_lifecycle UNION ALL SELECT 0,'issue-tracker',NULL)";

export function references(...fields){
  const keys=new Map();
  for(const field of fields){
    for(const [,code,digits] of field.matchAll(/(?:^|[^a-z0-9_-])([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-(\d+)(?![a-z0-9_])/gi)){
      const number=Number(digits);
      if(number>0&&Number.isSafeInteger(number)&&code.length<=32)
        keys.set(code.toLowerCase()+'-'+number,{code:code.toLowerCase(),number});
      if(keys.size>64)throw Error('Too many issue references');
    }
  }
  return [...keys.values()];
}

export function matches(snapshot){
  if(!positive(Number(snapshot.number))||typeof snapshot.title!=='string'||snapshot.title.length>4096||
    typeof snapshot.branch!=='string'||snapshot.branch.length>2048||typeof snapshot.author!=='string'||
    snapshot.author.length>512||!['Draft','Open','Merged','Closed'].includes(snapshot.state))
    throw Error('Invalid pull request');
  return references(snapshot.title,snapshot.branch);
}

export function linkStatements(db,snapshot,where,args){
  const keys=matches(snapshot);
  return [
    db.prepare(`DELETE FROM scm_links WHERE pull IN (SELECT id FROM scm_pulls WHERE ${where})`).bind(...args),
    db.prepare(`INSERT OR IGNORE INTO scm_links(issue,pull,code)
      SELECT i.id,p.id,c.code FROM (SELECT * FROM scm_pulls WHERE ${where}) p
      JOIN ${projects} l ON p.lifecycle=l.id AND p.workspace=l.workspace
      JOIN workspace_codes c ON c.workspace=l.workspace JOIN json_each(?) k ON c.code=json_extract(k.value,'$.code')
      JOIN issues i ON i.workspace=l.workspace AND i.id=(${issueTarget('c.workspace',"json_extract(k.value,'$.number')")})
      WHERE l.delete_at IS NULL`).bind(...args,JSON.stringify(keys)),
  ];
}
