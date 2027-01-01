// Formats the browser can attempt to display. Other files remain downloads.
const extensions={
  png:'image/png',apng:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',
  gif:'image/gif',bmp:'image/bmp',avif:'image/avif',heic:'image/heic',heif:'image/heif',
  tif:'image/tiff',tiff:'image/tiff',ico:'image/x-icon',
  mp4:'video/mp4',m4v:'video/mp4',webm:'video/webm',mov:'video/quicktime',
  ogv:'video/ogg',mkv:'video/x-matroska',avi:'video/x-msvideo',mpeg:'video/mpeg',mpg:'video/mpeg',
  wmv:'video/x-ms-wmv',flv:'video/x-flv','3gp':'video/3gpp',
};
export const mediaTypes=new Set(Object.values(extensions));
export function mediaType({name,type}){
  if(mediaTypes.has(type))return type;
  const ext=/[.]([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  return Object.hasOwn(extensions,ext)?extensions[ext]:'application/octet-stream';
}
export const fileRefs=body=>new Set(Array.from(body.matchAll(/\]\(\?attachment=([0-9a-f]{32})\)/g),match=>match[1]));
