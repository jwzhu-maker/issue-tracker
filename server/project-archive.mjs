import {mediaTypes} from '../public/knowledge-media.js';
import {isRelation} from '../public/issue-links.js';
import {isPageId,pageError,positiveInteger} from '../public/knowledge-model.js';
import {labelKey,reactions,validAnchor,validComment,validLabel} from '../public/knowledge-activity.js';
import {hasHiddenCharacters} from './hidden-characters.mjs';
import {storedRules} from './status-rules.mjs';
import {statusListError,resolutionLabels} from '../public/issue-workflow.js';
import {maxVideoMiB,MiB} from '../public/upload-limits.js';
import {attachmentFallback,projectArchiveFields} from './project-export.mjs';

const decoder=new TextDecoder('utf-8',{fatal:true});
const parseJSON=data=>JSON.parse(decoder.decode(data));
const activityTables={pageReaders:'knowledge_readers',pageLabels:'knowledge_labels',
  pageReactions:'knowledge_reactions',pageComments:'knowledge_comments'};
export const tables={members:'users',aliases:'workspace_codes',workAreas:'workspace_work_areas',
  knowledge:'knowledge_pages',pageHistory:'knowledge_history',pageLinks:'knowledge_links',pageFiles:'knowledge_files',...activityTables,
  reviews:'project_reviews',issues:'issues',events:'events',links:'issue_links',files:'files',settings:'workspace_limits',
  fixDays:'reporter_fix_days',deadlineEmails:'deadline_emails',lifecycle:'workspace_lifecycle'};
const block=512;
const maxEntryBytes=maxVideoMiB*MiB;
// Preserve the identifier format accepted by the legacy and current file API.
const attachmentId=/^[0-9a-f-]{36}$/;

async function readAt(file,position,length){
  const bytes=new Uint8Array(length);
  for(let n=0;n<length;){
    const {bytesRead}=await file.read(bytes,n,length-n,position+n);
    if(!bytesRead)throw Error('Truncated archive');
    n+=bytesRead;
  }
  return bytes;
}

function parseHeader(header){
  const name=decoder.decode(header.subarray(0,100)).split('\0')[0];
  const size=decoder.decode(header.subarray(124,136)).replace(/[ \0]+$/,'');
  const checksum=parseInt(decoder.decode(header.subarray(148,156)),8);
  const sum=header.reduce((total,b,index)=>total+(index>=148&&index<156?32:b),0);
  // Type 0 is a regular file. Type x is a PAX extended header naming the next file.
  if(sum!==checksum || decoder.decode(header.subarray(257,262))!=='ustar' || ![48,120].includes(header[156]) || !/^[0-7]+$/.test(size))
    throw Error('Invalid project TAR header');
  const length=parseInt(size,8);
  if(length>maxEntryBytes)throw Error('Archive entry exceeds the supported size');
  return {name,length,pax:header[156]===120};
}

// Version 1 stored the permanent workspace key only inside project-owned rows.
async function legacyWorkspace(file,offset,total,publicCode){
  while(offset<total){
    const header=await readAt(file,offset,block);
    if(header.every(byte=>byte===0))break;
    const {name,length}=parseHeader(header);
    if(/^(issues|settings|workAreas|reviews)\/1\.json$/.test(name)){
      const rows=parseJSON(await readAt(file,offset+block,length));
      if(typeof rows[0]?.workspace==='string')return rows[0].workspace;
    }
    offset+=block+Math.ceil(length/block)*block;
  }
  return publicCode;
}

// Accept exactly one record, "<length> path=<name>\n", as the exporter writes it.
function paxPath(data){
  const text=decoder.decode(data), match=/^([1-9]\d*) path=([^\n]+)\n$/.exec(text);
  if(!match || Number(match[1])!==data.length || !text.isWellFormed())throw Error('Invalid PAX header');
  return match[2];
}

function validateProject(project){
  if(![1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20].includes(project?.formatVersion) || !/^[a-z][a-z0-9-]{0,31}$/.test(project.workspace) ||
    !/^[a-z][a-z0-9-]{0,31}$/.test(project.code) || !Number.isSafeInteger(project.created))
    throw Error('Invalid project export metadata');
}

