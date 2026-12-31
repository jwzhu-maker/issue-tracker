export const formats={
  docx:{label:'Word',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'},
  xlsx:{label:'Excel',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},
  pptx:{label:'PowerPoint',mime:'application/vnd.openxmlformats-officedocument.presentationml.presentation'},
  pdf:{label:'PDF',mime:'application/pdf'},
};
export const fileLimit=20*1024*1024;
export const short=(value,limit)=>value.slice(0,limit).replace(/[\ud800-\udbff]$/,'').trimEnd();
export const documentTitle=name=>short(name.replace(/\.[^.]+$/,'').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').trim(),160);
export function downloadName(name,format){
  const stem=short(name.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu,' ').replace(/\s+/g,' ').trim(),72)
    .replace(/^[. ]+|[. ]+$/g,'');
  return (stem||'Knowledge')+'.'+format;
}
