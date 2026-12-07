// Which commit the page (frontend) and the API (backend) were built from. They are published
// separately, Vercel on every push and Sites hourly, so for a while they can differ.
const commitPattern=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const short=commit=>commitPattern.test(commit??'')?commit.slice(0,7):null;

export function pageBuild(doc=globalThis.document){
  const read=name=>doc?.querySelector?.(`meta[name="${name}"]`)?.getAttribute('content')||null;
  const commit=read('build-commit');
  // Only a full SHA is reported: the API refuses anything else as a report's web_commit.
  return {commit:commitPattern.test(commit??'')?commit:null,builtAt:read('build-time')};
}

// The builds an issue was reported from: its web page and the API that stored it.
export function issueBuild(issue){
  const web=short(issue?.web_commit), api=short(issue?.api_commit);
  if(!web && !api) return null;
  return {
    text:web===api?web:`Web ${web??'?'} · API ${api??'?'}`,
    title:[`Web ${issue.web_commit??'unknown'}`,`API ${issue.api_commit??'unknown'}`].join('\n'),
  };
}

export function buildLabel(frontend,backend){
  const web=short(frontend?.commit), api=short(backend?.commit);
  if(!web && !api) return null;
  const differ=Boolean(web && api && frontend.commit!==backend.commit);
  const detail=(name,build,abbreviated)=>abbreviated
    ? `${name} ${build.commit}${build.builtAt?' built '+build.builtAt:''}`
    : `${name} build unknown`;
  return {
    text:web===api?`Build ${web}`:`Web ${web??'?'} · API ${api??'?'}`,
    title:[detail('Web',frontend,web),detail('API',backend,api),
      ...(differ?['The web page and the API come from different commits.']:[])].join('\n'),
    differ,
  };
}
