import assert from 'node:assert/strict';
import test from 'node:test';
import {PhotonImage} from '@cf-wasm/photon/node';
import {imageSize} from 'image-size';
import {decodedPixels} from '../server/image-bounds.mjs';

const bytes=(...parts)=>Uint8Array.from(Buffer.concat(parts.map(part=>Buffer.from(part))));
const little=(value,size)=>Array.from({length:size},(_,k)=>value>>>8*k&255);
const big=(value,size)=>little(value,size).reverse();
const chunk=(name,data)=>bytes(name,little(data.length,4),data,Array(data.length%2).fill(0));
const webp=(...chunks)=>{const body=bytes('WEBP',...chunks);return bytes('RIFF',little(body.length,4),body);};
const canvas=(w,h)=>chunk('VP8X',bytes([0,0,0,0],little(w-1,3),little(h-1,3)));
const lossless=(w,h)=>chunk('VP8L',bytes([0x2f],little((w-1)|(h-1)<<14,4),Array(12).fill(0)));
const lossy=(w,h)=>chunk('VP8 ',bytes([0,0,0,0x9d,1,0x2a],little(w,2),little(h,2),[0,0]));
const segment=(marker,data)=>bytes([0xff,marker],big(data.length+2,2),data);
const frame=(w,h,marker=0xc0)=>segment(marker,bytes([8],big(h,2),big(w,2),[1,1,0x11,0]));
const app0=segment(0xe0,bytes('JFIF',[0,1,1,0,0,1,0,1,0,0]));

test('the coded size of ordinary previews is their real size',()=>{
  const image=new PhotonImage(new Uint8Array(64*40*4).fill(200),64,40);
  try{
    for(const [type,data] of [['png',image.get_bytes()],['jpg',image.get_bytes_jpeg(80)],['webp',image.get_bytes_webp()]]){
      assert.equal(imageSize(data).type,type);
      assert.equal(decodedPixels(data,type),64*40,type);
    }
  }finally{image.free();}
});

test('a small WebP canvas cannot hide a larger frame, also inside an animation',()=>{
  const hidden=webp(canvas(100,100),lossless(16383,16383));
  assert.equal(hidden.length<90,true);
  assert.deepEqual([imageSize(hidden).width,imageSize(hidden).height],[100,100]);
  assert.equal(decodedPixels(hidden,'webp'),16383*16383);
  assert.equal(decodedPixels(webp(canvas(100,100),lossy(9000,8000)),'webp'),72e6);
  const animation=inner=>webp(canvas(100,100),chunk('ANIM',Array(6).fill(0)),chunk('ANMF',bytes(Array(16).fill(0),inner)));
  assert.equal(decodedPixels(animation(lossless(5000,5000)),'webp'),25e6);
  assert.equal(decodedPixels(animation(lossless(50,50)),'webp'),1e4);
  // A frame whose chunk claims more data than the file holds is still counted.
  const cut=webp(canvas(100,100),lossless(9000,9000));
  cut.set([255,255,255,127],cut.length-21);
  assert.equal(decodedPixels(cut,'webp'),81e6);
});

test('the largest JPEG frame header counts, whatever surrounds it',()=>{
  const start=[0xff,0xd8], end=[0xff,0xd9];
  assert.equal(decodedPixels(bytes(start,app0,frame(640,480),end),'jpg'),307200);
  assert.equal(decodedPixels(bytes(start,app0,frame(640,480,0xc2),end),'jpg'),307200);
  // A fill byte moves a header reader past the real frame to one planted in a comment.
  assert.equal(decodedPixels(bytes(start,app0,[0xff],frame(12000,12000),segment(0xfe,frame(100,100)),end),'jpg'),144e6);
  // An embedded preview is smaller than its picture. Coded image data escapes every FF byte.
  const picture=bytes(start,segment(0xe1,bytes('Exif',[0,0],start,frame(160,120),end)),frame(4000,2000),segment(0xda,[1,1,0,0,63,0]),
    [0xff,0,0xc0,0,11,8,0xff,0xff,0xff,0,1],end);
  assert.equal(decodedPixels(picture,'jpg'),8e6);
  assert.equal(decodedPixels(bytes(start,app0,segment(0xc4,Array(20).fill(1)),end),'jpg'),0);
});

test('16-bit PNG samples count double, and unreadable headers count as no image',()=>{
  const png=(depth,first='IHDR')=>bytes('89504e470d0a1a0a'.match(/../g).map(x=>parseInt(x,16)),big(13,4),first,big(3840,4),big(2160,4),[depth,6,0,0,0],[0,0,0,0]);
  assert.equal(decodedPixels(png(8),'png'),3840*2160);
  assert.equal(decodedPixels(png(16),'png'),3840*2160*2);
  assert.equal(decodedPixels(png(8,'CgBI'),'png'),0);
  assert.equal(decodedPixels(new Uint8Array(20),'png'),0);
  assert.equal(decodedPixels(webp(),'webp'),0);
  assert.equal(decodedPixels(png(8),'gif'),0);
});
