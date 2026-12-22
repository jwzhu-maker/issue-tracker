import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {issueMessage} from '../server/issue-email-template.mjs';

const workspace={project:'QA & Support',code:'team-qa'};
const issue={number:34,title:'Email <img src=x> & approvals',reporter:'Ada <Admin>',priority:'High',status:'In progress'};

test('alerts display submitted values as text and link only to the workspace issue',()=>{
  const {html,text}=issueMessage('https://tracker.test/api',workspace,'Issue reopened',[['',[issue]]]);
  const {document}=new JSDOM(html).window;
  assert.equal(document.querySelector('img,admin,h2'),null);
  assert.equal(document.querySelector('h1').textContent,'Issue reopened');
  assert.equal(document.querySelectorAll('a').length,1);
  const link=document.querySelector('a');
  assert.equal(link.href,'https://tracker.test/?issue=34&workspace=team-qa');
  assert.match(link.textContent,/View issue #34/);
  assert.ok(text.includes(link.href));
  assert.ok(!document.body.textContent.includes(link.href));
  for(const label of ['QA & Support (team-qa)','Raised by Ada <Admin>',issue.title,'High priority · In progress']){
    assert.ok(text.includes(label));
    assert.ok(document.body.textContent.includes(label));
  }
});

test('digest preserves each reporter, deadline and issue destination',()=>{
  const second={...issue,number:51,reporter:'林',due_date:'2026-12-21',due_time:'10:00'};
  const groups=new Map([['Outstanding assignments',[issue,second]]]);
  const {html,text}=issueMessage('https://tracker.test',workspace,'Daily issue summary',groups,
    {today:'2026-12-20',zone:'Asia/Singapore'});
  const {document}=new JSDOM(html).window;
  assert.equal(document.querySelector('h2').textContent,'Outstanding assignments (2)');
  assert.deepEqual([...document.links].map(a=>a.href),[34,51].map(n=>'https://tracker.test/?issue='+n+'&workspace=team-qa'));
  for(const label of ['2026-12-20 · Asia/Singapore','Raised by 林','Due 2026-12-21 10:00']){
    assert.ok(text.includes(label));
    assert.ok(document.body.textContent.includes(label));
  }
});
