import {handoffRefusal} from '../public/issue-workflow.js';

// Keep the existing 0/1 values for projects and archives. Legacy clients see
// their combined switch as on whenever either restriction applies.
const modes=[
  {handoffRule:false,assigneeRule:false,reporterRule:false},
  {handoffRule:true,assigneeRule:true,reporterRule:true},
  {handoffRule:true,assigneeRule:true,reporterRule:false},
  {handoffRule:true,assigneeRule:false,reporterRule:true},
];

export const storedRules=mode=>modes[mode??0];
export const ruleMode=({assigneeRule,reporterRule})=>
  modes.findIndex(rule=>rule.assigneeRule===assigneeRule&&rule.reporterRule===reporterRule);

// Only these settings could invalidate a pending write. Use the same
// permission check for the final SQL guard as for the initial API check.
export const blockedModes=restrictions=>modes.flatMap((rules,index)=>
  handoffRefusal(restrictions,rules)?[index]:[]);

export function readWorkflow({handoff_rule,...workflow}){
  return {...workflow,...storedRules(handoff_rule)};
}
