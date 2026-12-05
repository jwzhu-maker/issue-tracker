// Stream the response to a private temporary file where supported. Inspecting
// the HTTP result first gives the dialog real errors without buffering a large
// CSV in JavaScript or navigating a tab to the API.
export async function exportFile(response, storage=globalThis.navigator?.storage) {
  let directory, name, handle, writer;
  const cleanup=async()=>{if(handle)await directory.removeEntry(name).catch(()=>{});};
  if(response.body && storage?.getDirectory){
    try{
      directory=await (await storage.getDirectory()).getDirectoryHandle('issue-tracker-exports',{create:true});
      name=Date.now()+'-'+crypto.randomUUID()+'.csv';
      // Recover abandoned files after browser/process exit. Never touch other
      // origin storage or any download still being prepared by another tab.
      const cutoff=Date.now()-86400000;
      for await(const key of directory.keys()){
        if(/^\d{13}-[\da-f-]+\.csv$/.test(key) && Number(key.slice(0,13))<cutoff){
          await directory.removeEntry(key).catch(()=>{});
        }
      }
      handle=await directory.getFileHandle(name,{create:true});
      writer=await handle.createWritable();
    } catch {
      // Private browsing or an embedded view may not have writable file storage.
      await cleanup();
    }
  }
  if(!writer)return {blob:await response.blob()};
  try{
    await response.body.pipeTo(writer);
    return {blob:await handle.getFile(),cleanup};
  }catch(error){
    await cleanup();
    throw error;
  }
}
