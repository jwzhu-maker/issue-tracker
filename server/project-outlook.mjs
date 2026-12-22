import {resolutionLabel} from '../public/issue-workflow.js';
import {trackerAiOptions} from './ai-model.mjs';
const day = 86400000;
const utcDate = time => new Date(time).toISOString().slice(0, 10);

// A second fix after reopening is new work. Confirming a fix, uploading evidence
// and closing an issue by deletion do not contribute to resolution throughput.
export const resolutionTransition = `e.kind='status' AND e.status IN ('Fixed','Closed') AND
  coalesce((SELECT prev.status FROM events prev WHERE prev.issue_id=i.id AND prev.kind IN ('status','deletion')
    AND prev.version<e.version ORDER BY prev.version DESC LIMIT 1),'Open') NOT IN ('Fixed','Closed')`;

export function projectOutlook(project, snapshot, counts, resolutions, modules) {
  const subtotal = group => Object.values(group).reduce((sum, count) => sum + count, 0);
  const label=resolutionLabel(project.projectType), verb=label.toLowerCase();
  const fixed = subtotal(counts.Fixed), closed = subtotal(counts.Closed);
  const active=Object.entries(counts).filter(([s])=>!['Fixed','Closed'].includes(s));
  const backlog=active.reduce((n,[,group])=>n+subtotal(group),0);
  const high=active.reduce((n,[,group])=>n+group.High,0);
  const total = fixed + closed + backlog;
  const days = Math.max(1, Math.floor(snapshot / day) - Math.floor(project.created / day) + 1);
  const resolvedPerDay = resolutions / days;
  let forecast;
  if (!project.deadline) forecast = 'Set a project deadline in Workspace settings to assess the current backlog.';
  else if (!total) forecast = 'No issues have been raised yet. There is no backlog to forecast.';
  else if (!backlog) forecast = `All tracked issues are currently ${verb} or closed.`;
  else {
    const daysLeft = (Date.parse(project.deadline + 'T00:00:00Z') + day - snapshot) / day;
    if (daysLeft <= 0) forecast = 'Deadline passed with work still outstanding.';
    else if (!resolutions) forecast = 'Insufficient history. No resolutions have been recorded yet.';
    else {
      const daysNeeded = backlog / resolvedPerDay;
      const verdict = daysNeeded < daysLeft ? 'On track' : 'At risk';
      forecast = `${verdict} for the current backlog. About ${daysNeeded.toFixed(1)} days of work at the recorded pace, with ${daysLeft.toFixed(1)} days until the deadline ends (UTC).`;
    }
  }
  let comments = total ? `${fixed + closed} of ${total} issues are ${verb} or closed. ${backlog} remain, including ${high} high priority.` : 'No issues have been raised in this project.';
  if (modules.length) comments += ' Largest outstanding module groups: ' + modules.map(({module, n}) => `${module} (${n})`).join(', ') + '.';
  return {
    'Project start (UTC)': utcDate(project.created),
    'Calendar days (inclusive)': days,
    'Issues raised': total,
    'Average issues raised per day': total / days,
    'Resolution events': resolutions,
    'Average issues resolved per day': resolvedPerDay,
    [`Currently ${verb}`]: fixed,
    'Currently closed': closed,
    [`${label} or closed`]: fixed + closed,
    'Outstanding issues': backlog,
    'Project deadline (UTC)': project.deadline || 'Not set',
    'Deadline assessment': forecast,
    'Forecast assumptions': 'Current backlog only. Assumes the lifetime resolution pace continues, with no new or reopened issues.',
    'Counting method': `Daily averages include every UTC calendar day from project start through export. A move into ${label} or Closed counts once per resolution, including a new resolution after reopening. Deletion can close an issue without counting as a resolution.`,
    'Project comments': comments,
  };
}

export async function aiProjectComments(apiKey, metrics, counts) {
  if (!apiKey) return 'Unavailable. AI analysis is not configured for this site.';
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: {Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        ...trackerAiOptions, max_completion_tokens: 200,
        messages: [
          {role: 'system', content: 'Write a short project review in plain English using only the supplied aggregate issue statistics. Describe progress and the most important remaining risk or next action. Respect the supplied deadline assessment and its scope. Do not speculate about causes or untracked work.'},
          {role: 'user', content: JSON.stringify({metrics, counts})},
        ],
      }),
    });
    if (response.ok) {
      const choice = (await response.json()).choices?.[0];
      const content = choice?.message?.content;
      if (choice?.finish_reason === 'stop' && typeof content === 'string' && content.trim())
        return content.trim().replace(/\s+/g, ' ');
    }
  } catch {
    // Keep the numeric report downloadable during provider errors and timeouts.
  }
  return 'Unavailable for this export. See Project comments for the issue summary.';
}
