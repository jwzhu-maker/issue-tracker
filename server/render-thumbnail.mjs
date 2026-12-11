import { imageSize } from 'image-size';
import { PhotonImage, resize, SamplingFilter } from '@cf-wasm/photon/workerd';

export function renderThumbnail(bytes) {
  // Bound decoded memory before invoking the image codec inside a Worker isolate.
  const {width,height,type,orientation=1}=imageSize(bytes);
  if (!['png','jpg','webp'].includes(type) || !width || !height || width*height>8_500_000)
    throw new Error('Unsupported preview dimensions');
  const scale=Math.min(1,512/Math.max(width,height));
  const source=PhotonImage.new_from_byteslice(bytes);
  let small,opaque;
  try {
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
