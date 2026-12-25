import { imageSize } from 'image-size';
import { PhotonImage, resize, SamplingFilter } from '@cf-wasm/photon/workerd';
import { decodedPixels } from './image-bounds.mjs';

const maxPixels = 8_500_000;

// Marks a failure that retrying cannot fix, as opposed to a codec fault.
function unsupported(message) {
  return Object.assign(new Error(message),{unsupportedImage:true});
}

export function renderThumbnail(bytes) {
  // Bound decoded memory before invoking the image codec inside a Worker isolate.
  let info;
  try { info=imageSize(bytes); }
  catch { throw unsupported('Unrecognized image header'); }
  const {type,orientation=1}=info, size=decodedPixels(bytes,type);
  if (!size || size>maxPixels) throw unsupported('Unsupported preview dimensions');
  const source=PhotonImage.new_from_byteslice(bytes);
  let small,opaque;
  try {
    const width=source.get_width(), height=source.get_height(), scale=Math.min(1,512/Math.max(width,height));
    small=resize(source,Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)),SamplingFilter.Triangle);
    // JPEG keeps screenshot previews compact. Composite transparent pixels on white.
    const w=small.get_width(), h=small.get_height();
    const pixels=small.get_raw_pixels();
    const output=new Uint8Array(pixels.length);
    // EXIF orientations 5–8 transpose the axes. Mirror in source coordinates first.
    const transpose=orientation>=5;
    const mirrorX=[2,3,7,8].includes(orientation);
    const mirrorY=[3,4,6,7].includes(orientation);
    for(let y=0;y<h;y++){
      for(let x=0;x<w;x++){
        const sx=mirrorX?w-1-x:x, sy=mirrorY?h-1-y:y;
        const dest=4*(transpose?sx*h+sy:sy*w+sx);
        const src=4*(y*w+x), alpha=pixels[src+3]/255;
        for(let channel=0;channel<3;channel++)
          output[dest+channel]=Math.round(255+(pixels[src+channel]-255)*alpha);
        output[dest+3]=255;
      }
    }
    opaque=new PhotonImage(output,transpose?h:w,transpose?w:h);
    return opaque.get_bytes_jpeg(78);
  } finally {
    opaque?.free();
    small?.free();
    source.free();
  }
}

// BMP can use the 12-byte OS/2 core header or a Windows-style DIB header.
// Inspect dimensions before the codec allocates the full-resolution raster.
export function bmpToJpeg(bytes) {
  if(bytes.length<26 || bytes[0]!==0x42 || bytes[1]!==0x4d) return null;
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const dib=header.getUint32(14,true);
  if((dib!==12 && dib<40) || dib>bytes.length-14) return null;
  const width=dib===12?header.getUint16(18,true):header.getInt32(18,true);
  const height=dib===12?header.getUint16(20,true):Math.abs(header.getInt32(22,true));
  if(width<=0 || !height || width>65535 || height>65535 || width*height>maxPixels) return null;
  let image;
  try {
    image=PhotonImage.new_from_byteslice(bytes);
    const jpeg=image.get_bytes_jpeg(90);
    return jpeg.length && jpeg.length<=5*1024*1024?jpeg:null;
  } catch {
    return null;
  } finally {
    image?.free();
  }
}
