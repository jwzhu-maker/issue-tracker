// Store only recognized labels. User agents are untrusted and may contain private data.
export function sessionClient(agent='') {
  const ua=(agent||'').slice(0,1024);
  const os=/Android/i.test(ua)?'Android':/iPhone|iPad|iPod|Macintosh.*Mobile/i.test(ua)?'iOS':
    /Windows/i.test(ua)?'Windows':/Mac OS X/i.test(ua)?'macOS':/CrOS/i.test(ua)?'ChromeOS':/Linux/i.test(ua)?'Linux':null;
  const clients=[
    ['Edge',/Edg(?:e|A|iOS)?\/(\d+)/i],['Opera',/OPR\/(\d+)/i],
    ['Samsung Internet',/SamsungBrowser\/(\d+)/i],['Firefox',/(?:Firefox|FxiOS)\/(\d+)/i],
    ['Chrome',/(?:Chrome|CriOS)\/(\d+)/i],['Safari',/Version\/(\d+).*Safari/i],
    ['curl',/curl\/(\d+)/i],['okhttp',/okhttp\/(\d+)/i],['Postman',/PostmanRuntime\/(\d+)/i],
    ['Python Requests',/python-requests\/(\d+)/i],['CFNetwork',/CFNetwork\/(\d+)/i],
  ];
  for(const [name,pattern] of clients){
    const match=pattern.exec(ua);
    if(match)return [name+' '+match[1].slice(0,5),os];
  }
  return [null,os];
}
