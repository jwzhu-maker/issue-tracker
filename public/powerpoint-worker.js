import {parse,slideToSvgFile,staticHidden} from './vendor/knowledge/powerpoint.js';

// The exporter can inline linked images and fonts. In this dedicated worker
// it may read embedded blobs only, never URLs supplied by the presentation.
const readBlob=globalThis.fetch.bind(globalThis);
globalThis.fetch=async url=>{
  if(typeof url!=='string'||!url.startsWith('blob:'))throw Error('External resource');
  return readBlob(url);
};

globalThis.onmessage=async ({data})=>{
  let deck;
  try{
    deck=await parse(data,{
      embeddedFonts:'source',
      zip:{maxEntries:4096,maxEntryBytes:10*1024*1024,maxTotalBytes:20*1024*1024},
    });
    const slide=deck.slides.find(item=>!item.hidden);
    if(!slide)throw Error('No visible slide');
    const svg=await slideToSvgFile(deck,slide,[...staticHidden(slide)]);
    // Embedded images can expand when repeated in the exported SVG.
    if(svg.length>12*1024*1024)throw Error('Slide too large');
    globalThis.postMessage({svg,width:deck.width,height:deck.height});
  }catch{
    globalThis.postMessage(null);
  }finally{
    deck?.dispose?.();
  }
};
