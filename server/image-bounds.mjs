// The size an image codec will decode, read from the coded frames rather than from the container.
// A file can declare a small canvas around a much larger frame, or hide the real frame header from a
// header reader, and a few dozen bytes can then ask the codec for gigabytes of memory.
const ascii=(bytes,at)=>String.fromCharCode(...bytes.subarray(at,at+4));

// Every canvas and frame, including animation frames, whose chunks are nested in an ANMF chunk.
function webpPixels(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const triple=at=>view.getUint16(at,true)+(view.getUint8(at+2)<<16);
  let most=0;
  for(let at=12;at+8<=bytes.length;){
    const name=ascii(bytes,at), size=view.getUint32(at+4,true), data=at+8;
    if(name==='ANMF'){at=data+16;continue;}
    const holds=length=>data+length<=bytes.length;
    if(name==='VP8X'&&holds(10))most=Math.max(most,(triple(data+4)+1)*(triple(data+7)+1));
    if(name==='VP8 '&&holds(10))most=Math.max(most,(view.getUint16(data+6,true)&0x3fff)*(view.getUint16(data+8,true)&0x3fff));
    if(name==='VP8L'&&holds(5)){
      const bits=view.getUint32(data+1,true);
      most=Math.max(most,((bits&0x3fff)+1)*(((bits>>>14)&0x3fff)+1));
    }
    at=data+size+size%2;
  }
  return most;
}

// Take the largest frame header anywhere in the file. Decoders disagree about fill bytes, stray data
// and damaged segments, and coded image data cannot contain one of these markers. An embedded preview
// has its own header, but it is smaller than its picture.
function jpegPixels(bytes){
  let most=0;
  for(let at=2;at+10<=bytes.length;at++){
    const marker=bytes[at+1];
    if(bytes[at]!==0xff||marker<0xc0||marker>0xcf||marker===0xc4||marker===0xc8||marker===0xcc)continue;
    const components=bytes[at+9];
    if(components<1||components>4||(bytes[at+2]<<8|bytes[at+3])!==8+3*components)continue;
    most=Math.max(most,(bytes[at+5]<<8|bytes[at+6])*(bytes[at+7]<<8|bytes[at+8]));
  }
  return most;
}

// A PNG starts with its only header. Samples of 16 bits take twice the memory of the usual 8.
function pngPixels(bytes){
  if(bytes.length<33||ascii(bytes,12)!=='IHDR')return 0;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  return view.getUint32(16)*view.getUint32(20)*(bytes[24]===16?2:1);
}

// Pixels to budget for, or 0 when no frame can be found.
export function decodedPixels(bytes,type){
  return ({webp:webpPixels,jpg:jpegPixels,png:pngPixels})[type]?.(bytes)??0;
}
