// How one issue relates to another. Each relation names the one the other issue shows in return.
// The API, the archive reader and the demo use the same list.
export const linkRelations={
  relates_to:{label:'Related to',inverse:'relates_to'},
  blocks:{label:'Blocks',inverse:'blocked_by'},
  blocked_by:{label:'Blocked by',inverse:'blocks'},
  duplicates:{label:'Duplicates',inverse:'duplicated_by'},
  duplicated_by:{label:'Duplicated by',inverse:'duplicates'},
};
export const isRelation=value=>typeof value==='string'&&Object.hasOwn(linkRelations,value);
export const maxLinks=50;

// A link is stored once, from the issue with the lower ID. Read it from either side.
export const storedLink=(id,other,relation)=>id<other?{source:id,target:other,kind:relation}:
  {source:other,target:id,kind:linkRelations[relation].inverse};
export const relationFrom=(id,{source,kind})=>source===id?kind:linkRelations[kind].inverse;

// Blockers come first because they decide whether work can start.
const order=['blocked_by','blocks','duplicates','duplicated_by','relates_to'];
export const sortLinks=links=>links.sort((a,b)=>order.indexOf(a.relation)-order.indexOf(b.relation)||a.id-b.id);

// The line both issues keep in their activity history.
export const linkNote=(relation,key,removed)=>(removed?'Link removed: ':'Link added: ')+linkRelations[relation].label+' '+key;

// Members can type a number, paste an issue key or paste a shared issue link.
export function issueReference(text,workspace){
  const value=String(text??'').trim();
  let digits=/^#?(\d+)$/.exec(value)?.[1];
  const prefix=workspace.toUpperCase()+'-';
  if(!digits&&value.toUpperCase().startsWith(prefix))digits=/^\d+$/.exec(value.slice(prefix.length))?.[0];
  if(!digits&&/^https?:\/\//i.test(value)){
    try{
      const {searchParams}=new URL(value);
      if(searchParams.get('workspace')?.toLowerCase()===workspace.toLowerCase())digits=/^\d+$/.exec(searchParams.get('issue')??'')?.[0];
    }catch{/* Not a link. */}
  }
  const number=Number(digits);
  return Number.isSafeInteger(number)&&number>0?number:null;
}
