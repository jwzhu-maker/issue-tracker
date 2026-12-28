// Temporary branch only: the real home page with fictional data and no API calls.
const day=offset=>{const d=new Date(Date.now()+offset*86400000);return d.toLocaleDateString('en-CA');};
const user={id:1,name:'Sample Member',email:'member@example.com',role:'admin',workspace:'mobile'};
const project=(id,code,name,projectType,admin,open,overdue)=>({id,code,name,projectType,resolutionLabel:null,admin,open,overdue});
const issue=(number,title,account,due_date,status,assigned,priority='Medium')=>({number,title,account,due_date,due_time:null,status,priority,assigned,reported:!assigned});
const home={projects:[
  project(9,'flat-renovation','Flat renovation','Home renovation',true,3,1),
  project(1,'mobile','Mobile app','Software engineering',true,3,0),
  project(3,'spring-launch','Spring launch','Marketing',false,0,0)],
issues:[
  issue(4,'Order the bathroom tiles',9,day(-3),'Open',true,'High'),
  issue(12,'Sign-in button is cut off on small phones',1,day(0),'In progress',true,'High'),
  issue(7,'Compare the three kitchen quotes',9,day(2),'Open',true),
  issue(15,'Write the release notes',1,day(9),'Open',false),
  issue(9,'Choose paint for the bedroom',9,null,'Open',false,'Low'),
  issue(18,'Export is missing the last column',1,null,'Open',false)],total:6};
const member=(id,name,role)=>({id,name,email:name.toLowerCase().replace(' ','.')+'@example.com',role,blocked:0,pending:0,created:Date.now()-id*86400000,assignment_roles:[]});
const routes={
  session:{user,workspace:{name:'Mobile app',code:'mobile'},pagedIssueViews:true,savedViews:true,personalHome:true},home,
  dashboard:{issues:[],total:0,statuses:{},areas:{},attention:0,assigned:0},'issue-due':{items:[],total:0,next:null},
  users:[{...user,first_admin:1,blocked:0,pending:0,created:Date.now()-90*86400000,assignment_roles:[]},member(21,'Sam Example','reporter'),member(22,'Robin Example','reporter')],
};
globalThis.fetch=async path=>{
  const route=new URL(path,location.href).pathname.replace(/^\/api\/(v2\/)?(as\/\d+\/)?/,'');
  return Response.json(routes[route]??[]);
};
await import('/tracker.js');
const open=()=>{const link=document.querySelector('[data-action="nav-home"]');if(link)link.click();else setTimeout(open,50);};
open();
