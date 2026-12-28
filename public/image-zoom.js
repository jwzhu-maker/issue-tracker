// Only the image moves. The dialog header stays outside the gesture surface.
export function enableImageZoom(viewer,viewport){
  const pointers=new Map();
  let scale=1,x=0,y=0,tap,lastTap,lastTouch=-Infinity;
  const expanded=()=>viewer.classList.contains('image-fullscreen');
  const distance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);

  function draw(image){
    const {clientWidth:w,clientHeight:h}=viewport;
    const sideways=viewport.classList.contains('sideways');
    const width=sideways?image.naturalHeight:image.naturalWidth;
    const height=sideways?image.naturalWidth:image.naturalHeight;
    const fit=width&&height?Math.min(w/width,h/height):0;
    // Clamp to the actual picture, excluding the letterbox around it.
    const clamp=(value,overflow)=>{
      const limit=Math.max(0,overflow/2);
      return Math.min(limit,Math.max(-limit,value));
    };
    x=clamp(x,width*fit*scale-w);
    y=clamp(y,height*fit*scale-h);
    image.style.translate=scale===1?'':`${x}px ${y}px`;
    image.style.scale=scale===1?'':String(scale);
  }

  function reset(image){
    pointers.clear();
    tap=lastTap=null;
    scale=1;
    x=y=0;
    draw(image);
  }
  function toggle(image){
    viewer.classList.toggle('image-fullscreen');
    viewport.scrollTop=0;
    reset(image);
    if(viewer.querySelector('.attachment-navigation')?.contains(document.activeElement)){
      viewer.querySelector('[autofocus]').focus();
    }
  }
  viewport.addEventListener('dblclick',event=>{
    // Some browsers also synthesize a double click after the second tap.
    if(event.target.matches('img')&&event.timeStamp-lastTouch>500)toggle(event.target);
  });

  // Zoom about the pinch midpoint, following it as the fingers move.
  function zoom(image,from,to,factor){
    const rect=viewport.getBoundingClientRect();
    const next=Math.max(1,Math.min(8,scale*factor));
    const ratio=next/scale;
    x+=to.clientX-from.clientX+(from.clientX-rect.left-rect.width/2-x)*(1-ratio);
    y+=to.clientY-from.clientY+(from.clientY-rect.top-rect.height/2-y)*(1-ratio);
    scale=next;
    draw(image);
  }
  viewport.addEventListener('wheel',event=>{
    if(!expanded()||!event.ctrlKey||!event.target.matches('img'))return;
    event.preventDefault();
    zoom(event.target,event,event,Math.exp(-event.deltaY/100));
  },{passive:false});

  viewport.addEventListener('pointerdown',event=>{
    if(!event.target.matches('img')||event.button!==0)return;
    if(event.pointerType==='touch'){
      tap=event.isPrimary?event:null;
      if(!tap)lastTap=null;
    }
    if(!expanded()||pointers.size>=2)return;
    event.target.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId,event);
  });
  viewport.addEventListener('pointermove',event=>{
    if(tap&&distance(tap,event)>12)tap=null;
    const previous=pointers.get(event.pointerId);
    if(!previous)return;
    pointers.set(event.pointerId,event);
    const other=[...pointers.values()].find(point=>point.pointerId!==event.pointerId);
    if(!other){
      if(scale>1)zoom(event.target,previous,event,1);
      return;
    }
    const midpoint=point=>({clientX:(point.clientX+other.clientX)/2,clientY:(point.clientY+other.clientY)/2});
    zoom(event.target,midpoint(previous),midpoint(event),distance(event,other)/Math.max(1,distance(previous,other)));
  });
  viewport.addEventListener('pointerup',event=>{
    pointers.delete(event.pointerId);
    if(event.pointerType==='touch')lastTouch=event.timeStamp;
    if(!tap||tap.pointerId!==event.pointerId)return;
    const short=event.timeStamp-tap.timeStamp<350&&distance(tap,event)<12;
    tap=null;
    if(short&&lastTap&&event.timeStamp-lastTap.timeStamp<350&&distance(lastTap,event)<32){
      toggle(event.target);
    }else lastTap=short?event:null;
  });
  viewport.addEventListener('pointercancel',event=>{
    pointers.delete(event.pointerId);
    tap=lastTap=null;
  });
  return reset;
}
