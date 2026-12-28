// Only the image moves. The dialog header stays outside the gesture surface.
export function enableImageZoom(viewer,viewport){
  const pointers=new Map();
  let scale=1,x=0,y=0,tap,lastTap,pinch,lastTouch=-Infinity;
  const expanded=()=>viewer.classList.contains('image-fullscreen');
  const distance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);

  // Bounding rectangles already include rotation and any scrolling in the dialog.
  function fitScale(image,rect){
    const sideways=viewport.classList.contains('sideways');
    const width=sideways?image.naturalHeight:image.naturalWidth;
    const height=sideways?image.naturalWidth:image.naturalHeight;
    return width&&height?Math.min(rect.width/width,rect.height/height):0;
  }

  function draw(image){
    const w=viewport.clientWidth,h=viewport.clientHeight;
    const fit=fitScale(image,{width:w,height:h});
    const sideways=viewport.classList.contains('sideways');
    // Keep the original fitted area covered. Clamping to the whole viewport
    // instead would recenter the short axis of a letterboxed picture.
    const width=fit*(sideways?image.naturalHeight:image.naturalWidth);
    const height=fit*(sideways?image.naturalWidth:image.naturalHeight);
    const clamp=(value,overflow)=>{
      const limit=Math.max(0,overflow/2);
      return Math.min(limit,Math.max(-limit,value));
    };
    x=clamp(x,width*(scale-1));
    y=clamp(y,height*(scale-1));
    image.style.translate=scale===1?'':`${x}px ${y}px`;
    image.style.scale=scale===1?'':String(scale);
  }

  function reset(image){
    pointers.clear();
    tap=lastTap=pinch=null;
    scale=1;
    x=y=0;
    draw(image);
  }
  function toggle(event){
    const image=event.target;
    const before=image.getBoundingClientRect();
    viewer.classList.toggle('image-fullscreen');
    viewport.scrollTop=0;
    reset(image);
    if(expanded()){
      const after=image.getBoundingClientRect();
      const fit=fitScale(image,after);
      const previous=fitScale(image,before);
      if(fit&&previous){
        // A tall, scrolled image may already be larger than the fullscreen fit.
        scale=Math.min(8,2*Math.max(1,previous/fit));
        const ratio=scale*fit/previous;
        x=event.clientX-after.left-after.width/2-(event.clientX-before.left-before.width/2)*ratio;
        y=event.clientY-after.top-after.height/2-(event.clientY-before.top-before.height/2)*ratio;
        draw(image);
      }
    }
    if(viewer.querySelector('.attachment-navigation')?.contains(document.activeElement)){
      viewer.querySelector('[autofocus]').focus();
    }
  }
  viewport.addEventListener('dblclick',event=>{
    // Some browsers also synthesize a double click after the second tap.
    if(event.target.matches('img')&&event.timeStamp-lastTouch>500)toggle(event);
  });

  // Zoom about the pinch midpoint, following it as the fingers move.
  function zoom(image,from,to,factor,start={scale,x,y}){
    const rect=viewport.getBoundingClientRect();
    const next=Math.max(1,Math.min(8,start.scale*factor));
    const ratio=next/start.scale;
    x=start.x+to.clientX-from.clientX+(from.clientX-rect.left-rect.width/2-start.x)*(1-ratio);
    y=start.y+to.clientY-from.clientY+(from.clientY-rect.top-rect.height/2-start.y)*(1-ratio);
    scale=next;
    draw(image);
  }
  viewport.addEventListener('wheel',event=>{
    if(!expanded()||!event.ctrlKey||!event.target.matches('img'))return;
    event.preventDefault();
    zoom(event.target,event,event,Math.exp(-event.deltaY/100));
  },{passive:false});

  const midpoint=(a,b)=>({clientX:(a.clientX+b.clientX)/2,clientY:(a.clientY+b.clientY)/2});
  viewport.addEventListener('pointerdown',event=>{
    if(!event.target.matches('img')||event.button!==0)return;
    if(event.pointerType==='touch'){
      tap=event.isPrimary?event:null;
      if(!tap)lastTap=null;
    }
    if(!expanded()||pointers.size>=2)return;
    event.target.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId,event);
    if(pointers.size===2){
      const [a,b]=pointers.values();
      // Both fingers report separately. Use a fixed origin so intermediate
      // moves hitting a zoom or pan limit cannot shift the focal point.
      pinch={scale,x,y,center:midpoint(a,b),span:Math.max(1,distance(a,b))};
    }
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
    zoom(event.target,pinch.center,midpoint(event,other),distance(event,other)/pinch.span,pinch);
  });
  viewport.addEventListener('pointerup',event=>{
    pointers.delete(event.pointerId);
    if(event.pointerType==='touch')lastTouch=event.timeStamp;
    if(!tap||tap.pointerId!==event.pointerId)return;
    const short=event.timeStamp-tap.timeStamp<350&&distance(tap,event)<12;
    tap=null;
    if(short&&lastTap&&event.timeStamp-lastTap.timeStamp<350&&distance(lastTap,event)<32){
      toggle(event);
    }else lastTap=short?event:null;
  });
  viewport.addEventListener('pointercancel',event=>{
    pointers.delete(event.pointerId);
    tap=lastTap=null;
  });
  return reset;
}
