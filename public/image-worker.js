// One worker per visible attachment. Bound the pixel buffer before decoding
// while allowing 12 and 24 megapixel phone photos.
function checkSize(width,height){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||
    width>16384||height>16384||width*height>25_000_000){
    throw Error('Unsupported image dimensions');
  }
}

async function primaryPhoto(bytes){
  const {default:init}=await import('./vendor/knowledge/heif.js');
  const lib=await init();
  const images=new lib.HeifDecoder().decode(bytes);
  const photo=images.find(item=>item.is_primary())??images[0];
  if(!photo)return null;
  const width=photo.get_width(),height=photo.get_height();
  checkSize(width,height);
  const data=new Uint8ClampedArray(width*height*4);
  return new Promise(resolve=>photo.display({width,height,data},resolve));
}

async function firstPage(bytes){
  const view=new DataView(bytes.buffer);
  const little=view.getUint16(0)===0x4949;
  if((!little&&view.getUint16(0)!==0x4d4d)||view.getUint16(2,little)!==42)return null;
  // Only walk the first image directory. Skip EXIF, GPS, nested images and
  // later pages in this private copy and bound the number of decoded values.
  const start=view.getUint32(4,little);
  const count=view.getUint16(start,little);
  if(start<8||!count||count>1024)return null;
  const end=start+2+count*12;
  view.setUint32(end,0,little);
  let values=0;
  for(let pos=start+2;pos<end;pos+=12){
    const tag=view.getUint16(pos,little);
    if([330,34665,34853,50740,61440].includes(tag)){
      view.setUint16(pos,0,little);
      view.setUint32(pos+4,0,little);
    }
    values+=view.getUint32(pos+4,little);
    if(values>1_000_000)return null;
  }
  const {default:tiff}=await import('./vendor/knowledge/tiff.js');
  const [page]=tiff.decode(bytes.buffer,{parseMN:false});
  const width=page.t256[0],height=page.t257[0];
  checkSize(width,height);
  if(page.t322)checkSize(page.t322[0],page.t323[0]);
  const channels=page.t277?.[0]??1,bits=page.t258?.[0]??1;
  if(![1,2,3,4].includes(channels)||![1,2,4,8,16].includes(bits)||page.t284?.[0]===2)return null;
  if(![1,2,3,4,5,6,7,8,32773,32946].includes(page.t259?.[0]??1))return null;
  const offsets=page.t322?page.t324:page.t273,sizes=page.t322?page.t325:page.t279;
  if(!offsets?.length||sizes?.length!==offsets.length||
    offsets.some((offset,i)=>!sizes[i]||offset+sizes[i]>bytes.length))return null;
  tiff.decodeImage(bytes.buffer,page);
  if(!page.data?.length||page.data.length<height*Math.ceil(width*channels*bits/8))return null;
  const data=new Uint8ClampedArray(tiff.toRGBA8(page).buffer);
  const orientation=page.t274?.[0];
  return {width,height,data,orientation:orientation>=1&&orientation<=8?orientation:1};
}

globalThis.onmessage=async ({data:bytes})=>{
  try{
    const heif=String.fromCharCode(...bytes.subarray(4,8))==='ftyp';
    const result=await (heif?primaryPhoto(bytes):firstPage(bytes));
    globalThis.postMessage(result,result?[result.data.buffer]:[]);
  }catch{
    globalThis.postMessage(null);
  }
};