const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
function validActivity(section,row){
  if(!isPageId(row?.page_id)||!['members','admins'].includes(row.visibility))return false;
  if(section==='pageReaders')return positiveInteger(row.user_id)&&(row.read_version===0||positiveInteger(row.read_version));
  if(section==='pageLabels')return validLabel(row.label,hasHiddenCharacters)&&row.key===labelKey(row.label);
  if(section==='pageReactions')return positiveInteger(row.user_id)&&typeof row.reaction==='string'&&Object.hasOwn(reactions,row.reaction);
  return isPageId(row.id)&&positiveInteger(row.author_id)&&positiveInteger(row.version)&&time(row.created)&&
    (row.parent_id===null||isPageId(row.parent_id))&&(row.comment===null||validComment(row.comment))&&
    (row.anchor===null||row.comment!==null&&row.parent_id===null&&typeof row.anchor==='string'&&validAnchor(JSON.parse(row.anchor)));
}

function normalizeRecord(section,row,project){
  if(project.formatVersion===1){
    if(section==='members'){
      const external=['issue-tracker','uat'].includes(project.workspace) && row.name==='Issue-tracker feedback' && row.email==='' && row.blocked===3;
      row={...row,workspace:external?':feedback':project.workspace,locale:null};
    }
    if(section==='issues')row={request_hash:null,...row};
    if(section==='settings')row={reporter_digest_hour:-1,unresolved_days:30,...row};
  }
  if(project.formatVersion<11 && section==='events'){
    if(Object.hasOwn(row,'comment_version'))throw Error('Unexpected record fields in events');
    row={...row,comment_version:null};
  }
  if(project.formatVersion<9 && (section==='members'||section==='issues')){
    const defaults=section==='issues'?{assigned_at:null}:
      {issue_mail:null,digest_zone:'UTC',digest_hour:9,digest_day:null,digest_retry:0};
    if(Object.keys(defaults).some(key=>Object.hasOwn(row,key)))throw Error('Unexpected record fields in '+section);
    row={...row,...defaults};
  }
  if(section==='members'){
    if(project.formatVersion<19){
      if(Object.hasOwn(row,'knowledge_mail'))throw Error('Unexpected record fields in members');
      row={...row,knowledge_mail:null};
    }
    if(![null,0,1].includes(row.knowledge_mail))throw Error('Invalid Knowledge email preference');
    if(project.formatVersion<13){
      if(Object.hasOwn(row,'first_admin'))throw Error('Unexpected record fields in members');
      row={...row,first_admin:0};
    }
    if(row.first_admin!==0 && !(row.first_admin===1 && row.role==='admin'))throw Error('Invalid first administrator');
  }
  // Issues exported before version 4 have no recorded build.
  if(project.formatVersion<4 && section==='issues'){
    if(['web_commit','api_commit'].some(key=>Object.hasOwn(row,key)))throw Error('Unexpected record fields in issues');
    row={...row,web_commit:null,api_commit:null};
  }
  if(project.formatVersion<8 && ['issues','events'].includes(section)){
    if(Object.hasOwn(row,'fixed_in_build_version'))throw Error('Unexpected record fields in '+section);
    row={...row,fixed_in_build_version:null};
  }
  if(project.formatVersion<7 && section==='issues'){
    if(Object.hasOwn(row,'build_version'))throw Error('Unexpected record fields in issues');
    row={...row,build_version:null};
  }
  // The issue workflow rule was added in version 5. Earlier archives restore with it off, as the project had it.
  if(section==='workAreas'){
    if(project.formatVersion<12){
      if(Object.hasOwn(row,'resolution_label'))throw Error('Unexpected record fields in workAreas');
      row={...row,resolution_label:null};
    }
    if(row.resolution_label!==null&&!resolutionLabels.includes(row.resolution_label))throw Error('Invalid resolution label');
  }
  if(project.formatVersion<10 && section==='workAreas'){
    if(Object.hasOwn(row,'statuses'))throw Error('Unexpected record fields in workAreas');
    row={...row,statuses:null};
  }
  if(section==='workAreas'&&project.formatVersion>=5&&(!Number.isInteger(row.handoff_rule)||!storedRules(row.handoff_rule)))throw Error('Invalid project workflow');
  if(section==='workAreas'&&row.statuses!==null&&statusListError(JSON.parse(row.statuses),storedRules(row.handoff_rule)))
    throw Error('Invalid project statuses');
  if(project.formatVersion<5 && section==='workAreas'){
    if(Object.hasOwn(row,'handoff_rule'))throw Error('Unexpected record fields in workAreas');
    row={...row,handoff_rule:0};
  }
  if(project.formatVersion<6 && section==='files'){
    if(Object.hasOwn(row,'bmp_source_id'))throw Error('Unexpected record fields in files');
    row={...row,bmp_source_id:null};
  }
  if(section==='pageFiles'&&(project.formatVersion<20||!isPageId(row.page_id)||!isPageId(row.ref)||
    !positiveInteger(row.version)||!positiveInteger(row.size)||typeof row.name!=='string'||row.name.length>180||
    (row.type!=='application/octet-stream'&&!mediaTypes.has(row.type))))throw Error('Invalid Knowledge attachment');
  if(section==='links' && (project.formatVersion<14 || !isRelation(row?.kind) || !(row.source<row.target)))
    throw Error('Invalid issue link');
  if(section==='pageComments'&&project.formatVersion===17){
    if(!row||Object.hasOwn(row,'parent_id')||row.comment===null)throw Error('Invalid Knowledge comment');
    row={...row,parent_id:null};
  }
  if(Object.hasOwn(activityTables,section)&&(project.formatVersion<17||!validActivity(section,row)))
    throw Error('Invalid Knowledge activity');
  if(['knowledge','pageHistory','pageLinks'].includes(section)){
    if(project.formatVersion<15||!row||!isPageId(section==='knowledge'?row.id:row.page_id))
      throw Error('Invalid Knowledge record');
    if(project.formatVersion<16&&section!=='pageLinks'){
      if(Object.hasOwn(row,'visibility'))throw Error('Unexpected record fields in '+section);
      row={...row,visibility:'members'};
    }
    if(section==='pageLinks'){
      if(!positiveInteger(row.issue_id)||!Number.isSafeInteger(row.source)||row.source< -1)
        throw Error('Invalid Knowledge link');
    }else if(pageError(row,hasHiddenCharacters)||!positiveInteger(row.version)||!positiveInteger(row.editor_id)||
      !time(row.updated)||![0,1].includes(row.archived)||
      (section==='knowledge'&&(!positiveInteger(row.author_id)||!time(row.created))))
      throw Error('Invalid Knowledge page');
  }
  const fields=projectArchiveFields[section];
  if(!row || fields.some(key=>!Object.hasOwn(row,key)) || Object.keys(row).some(key=>!fields.includes(key)))
    throw Error('Unexpected record fields in '+section);
  if(fields.includes('workspace') && row.workspace!==project.workspace &&
    !(section==='members' && ['issue-tracker','uat'].includes(project.workspace) && row.workspace===':feedback' && row.blocked===3 && row.email===''))
    throw Error('Unexpected workspace in '+section);
  return row;
}

