// Provider modules construct paths. Never follow response links with credentials.
const origins={
  github:'https://api.github.com',
  githubLogin:'https://github.com',
  gitlab:'https://gitlab.com/api/v4',
  bitbucket:'https://api.bitbucket.org/2.0',
};

export const positive=n=>Number.isSafeInteger(n)&&n>0;
export const denied=error=>[301,302,303,307,308,401,403,404,410,422].includes(error.status);
export const pageSize=50;

// Count outbound calls without recording their URLs, headers or responses.
export const measured=(read,metrics)=>metrics?(...args)=>{
  metrics.requests++;
  return read(...args);
}:read;

export async function request(provider,path,headers,body){
  // Workers support manual and follow. Keep credentials on the original host
  // and reject a redirect through the non-2xx path below.
  const response=await fetch(origins[provider]+path,{
    method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{'User-Agent':'issue-tracker-scm',Accept:'application/json','Content-Type':'application/json',...headers},
    body:body?JSON.stringify(body):undefined,
  });
  if(!response.ok){
    const after=response.headers.get('retry-after');
    const limited=response.status===429||(response.status===403&&
      (after!==null||response.headers.get('x-ratelimit-remaining')==='0'));
    const reset=Number(response.headers.get('x-ratelimit-reset'))*1000-Date.now();
    const wait=/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-Date.now();
    throw Object.assign(Error('Provider request failed'),{status:limited?429:response.status,
      retry:limited?Math.min(86400000,Math.max(0,wait||reset||0)):0});
  }
  return response.json();
}

export function accessToken(value,fail){
  if(typeof value!=='string'||!/^[\x21-\x7e]{8,2048}$/.test(value))fail(400,'Enter a repository access token.');
  return value;
}

export function page(items,normalize,more=items?.length===pageSize){
  if(!Array.isArray(items)||items.length>pageSize)throw Error('Invalid provider page');
  const rows=[];
  let invalid=0;
  for(const item of items){
    try{rows.push(normalize(item));}
    catch(error){
      if(denied(error))throw error;
      invalid++;
    }
  }
  return {items:rows,invalid,more:Boolean(more)};
}
