import assert from 'node:assert/strict';
import test from 'node:test';
import {exportFile} from '../public/export-file.js';

function privateStorage({interrupted=false}={}) {
  const chunks=[], removed=[];
  let name;
  const handle={
    async createWritable(){return new WritableStream({write(chunk){
      if(interrupted)throw new Error('Storage write failed');
      chunks.push(chunk);
    }});},
    async getFile(){return new Blob(chunks);},
  };
  const dir={
    async *keys(){yield '1700000000000-abc.csv';yield 'unrelated.csv';},
    async getFileHandle(key){name=key;return handle;},
    async removeEntry(key){removed.push(key);},
  };
  return {
    storage:{async getDirectory(){return {async getDirectoryHandle(key){
      assert.equal(key,'issue-tracker-exports');return dir;
    }};}},
    removed,chunks,get name(){return name;},
  };
}

test('CSV pipes chunks to temporary storage without building a response blob',async()=>{
  const tmp=privateStorage();
  const enc=new TextEncoder();
  const response=new Response(new ReadableStream({start(controller){
    controller.enqueue(enc.encode('name\r\n'));controller.enqueue(enc.encode('issue\r\n'));controller.close();
  }}));
  response.blob=()=>{throw new Error('Should not buffer an export with storage available');};
  const file=await exportFile(response,tmp.storage);
  assert.equal(await file.blob.text(),'name\r\nissue\r\n');
  assert.equal(tmp.chunks.length,2);
  assert.deepEqual(tmp.removed,['1700000000000-abc.csv']);
  await file.cleanup();
  assert.deepEqual(tmp.removed,['1700000000000-abc.csv',tmp.name]);
});

test('storage failure cleans the incomplete file and does not download it',async()=>{
  const tmp=privateStorage({interrupted:true});
  await assert.rejects(exportFile(new Response('CSV'),tmp.storage),/Storage write failed/);
  assert.deepEqual(tmp.removed,['1700000000000-abc.csv',tmp.name]);
});

test('CSV remains available in a browser that disallows private file storage',async()=>{
  const noStorage={async getDirectory(){throw new Error('Access denied');}};
  const file=await exportFile(new Response('small CSV'),noStorage);
  assert.equal(await file.blob.text(),'small CSV');
  assert.equal(file.cleanup,undefined);
});
