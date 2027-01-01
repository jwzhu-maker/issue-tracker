import {attachmentNames} from '../public/attachment-names.js';
import {uploadMetadata} from './attachment-recovery.mjs';
import {fileRefs,mediaType} from '../public/knowledge-media.js';
import {isPageId} from '../public/knowledge-model.js';
import {readable} from './knowledge-sharing.mjs';
import {MiB} from '../public/upload-limits.js';

function matches(type,bytes){
  const header=String.fromCharCode(...bytes), starts=s=>header.startsWith(s);
  const ftyp=header.slice(4,8)==='ftyp';
  switch(type){
    case 'image/png':return starts('\x89PNG\r\n\x1a\n');
    case 'image/jpeg':return starts('\xff\xd8\xff');
    case 'image/webp':return starts('RIFF')&&header.slice(8,12)==='WEBP';
    case 'image/gif':return starts('GIF87a')||starts('GIF89a');
    case 'image/bmp':return starts('BM');
    case 'image/tiff':return starts('II*\0')||starts('MM\0*');
    case 'image/x-icon':return starts('\0\0\x01\0');
    case 'image/avif':return ftyp&&/avif|avis/.test(header);
    case 'image/heic':case 'image/heif':return ftyp&&/heic|heix|hevc|hevx|mif1|msf1/.test(header);
    case 'video/quicktime':return ftyp||['moov','mdat','wide'].includes(header.slice(4,8));
    case 'video/mp4':case 'video/3gpp':return ftyp;
    case 'video/x-ms-wmv':return starts('\x30\x26\xb2\x75');
    case 'video/x-flv':return starts('FLV');
    case 'video/webm':case 'video/x-matroska':return starts('\x1a\x45\xdf\xa3');
    case 'video/ogg':return starts('OggS');
    case 'video/x-msvideo':return starts('RIFF')&&header.slice(8,12)==='AVI ';
    case 'video/mpeg':return starts('\0\0\x01\xba')||starts('\0\0\x01\xb3');
    default:return type==='application/octet-stream';
  }
}

export async function checkPageFile(file,videoMiB,fail){
  const type=mediaType(file), limit=type.startsWith('video/')?videoMiB:5;
  if(!file.size||file.size>limit*MiB)fail(400,`Choose nonempty files up to 5 MB each, or videos up to ${videoMiB} MB each.`);
  if(!matches(type,new Uint8Array(await file.slice(0,64).arrayBuffer())))
    fail(400,'The attachment does not match its image or video format.');
}

// Both the page and the revision containing the reference must be readable.
// A reference in a version older than the upload cannot grant access to it.
function visibleFile(user){
  return `p.workspace=? AND p.id=?${readable(user)} AND (
    (p.version>=f.version AND instr(p.body,'](?attachment='||f.ref||')')>0)
    OR EXISTS (SELECT 1 FROM knowledge_history h WHERE h.page_id=p.id AND h.version>=f.version
      ${readable(user,'h')} AND instr(h.body,'](?attachment='||f.ref||')')>0))`;
}
const joined=' FROM knowledge_files f JOIN knowledge_pages p ON p.id=f.page_id WHERE ';
export function pageFile({sql,user},id,ref){
  return sql('SELECT f.*'+joined+visibleFile(user)+' AND f.ref=?',user.workspace,id,ref).first();
}
export async function withPageFiles({sql,user},id,page){
  const refs=[...fileRefs(page.body)];
  if(refs.length){
    page.files=(await sql('SELECT f.ref,f.name,f.type,f.size'+joined+visibleFile(user)+
      ' AND f.version<=? AND f.ref IN (SELECT value FROM json_each(?))',
      user.workspace,id,page.version,JSON.stringify(refs)).all()).results;
  }
  return page;
}
export async function checkReferences({sql,user,fail,files=[]},id,body,uploads){
  const refs=fileRefs(body);
  if(refs.size>10)fail(400,'Choose up to 10 files per page.');
  if(files.length&&(!Array.isArray(uploads)||uploads.length!==files.length||new Set(uploads).size!==files.length||
    uploads.some(ref=>!isPageId(ref)||!refs.has(ref))))fail(400,'Invalid attachment reference.');
  if(!id||!refs.size)return;
  // Pasting a token from a restricted revision must not make the file readable.
  const existing=await sql(`SELECT f.ref,(${visibleFile(user)}) AS allowed${joined}
    p.id=? AND f.ref IN (SELECT value FROM json_each(?))`,user.workspace,id,id,JSON.stringify([...refs])).all();
  if(existing.results.some(f=>!f.allowed||(files.length&&uploads.includes(f.ref))))fail(400,'Invalid attachment reference.');
}

// The page write, each file and the outgoing issue links form one guarded batch.
// Every insert propagates changes() and consumes its pending upload lease.
export async function commitPage({db,sql,files=[],bucket,withUploadLease,user,fail},write,links,pageId,version,refs,conflict){
  async function commit(ids){
    const commands=[write], reserveName=attachmentNames();
    for(const [index,file] of files.entries()){
      const id=ids[index];
      await bucket.put(id,await file.arrayBuffer(),{customMetadata:uploadMetadata});
      commands.push(sql(`INSERT INTO knowledge_files(id,page_id,ref,version,name,type,size)
        SELECT (SELECT id FROM pending_uploads WHERE id=? AND expires>unixepoch('subsec')*1000),?,?,?,?,?,?
        WHERE changes()=1`,id,pageId,refs[index],version,reserveName(file.name),mediaType(file),file.size));
    }
    if(links)commands.push(links);
    const [changed]=await db.batch(commands);
    if(!changed.meta.changes)fail(409,conflict);
  }
  return files.length?withUploadLease(files,user.workspace,commit):commit([]);
}
