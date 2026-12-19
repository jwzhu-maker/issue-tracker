export const states=['Open','In progress','Fixed','Closed'];
export const colors=['#688bdb','#e7af51','#68b5a0','#8a72ac'];
const examples=[
 ['Checkout button unresponsive on mobile','Checkout','High','Open'],
 ['Password reset email arrives late','Authentication','Medium','In progress'],
 ['Dashboard filters reset after refresh','Dashboard','Medium','Open'],
 ['Incorrect total in exported report','Reporting','High','Fixed'],
 ['Profile image appears stretched','User profile','Low','Closed'],
 ['Date picker overlaps the footer','Calendar','Low','Open'],
 ['Search ignores the selected category','Search','High','Open'],
 ['Session expires while editing a draft','Authentication','Medium','In progress'],
 ['Unexpected spacing in the order summary','Checkout','Low','Fixed'],
 ['Sorting changes the active page','Reporting','Medium','Open'],
 ['Saved view name is truncated','Dashboard','Low','Closed'],
 ['Duplicate rows in activity export','Reporting','High','In progress']];
// These four issues include screenshots and recordings on the demo overview.
const descriptions={
  61:'On a phone, open checkout and tap Pay three times. Nothing happens. The payment screen should open after the first tap.',
  60:'The reset email arrived 18 minutes after the request. The link only lasts 15 minutes, so it was already expired.',
  59:'Select Mobile in the traffic dashboard and refresh the page. The chart switches back to all devices instead of keeping the filter.',
  58:'The export counts one order twice. The total should be $2,640. The two screenshots show the original and corrected reports.',
};
export const people=['Jamie Chen','Alex Morgan','Priya Shah','Sam Wilson','Maya Patel','Evan Brooks'];
const counts=[3,5,4,7,5,9,6], previous=[2,3,2,4,3,5,3];
export function sample(now=Date.now()){
  const issues=[],events=[];const start=new Date(now);start.setUTCHours(0,0,0,0);
  [...previous,...counts].forEach((n,day)=>{for(let k=0;k<n;k++){
    const id=issues.length+1,at=Math.min(now,+start+(day-13)*86400000+(k+1)*1200000);
    issues.push({id,created:at,updated:at,version:1});}});
  issues.reverse().forEach((i,n)=>{const v=examples[n%examples.length],person=n%people.length;
    const platform=n>=examples.length?['Safari','Android','Firefox','iOS','Edge'][Math.floor(n/examples.length)-1]:'';
    Object.assign(i,{sample:true,sample_title:v[0],sample_platform:platform,title:v[0]+(platform?' · '+platform:''),area:v[1],priority:v[2],status:v[3],reporter:people[person],reporter_id:person+1,description:'During UAT, '+v[0][0].toLowerCase()+v[0].slice(1)+'. This was observed while testing the '+v[1].toLowerCase()+' module.',files:[]});
    if(descriptions[i.id])i.description=i.sample_description=descriptions[i.id];
    const base={issue_id:i.id,actor:i.reporter,created:i.created,version:1,status:'Open'};i.history=[base];events.push(base);
    if(i.status!=='Open'){const update={...base,version:2,status:i.status,created:Math.min(now,i.created+14400000)};events.push(update);i.history.unshift(update);i.version=2;i.updated=update.created;}
  });
  return {issues,events};
}
