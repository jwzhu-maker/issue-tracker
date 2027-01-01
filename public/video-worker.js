import createCore from './vendor/knowledge/ffmpeg-core.js';

// The decoder sees only one local file. Accept known containers, never
// playlists or external input URLs. The original download stays untouched.
globalThis.onmessage=async ({data:{bytes,container}})=>{
  try{
    const response=await fetch(new URL('./vendor/knowledge/ffmpeg-core.bin',import.meta.url));
    if(!response.ok)throw Error('Video decoder unavailable');
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
    const wasm=await new Response(stream,{headers:{'Content-Type':'application/wasm'}}).blob();
    const wasmURL=URL.createObjectURL(wasm);
    // FFmpeg's module reads its companion URL from the worker URL fragment.
    const mainScriptUrlOrBlob=import.meta.url+'#'+btoa(JSON.stringify({wasmURL}));
    const core=await createCore({mainScriptUrlOrBlob}).finally(()=>URL.revokeObjectURL(wasmURL));
    core.FS.writeFile('input',bytes);
    const status=await core.exec('-v','error','-protocol_whitelist','file','-f',container,
      '-threads','1','-max_pixels','16777216','-i','input','-map','0:V:0','-map','0:a:0?',
      '-map_metadata','-1','-map_chapters','-1','-t','30','-fs','8388608',
      '-vf',"fps=20,scale=w='min(854,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:v','libx264','-threads','1','-preset','ultrafast','-pix_fmt','yuv420p','-crf','26',
      '-c:a','aac','-ac','2','preview.mp4');
    if(status!==0)throw Error('Video conversion failed');
    const result=core.FS.readFile('preview.mp4');
    globalThis.postMessage(result,[result.buffer]);
  }catch{
    globalThis.postMessage(null);
  }
};
