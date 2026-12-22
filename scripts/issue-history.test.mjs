import assert from 'node:assert/strict';
import test from 'node:test';
import {commentAccess,descriptionChanges,descriptionDiff,descriptionMarker} from '../public/issue-history.js';

test('the deletion window ends exactly fifteen minutes after the original post',()=>{
  const author={id:1,role:'reporter'},admin={id:2,role:'project-admin'};
  const post={actor_id:1,kind:'comment',created:100,edited_at:900099};
  assert.equal(commentAccess(post,author,900099).remove,true);
  assert.deepEqual(commentAccess(post,author,900100),{edit:true,remove:false,reason:true});
  assert.equal(commentAccess(post,admin,101).edit,false);
  assert.equal(commentAccess(post,admin,101).reason,true);
  assert.equal(commentAccess(post,{...author,role:'admin'},900100).reason,true);
  assert.deepEqual(commentAccess({...post,deleted:{}},admin),{});
  for(const kind of ['status','deletion','build','evidence','triage','comment-edit']){
    assert.deepEqual(commentAccess({...post,kind},author,101),{});
    assert.deepEqual(commentAccess({...post,kind},admin,101),{});
  }
});

test('diffs preserve both versions with repeated lines, blank lines and large inputs',()=>{
  for(const [before,after] of [
    ['one\n\ntwo\none\nthree','one\ntwo\n\nthree'],
    ['a\nb','a'],['a','a\nb'],['abc','xyz'],['x\n'.repeat(5000),'y\n'.repeat(5000)],
  ]){
    const rows=descriptionDiff(before,after);
    const without=sign=>rows.filter(([mark])=>mark!==sign).map(([,text])=>text).join('\n');
    assert.equal(without('+'),before);
    assert.equal(without('-'),after);
  }
  const quoted='First line\n'+descriptionMarker+'quoted';
  const [change]=descriptionChanges([{kind:'triage',comment:descriptionMarker+quoted}],'latest').values();
  assert.deepEqual(change,{note:'',before:quoted,after:'latest'});
});
