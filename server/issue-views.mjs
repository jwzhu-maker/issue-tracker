import {issueView,maxViews,viewNameLimit} from '../public/issue-views.js';

const shown=row=>({id:row.id,name:row.name,view:JSON.parse(row.view)});

// A member's own saved views of All issues.
export async function issueViews({sql,fail,limit,user,method,id,guard,readBody}){
  if(id===undefined&&method==='GET'){
    const {results}=await sql('SELECT id,name,view FROM issue_views WHERE user_id=? ORDER BY name COLLATE NOCASE',user.id).all();
    return results.map(shown);
  }
  if(method!==(id===undefined?'POST':'DELETE'))fail(405,'Unsupported saved view operation.');
  await limit('issue-view:'+user.id,60,600000);
  if(id!==undefined){
    const removed=await sql(`DELETE FROM issue_views WHERE id=? AND user_id=? AND ${guard.sql}`,id,user.id,...guard.args).run();
    if(!removed.meta.changes)fail(404,'Saved view not found.');
    return {ok:true};
  }
  const body=await readBody(), name=typeof body.name==='string'?body.name.trim():'';
  if(!name||name.length>viewNameLimit)fail(400,'Enter a valid view name (up to 60 characters).');
  const view=issueView(body.view);
  if(!view)fail(400,'This view has a filter that cannot be saved.');
  // Saving under a name that is already used replaces that view.
  const saved=await sql(`INSERT INTO issue_views(user_id,name,view) SELECT ?1,?2,?3
    WHERE ((SELECT count(*) FROM issue_views WHERE user_id=?1)<?4
      OR EXISTS (SELECT 1 FROM issue_views WHERE user_id=?1 AND name=?2 COLLATE NOCASE)) AND ${guard.sql}
    ON CONFLICT(user_id,name COLLATE NOCASE) DO UPDATE SET name=excluded.name,view=excluded.view RETURNING id,name,view`,
    user.id,name,JSON.stringify(view),maxViews,...guard.args).first();
  if(!saved)fail(409,'You can keep up to 30 saved views. Delete one before saving another.');
  return shown(saved);
}
