export {defaultStatuses as states} from './issue-workflow.js';
export const colors=['#688bdb','#e7af51','#68b5a0','#8a72ac'];
function report(summary,steps,expected){
  const list=steps.map((step,index)=>`${index+1}. ${step}`).join('\n');
  return `${summary}\n\n### Steps to reproduce\n\n${list}\n\n> Expected — ${expected}`;
}

const examples=[
  {
    title:'Checkout button unresponsive on mobile',area:'Checkout',priority:'High',status:'Open',
    description:report('I tapped **Pay** three times on my phone. The checkout screen never changed.',[
      'Add an item to the cart.',
      'Open *Checkout* on a phone.',
      'Tap **Pay** once.',
    ],'The payment screen opens on the first tap.'),
    comments:['Does this happen with **guest checkout** too?', '**Checked both paths**\n\n- Guest checkout stays on the order summary.\n- Signed-in checkout opens the payment screen.'],
  },
  {
    title:'Password reset email arrives late',area:'Authentication',priority:'Medium',status:'In progress',
    description:report('The reset email took **18 minutes** to arrive. The link expires after **15 minutes**.',[
      'Choose *Forgot password*.',
      'Request a reset and note the time.',
      'Open the link as soon as the email arrives.',
    ],'The link is still valid when the email arrives.'),
    comments:['The mail queue held the message for **17 minutes**. I’ll check the retry schedule.'],
  },
  {
    title:'Dashboard filters reset after refresh',area:'Dashboard',priority:'Medium',status:'Open',
    description:report('Refreshing the traffic dashboard switches **Mobile** back to *All devices*.',[
      'Open the traffic dashboard.',
      'Select *Mobile* in the device filter.',
      'Refresh the page.',
    ],'The filter and chart still show mobile traffic only.'),
    comments:['**Also checked**\n\n- The date range sticks.\n- The device filter resets even with a custom date range.'],
  },
  {
    title:'Incorrect total in exported report',area:'Reporting',priority:'High',status:'Fixed',
    description:report('The export counts **one order twice**. The daily report shows the correct total.',[
      'Open the daily sales report.',
      'Download the *CSV* export.',
      'Compare the sum of the order amounts with the dashboard total.',
    ],'Both totals are **$2,640**.'),
    comments:['**Verified the corrected export**\n\n- Each order appears once.\n- The total matches the dashboard at **$2,640**.'],
  },
  {
    title:'Profile image appears stretched',area:'User profile',priority:'Low',status:'Closed',
    description:report('A **portrait photo** looks wider after I save my profile.',[
      'Upload a `600 × 900` photo.',
      'Save the profile and reopen it.',
    ],'The avatar keeps the proportions shown in the preview.'),
    comments:['**Verified** with portrait and landscape photos. Both match the preview.'],
  },
  {
    title:'Date picker overlaps the footer',area:'Calendar',priority:'Low',status:'Open',
    description:report('On short screens the footer covers the **last week** of the calendar.',[
      'Set the window height to `600px`.',
      'Open *End date* near the bottom of the page.',
      'Try to select the last day of the month.',
    ],'Every date is visible and selectable.'),
    comments:['The **start date** picker opens above the field and stays visible.'],
  },
  {
    title:'Search ignores the selected category',area:'Search',priority:'High',status:'Open',
    description:report('Searching for `apple` under **Produce** also returns bottled juice.',[
      'Choose *Produce* in the category menu.',
      'Search for `apple`.',
    ],'Results contain only items in Produce.'),
    comments:['Applying the category **after** searching filters the results correctly.'],
  },
  {
    title:'Session expires while editing a draft',area:'Authentication',priority:'Medium',status:'In progress',
    description:report('After **30 minutes** of editing, saving sends me to sign-in and loses my changes.',[
      'Open a draft.',
      'Keep typing for `30 min` without leaving the editor.',
      'Choose *Save draft*.',
    ],'I can recover my edits after signing in again.'),
    comments:['I’m testing **draft recovery** when the session ends between saves.'],
  },
  {
    title:'Order total is cut off on mobile',area:'Checkout',priority:'High',status:'In progress',
    description:report('At **320 px**, the delivery fee pushes the total outside the order summary.',[
      'Add two items to the cart.',
      'Choose *Express delivery*.',
      'Open the order summary at `320px`.',
    ],'The full total stays visible without scrolling sideways.'),
    comments:['Adjusted the **delivery row**. Please check the total again.',
      '**Retested on mobile** with Express delivery.\n\n- The fee wraps onto a second line.\n- The total stays aligned at `320px` and `390px`.'],
  },
  {
    title:'Sorting changes the active page',area:'Reporting',priority:'Medium',status:'Open',
    description:report('Sorting by **Amount** takes me back to the first page of orders.',[
      'Open page `3` of the orders report.',
      'Select *Amount* to sort from highest to lowest.',
    ],'The report stays on page `3` after sorting.'),
    comments:['Sorting by **Date** keeps the current page.'],
  },
  {
    title:'Saved view name is truncated',area:'Dashboard',priority:'Low',status:'Closed',
    description:report('The view menu cuts off **long names**, so two weekly reports look identical.',[
      'Save views named `Weekly sales East` and `Weekly sales West`.',
      'Open *Saved views* in the sidebar.',
    ],'The region is visible in both names.'),
    comments:['**Verified** that both names wrap in the narrow sidebar.'],
  },
  {
    title:'Duplicate rows in activity export',area:'Reporting',priority:'High',status:'In progress',
    description:report('The activity export lists **the same event twice** at the page boundary.',[
      'Choose a date range with more than `100` events.',
      'Export *All activity*.',
      'Compare the event IDs on either side of the first page break.',
    ],'Each event ID appears exactly once.'),
    comments:['**Compared two exports**\n\n- A short range has no duplicates.\n- A full week repeats every hundredth event.'],
  },
];
// Keep the existing translation keys for the four illustrated reports.
const translationKeys={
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
  issues.reverse().forEach((i,n)=>{
    const {title,area,priority,status,description,comments}=examples[n%examples.length];
    const person=n%people.length;
    const platform=n>=examples.length?['Safari','Android','Firefox','iOS','Edge'][Math.floor(n/examples.length)-1]:'';
    Object.assign(i,{sample:true,sample_title:title,sample_platform:platform,title:title+(platform?' · '+platform:''),
      area,priority,status,reporter:people[person],reporter_id:person+1,description,files:[],history:[]});
    if(translationKeys[i.id])i.sample_description=translationKeys[i.id];

    const teammate=people[(person+1)%people.length];
    function addEvent(actor,status,minutes,fields={}){
      i.updated=Math.min(now,i.created+minutes*60000);
      i.version=i.history.length+1;
      const event={issue_id:i.id,actor,created:i.updated,version:i.version,status,...fields};
      i.history.unshift(event);
      events.push(event);
    }
    addEvent(i.reporter,'Open',0);
    if(status!=='Open')addEvent(teammate,status,60);
    comments.forEach((comment,index)=>{
      const actor=index===comments.length-1 && (comments.length>1||status!=='In progress')?i.reporter:teammate;
      addEvent(actor,status,100+index*20,{kind:'comment',comment});
    });
  });
  return {issues,events};
}
