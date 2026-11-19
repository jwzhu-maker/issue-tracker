import {t, tf} from './i18n.js';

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

// Older tabs may contain several scenarios. Keep the first valid choice for today.
export function sampleAttempts(value, now) {
  if (!Array.isArray(value)) return [];
  const first=value.find(entry=>{
    if (!Array.isArray(entry) || entry.length!==2) return false;
    const [index,time]=entry;
    return Number.isInteger(index) && Boolean(sampleScenarios[index])
      && Number.isSafeInteger(time) && time<=now && dayStart(time)===dayStart(now);
  });
  return first?[first]:[];
}

export function sampleReviewLog(issues, attempts, now, language='en') {
  const midnight=dayStart(now);
  return [[0,midnight-5*day],[2,midnight-day],...attempts].map(([index,created],position)=>{
    const scenario=sampleScenarios[index];
    const atReview=issues.filter(i=>i.created<=created).map(i=>({
      ...i,status:i.history.find(event=>event.created<=created)?.status||'Open',
    }));
    const active=atReview.filter(i=>i.status==='Open'||i.status==='In progress');
    const focus=active.filter(i=>i.area===scenario.area);
    const resolved=atReview.length-active.length;
    return {id:position+1,created,author:t(position<2?'Sample team':'Sample visitor',language),
      context:t(scenario.context,language),snapshot:{total:atReview.length},
      report:{
        health:tf('Before this milestone, review the active issues in {area} ({count}).',
          {area:t(scenario.area,language),count:focus.length},language),
        progress:tf('{resolved} of {total} reported issues were fixed or closed at the time of this review. {active} remained open or in progress.',
          {resolved,total:atReview.length,active:active.length},language),
        recommendations:t(scenario.action,language),
      }};
  }).reverse();
}
