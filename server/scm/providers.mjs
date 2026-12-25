import {projects} from './links.mjs';
import {codecommit} from './codecommit.mjs';
import {github} from './github.mjs';
import {gitlab} from './gitlab.mjs';
import {bitbucket} from './bitbucket.mjs';
import {managedEnabled,seal,unseal} from './security.mjs';

// Adapters identify destinations, verify provider credentials, authenticate hooks,
// and normalize authoritative PR snapshots. No provider controls tracker tenancy.
export const providers=new Map([['github',github],['gitlab',gitlab],['bitbucket',bitbucket],['codecommit',codecommit]]);
export {projects};
export const activeProject=`EXISTS (SELECT 1 FROM ${projects} project WHERE project.id=scm_connections.lifecycle
  AND project.workspace=scm_connections.workspace AND project.delete_at IS NULL)`;

export function enabledProviders(env,workspace){
  if(!managedEnabled(env,workspace))return [];
  const enabled=env.SCM_PROVIDERS?.split(',').map(v=>v.trim());
  return Array.from(providers).filter(([id,adapter])=>(!enabled||enabled.includes(id))&&adapter.configured(env))
    .map(([id])=>id);
}

export function operatorRepositories(env){
  if(!env.SCM_REPOSITORIES)return [];
  const config=JSON.parse(env.SCM_REPOSITORIES);
  if(!Array.isArray(config))throw Error('Invalid SCM configuration');
  return config.map(r=>{
    const adapter=providers.get(r.provider);
    if(!adapter?.valid?.(r)||!Number.isSafeInteger(r.lifecycle)||!Array.isArray(r.readers)||
      !r.readers.every(Number.isSafeInteger))throw Error('Invalid SCM repository');
    return {...r,adapter,binding:adapter.identity(r)};
  });
}

export async function repository(env,row){
  if(!enabledProviders(env,row.workspace).includes(row.provider))return null;
  const credentials=await unseal(env,row);
  if(credentials.previous){
    // A key rollover can race a token replacement. Never write the old token back.
    const encrypted=await seal(env,row,credentials.value);
    await env.DB.prepare('UPDATE scm_connections SET credentials=? WHERE id=? AND credentials=? AND epoch=?')
      .bind(encrypted,row.id,row.credentials,row.epoch).run();
  }
  return {...row,...credentials.value,adapter:providers.get(row.provider),binding:row.id,
    repository:row.provider==='github'?Number(row.repository):row.repository};
}
