import {priorities} from './issue-options.js';

export const maxViews=30, viewNameLimit=60;
const orders=['newest','updated','priority'], layouts=['list','board'];
const creationPresets=['today','yesterday','week','month'];
const isDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T00:00:00Z'));
const texts=(value,most,length)=>Array.isArray(value)&&value.length<=most&&
  value.every(item=>typeof item==='string'&&item&&item.length<=length);

function creation(value){
  if(value===null)return null;
  if(typeof value!=='object')return undefined;
  const {mode,from,to,days}=value;
  // A preset such as "Last 7 days" is counted again from the day the view is opened.
  if(creationPresets.includes(mode))return {mode};
  if(mode==='range'&&isDay(from)&&isDay(to)&&from<=to)return {mode,from,to};
  if(mode==='specific'&&Array.isArray(days)&&days.length&&days.length<=100&&days.every(isDay))return {mode,days:[...new Set(days)].sort()};
  return undefined;
}

// Copy only the known parts of a saved view, or return null when a part is missing or invalid. The API
// checks a view before storing it, and the page checks it again before applying it.
export function issueView(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {status,priority,area,due,assignment,reporter,created,excludeReporters,q,order,layout}=value;
  const range=creation(created);
  const person=id=>/^[1-9]\d{0,15}$/.test(id);
  if(!texts(status,60,60)||!texts(area,200,60)||!texts(priority,3,10)||!priority.every(item=>priorities.includes(item))||
    !texts(due,1,4)||due.some(item=>item!=='none')||!texts(assignment,200,16)||!assignment.every(id=>id==='mine'||id==='none'||person(id))||
    !texts(reporter,200,16)||!reporter.every(person)||range===undefined||typeof excludeReporters!=='boolean'||
    typeof q!=='string'||q.length>512||!orders.includes(order)||!layouts.includes(layout))return null;
  return {status:[...status],priority:[...priority],area:[...area],due:[...due],assignment:[...assignment],reporter:[...reporter],
    created:range,excludeReporters,q:q.trim(),order,layout};
}