export async function readArchive(file,{digest,start,records,attachment,finish,allowLegacy=false}){
  let offset=0,project=null,attachments=0,attachmentBytes=0,paxName=null;
  // Version 3 file records name each attachment's path. Paths are unique ignoring case.
  const counters={},pages={},attachmentIds=new Map(),attachmentKeys=new Set();
  const commentVersions=new Map(),deletedParents=new Set();
  const total=(await file.stat()).size;
  while(offset<total){
    const header=await readAt(file,offset,block);
    if(project?.formatVersion===1 && header.every(byte=>byte===0)){
      if(total!==offset+2*block || (await readAt(file,offset+block,block)).some(byte=>byte))throw Error('Invalid archive terminator');
      return finish(project,counters,attachments,attachmentBytes,await digest.hex());
    }
    const {name:headerName,length,pax}=parseHeader(header);
    // Only attachment entries can exceed D1's row size plus JSON formatting.
    if((pax || !headerName.startsWith('attachments/')) && length>4*MiB)throw Error('Oversized metadata entry');
    const data=await readAt(file,offset+block,length);
    const padLength=(block-length%block)%block;
    const pad=await readAt(file,offset+block+length,padLength);
    if(pad.some(byte=>byte))throw Error('Invalid TAR padding');
    if(headerName==='integrity.json'){
      if(deletedParents.size)throw Error('Deleted Knowledge comment without replies');
      const integrity=parseJSON(data);
      if(!(project?.formatVersion>=2) || paxName!==null || integrity.length!==offset || integrity.sha256!==await digest.hex())
        throw Error('Archive integrity check failed');
      const tail=offset+block+length+padLength;
      if(total!==tail+2*block || (await readAt(file,tail,2*block)).some(byte=>byte))throw Error('Invalid archive terminator');
      return finish(project,counters,attachments,attachmentBytes,integrity.sha256);
    }
    await digest.write(header,data,pad);
    const name=paxName??headerName, fallback=paxName===null?null:headerName;
    paxName=null;
    if(pax){
      if(!(project?.formatVersion>=3) || fallback!==null)throw Error('Unexpected PAX header');
      paxName=paxPath(data);
      if(!paxName.startsWith('attachments/'))throw Error('Unexpected PAX header');
    }else if(!project){
      if(name!=='project.json')throw Error('Missing project metadata');
      project=parseJSON(data);
      if(project.formatVersion===1){
        if(!allowLegacy || Object.hasOwn(project,'workspace'))throw Error('Invalid version 1 metadata');
        project.workspace=await legacyWorkspace(file,offset+block+length+padLength,total,project.created===0?'uat':project.code);
      }
      validateProject(project);
      await start(project);
    }else if(name.startsWith('attachments/')){
      // Versions 1 and 2 name attachments by ID. Version 3 uses the path in the file's record.
      const id=project.formatVersion>=3?attachmentIds.get(name):name.slice('attachments/'.length);
      if(!attachmentId.test(id??''))throw Error('Invalid attachment identifier');
      attachmentIds.delete(name);
      if(fallback!==null && fallback!==attachmentFallback(id,name))throw Error('Attachment manifest mismatch');
      await attachment(id,data);
      attachments++;attachmentBytes+=length;
    }else{
      const match=(project.formatVersion>=3?/^([A-Za-z]+)\/\1-([1-9]\d*)\.json$/:/^([A-Za-z]+)\/([1-9]\d*)\.json$/).exec(name);
      if(!match || !Object.hasOwn(tables,match[1]))throw Error('Unknown archive entry');
      const section=match[1],page=Number(match[2]);
      if(project.formatVersion===1 && !['members','settings','workAreas','reviews','issues','events','files'].includes(section))
        throw Error('Unexpected version 1 record section');
      if(page!==(pages[section]??0)+1)throw Error('Unexpected archive page sequence');
      pages[section]=page;
      let rows=parseJSON(data);
      if(!Array.isArray(rows)||!rows.length||rows.length>50)throw Error('Invalid archive record page');
      if((section==='files'||section==='pageFiles') && project.formatVersion>=3)rows=rows.map(({path,...row})=>{
        const key=typeof path==='string' && path.toLowerCase();
        if(!/^attachments\/[^/]+$/.test(path) || /^attachments\/\.\.?$/.test(path) || attachmentKeys.has(key))
          throw Error('Invalid attachment path');
        attachmentKeys.add(key);attachmentIds.set(path,row.id);
        return row;
      });
      rows=rows.map(row=>normalizeRecord(section,row,project));
      // The export follows insertion order. Requiring an earlier parent in
      // the same audience also rules out cycles, even across archive entries.
      if(section==='pageComments')for(const row of rows){
        const scope=row.page_id+row.visibility, key=scope+row.id;
        if(commentVersions.has(key))throw Error('Duplicate Knowledge comment');
        if(row.parent_id!==null){
          const parent=scope+row.parent_id;
          if(!commentVersions.has(parent)||commentVersions.get(parent)>row.version)throw Error('Invalid Knowledge reply');
          deletedParents.delete(parent);
        }
        commentVersions.set(key,row.version);
        if(row.comment===null)deletedParents.add(key);
      }
      await records(section,rows,length);
      counters[section]=(counters[section]??0)+rows.length;
    }
    offset+=block+length+padLength;
  }
  throw Error('Missing archive integrity record');
}
