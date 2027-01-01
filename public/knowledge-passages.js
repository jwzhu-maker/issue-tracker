import {locatePassage} from './knowledge-activity.js';

function* passageNodes(parent){
  for(const node of parent.childNodes){
    if(node.nodeType===3||node.hasAttribute?.('data-passage-label'))yield node;
    else if(node.nodeType===1&&!node.matches('svg,a small,[data-generated-label]'))yield* passageNodes(node);
  }
}

// Markdown may split one sentence across many text nodes. Match just its
// non-space characters in document order, ignoring link icons, generated
// labels and host badges. Keep offsets in the original, unmodified text.
export function indexPassages(body,text,version){
  const doc=body.ownerDocument;
  const points=[];
  let index=0;
  for(const node of passageNodes(body)){
    // Consume the original label without making generated preview text selectable.
    const value=node.data??node.dataset.passageLabel;
    for(let offset=0;offset<value.length;offset++){
      if(/\s/.test(value[offset]))continue;
      while(/\s/.test(text[index]))index++;
      // A fallback plain-text renderer can differ from the Markdown parser.
      // Do not attach a quote to an uncertain position.
      if(text[index]!==value[offset])return null;
      if(node.nodeType===3)points.push({node,offset,index});
      index++;
    }
  }
  if(!points.length||text.slice(index).trim())return null;

  function boundary(test){
    let low=0,high=points.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(test(points[mid]))high=mid;
      else low=mid+1;
    }
    return low;
  }
  function selection(range){
    if(!range||range.collapsed||!body.contains(range.commonAncestorContainer))return null;
    const first=boundary(p=>range.comparePoint(p.node,p.offset)>=0);
    const end=boundary(p=>range.comparePoint(p.node,p.offset+1)>0);
    if(first>=end)return null;
    const start=points[first].index;
    return {start,quote:text.slice(start,points[end-1].index+1)};
  }
  function rangeFor(comment){
    const start=locatePassage(text,comment,version);
    if(start===null)return null;
    const first=points[boundary(p=>p.index>=start)];
    const last=points[boundary(p=>p.index>=start+comment.anchor.quote.length)-1];
    if(!first||!last||first.index>last.index)return null;
    const range=doc.createRange();
    range.setStart(first.node,first.offset);
    range.setEnd(last.node,last.offset+1);
    return range;
  }
  return {selection,rangeFor};
}

export function revealPassage(range){
  const view=range.startContainer.ownerDocument.defaultView;
  const element=range.startContainer.parentElement;
  element.scrollIntoView?.({block:'center',inline:'nearest'});
  // Scroll to the precise line even when the paragraph itself is very tall.
  const rect=range.getBoundingClientRect?.();
  if(rect&&(rect.top<0||rect.top>view.innerHeight*.8))view.scrollBy(0,rect.top-view.innerHeight*.35);
  if(view.CSS?.highlights&&view.Highlight){
    const highlight=new view.Highlight(range);
    view.CSS.highlights.set('knowledge-passage',highlight);
    view.setTimeout(()=>{
      if(view.CSS.highlights.get('knowledge-passage')===highlight)view.CSS.highlights.delete('knowledge-passage');
    },5000);
  }else{
    const selection=view.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
}
