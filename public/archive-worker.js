import SevenZip from './vendor/knowledge/7zz.js';
import {MiB} from './upload-limits.js';

// For a compressed TAR only, unwrap the outer stream within a fixed budget.
// Individual files, including any nested archives, are never opened.
async function tarBytes(bytes){
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader=stream.getReader(),chunks=[];
  let length=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.length;
    if(length>32*MiB){
      await reader.cancel();
      throw Error('TAR too large');
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function list(bytes,format){
  if(format==='tgz'||format==='tar.gz'){
    bytes=await tarBytes(bytes);
    format='tar';
  }
  let type='zip';
  if(format==='7z'||format==='tar')type=format;
  if(format==='rar'||format==='cbr')type=bytes[6]===1?'rar5':'rar';

  const files=[];
  let total=0,characters=0;
  // In 7-Zip's bare listing the date, attributes and two sizes occupy
  // fixed columns. Keep leading spaces in paths and reject unexpected output.
  function print(line){
    const row=/^.{19} ([D.].{4}) (.{12}) (.{12})  (.+)$/u.exec(line);
    if(!row)throw Error('Invalid archive listing');
    if(row[1].startsWith('D'))return;
    total++;
    const path=row[4].replace(/[\u202a-\u202e\u2066-\u2069]/gu,'�');
    characters+=path.length;
    if(total>1000||characters>256*1024)return;
    const size=row[2].trim();
    files.push({path,size:/^\d+$/.test(size)?Number(size):null});
  }
  const archive=await SevenZip({print,printErr:()=>{},stdin:()=>null});
  // Use a constant in-memory input name and the list command only. Never
  // prompt for passwords or treat user-controlled file names as arguments.
  archive.FS.writeFile('input',bytes);
  const status=archive.callMain(['l','-ba','-bd','-sccUTF-8','-t'+type,'input']);
  if(status!==0||(!files.length&&total))return null;
  return {files,total};
}

globalThis.onmessage=async ({data:{bytes,format}})=>{
  try{globalThis.postMessage(await list(bytes,format));}
  catch{globalThis.postMessage(null);}
};
