// Public scenarios use only the fictional tickets returned by sample().
export const sampleScenarios = [
  {context:'Retail checkout launch', area:'Checkout',
    action:'Retest the checkout button on the affected mobile browsers before opening the launch to more customers.'},
  {context:'Account access rollout', area:'Authentication',
    action:'Test delayed password resets and session expiry together. Confirm that a returning customer can complete sign-in.'},
  {context:'Reporting release', area:'Reporting',
    action:'Compare an exported report with its source records. Check duplicate rows and totals before releasing the reporting update.'},
];
const day = 86400000;
const dayStart = time => Math.floor(time/day)*day;

// The compact log contains only a scenario index and its timestamp. Each scenario can be tried once per day.
export function sampleAttempts(value, now) {
  if (!Array.isArray(value)) return [];
  const scenarios = new Set();
  return value.slice(0,sampleScenarios.length).filter(entry=>{
    if (!Array.isArray(entry) || entry.length!==2) return false;
    const [index,time]=entry;
    if (!Number.isInteger(index) || !sampleScenarios[index] || scenarios.has(index)
        || !Number.isSafeInteger(time) || time>now || dayStart(time)!==dayStart(now)) return false;
    scenarios.add(index);
    return true;
  });
}

export function sampleReviewLog(issues, attempts, now) {
  const midnight=dayStart(now);
  return [[0,midnight-5*day],[2,midnight-day],...attempts].map(([index,created],position)=>{
    const scenario=sampleScenarios[index];
    const atReview=issues.filter(i=>i.created<=created).map(i=>({
      ...i,status:i.history.find(event=>event.created<=created)?.status||'Open',
    }));
    const active=atReview.filter(i=>i.status==='Open'||i.status==='In progress');
    const focus=active.filter(i=>i.area===scenario.area);
    const resolved=atReview.length-active.length;
    return {id:position+1,created,author:position<2?'Sample team':'Sample visitor',
      context:scenario.context,snapshot:{total:atReview.length},
      report:{
        health:`${focus.length} active ${scenario.area.toLowerCase()} issues need attention ahead of this milestone.`,
        progress:`${resolved} of ${atReview.length} reported issues were fixed or closed at the time of this review. ${active.length} remained open or in progress.`,
        recommendations:scenario.action,
      }};
  }).reverse();
}
