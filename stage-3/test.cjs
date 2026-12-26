// Локальная проверка логики без изменений в файлах Figma.
const assert=require("node:assert/strict"),fs=require("fs"),vm=require("vm");
const manifest=require("./plugin/manifest.json");
const html=fs.readFileSync(__dirname+"/plugin/"+manifest.ui,"utf8");
new vm.Script(html.split("<script>")[1].split("</script>")[0]);
const events={},items=[];
function node(type){
 const props={};
 const n={type,id:String(items.length),children:[],parent:page,x:0,y:0,width:20,height:20,
 get absoluteBoundingBox(){return this},
 getPluginData:k=>props[k]||"",setPluginData:(k,v)=>props[k]=v,
 appendChild(c){this.children.push(c);c.parent=this},
 insertChild(i,c){this.children.splice(i,0,c);c.parent=this},
 remove(){this.removed=true;this.parent.children=this.parent.children.filter(c=>c!==this)},
 resize(w,h){this.width=w;this.height=h}};
 items.push(n);return n;
}
const page={type:"PAGE",selection:[],children:[],findAllWithCriteria:()=>items,on:(k,f)=>events[k]=f};
const figma={currentPage:page,showUI(){},ui:{postMessage(m){this.state=m}},on:page.on,
loadFontAsync:async()=>{},commitUndo(){},notify(m){throw Error(m)},
viewport:{center:{x:0,y:0},scrollAndZoomIntoView(){}}};
for(const name of ["Frame","Vector","Rectangle","Ellipse","Text"])figma["create"+name]=()=>node(name.toUpperCase());
const timers=new Map();
function tick(ms){
 const job=[...timers].find(([fn,delay])=>ms===delay);
 assert(job);timers.delete(job[0]);return job[0]();
}
vm.runInNewContext(fs.readFileSync(__dirname+"/plugin/"+manifest.main,"utf8"),{figma,__html__:html,console,
 setTimeout(fn,ms){timers.set(fn,ms);return fn},clearTimeout(fn){timers.delete(fn)}});
async function send(action,kind=0){
 await figma.ui.onmessage({action,style:{kind,size:16,text:"Тест",stroke:"#abcdef",fill:"#112233",ink:"#110000"}});
 return page.selection[0];
}
(async()=>{
 const a=await send("new");
 const label=a.children[1];
 assert.equal(page.selectedTextRange.node,label);
 assert.equal(page.selectedTextRange.end,label.characters.length);
 page.selectedTextRange=null;page.selection=[a];events.selectionchange();
 await tick(150);assert.equal(page.selectedTextRange.node,label);
 page.selectedTextRange=null;page.selection=[a.children[0]];events.selectionchange();
 a.x+=20;await tick(150);assert.equal(page.selectedTextRange,null);a.x-=20;
 const change=(node,...properties)=>events.nodechange({nodeChanges:[{type:"PROPERTY_CHANGE",node,properties}]});
 page.selection=[label];page.selectedTextRange={node:label,start:1,end:3};
 await send("save");assert.equal(page.selectedTextRange.start,1);assert.equal(page.selectedTextRange.end,3);
 label.deleteCharacters=(i,j)=>{label.characters=label.characters.slice(0,i)+label.characters.slice(j)};
 label.characters="Оплата\n";page.selectedTextRange={node:label,start:7,end:7};
 change(label,"characters");assert.equal(label.characters,"Оплата");assert.equal(page.selection[0],label);
 page.selectedTextRange=null;page.selection=[a];
 for(const [w,h] of [[212,108],[128,56],[164,72]]){
   a.resize(w,h);change(a,"width","height");
   assert.equal(a.children[0].width,w);assert.equal(a.children[0].height,h);
   assert.equal(label.x+label.width/2,w/2);assert.equal(label.y+label.height/2,h/2);
   await send("save");assert.equal(a.width,w);assert.equal(a.height,h);
 }
 label.characters="Новая подпись";label.height=84;change(label,"characters");
 assert.equal(a.height,100);assert.equal(a.children[0].height,100);
 await send("save");assert.equal(label.characters,"Новая подпись");
 await send("text");assert.equal(page.selectedTextRange.end,label.characters.length);
 for(let i=0;i<4;i++){await send("save",i);assert.equal(figma.ui.state.info.kind,i)}
 const live=key=>items.filter(n=>!n.removed && n.getPluginData(key));
 function drag(source,x,y){
   page.selection=[source];events.selectionchange();
   assert.equal(live("port").length,4);
   const dot=live("port")[0];
   page.selection=[dot];events.selectionchange();
   dot.x=x-dot.width/2;dot.y=y-dot.height/2;tick(40);tick(450);
   assert(dot.removed);
 }
 drag(a,300,0);assert(figma.ui.state.pending);
 const draft=live("draft")[0];
 await send("cancel");assert(!figma.ui.state.pending);
 assert(draft.removed);
 drag(a,300,0);const b=await send("new",2);assert.equal(b.x,300);
 const v=items.find(n=>n.getPluginData("ends"));
 assert.deepEqual(JSON.parse(v.getPluginData("ends")),[a.id,b.id]);
 b.y=a.y+(a.height-b.height)/2;events.nodechange();
 const before=v.vectorPaths[0].data;b.y+=300;events.nodechange();
 assert(!before.includes(" C "));
 assert.equal(v.vectorPaths[0].data.split(" C ").length,3);
 function checkEnds(){
   const path=v.vectorPaths[0].data.split(" M ")[0].split(" ");
   const x0=v.x+Number(path[1]),y0=v.y+Number(path[2]);
   const x1=v.x+Number(path.at(-2)),y1=v.y+Number(path.at(-1));
   const onBorder=(n,x,y)=>Math.abs(Math.max(Math.abs((x-n.x)*2/n.width-1),Math.abs((y-n.y)*2/n.height-1))-1)<.001;
   assert(onBorder(a,x0,y0));assert(onBorder(b,x1,y1));
 }
 checkEnds();
 assert.notEqual(before,v.vectorPaths[0].data);
 const beforePoll=v.vectorPaths[0].data;b.x+=12;tick(120);assert.notEqual(beforePoll,v.vectorPaths[0].data);b.x-=12;events.nodechange();
 const c=await send("new",3);
 drag(a,c.x+20,c.y+20);assert(!figma.ui.state.pending);
 assert.equal(page.selection[0],c);assert.equal(figma.ui.state.destination,true);
 const originalKind=JSON.parse(a.getPluginData("block")).kind;
 await send("save",2);assert.equal(c.children[0].type,"VECTOR");
 assert.equal(JSON.parse(a.getPluginData("block")).kind,originalKind);
 await send("save",3);
 assert.deepEqual(JSON.parse(live("ends")[1].getPluginData("ends")),[a.id,c.id]);
 const start=v.x;a.x-=200;events.nodechange();assert.notEqual(v.x,start);
 page.selectedTextRange=null;page.selection=[v];events.selectionchange();assert(figma.ui.state.arrow);
 await tick(150);
 assert.equal(page.selectedTextRange.node.parent.getPluginData("arrowLabel"),v.id);
 page.selectedTextRange=null;page.selection=[];events.selectionchange();
 assert.equal(live("arrowLabel").length,0);
 page.selection=[v];events.selectionchange();await tick(150);
 const badge=await send("yes");
 assert.equal(badge.getPluginData("arrowLabel"),v.id);
 assert.equal(badge.children[0].characters,"да");
 await send("no");assert.equal(badge.children[0].characters,"нет");
 page.selectedTextRange=null;page.selection=[badge];events.selectionchange();
 await tick(150);assert.equal(page.selectedTextRange.node,badge.children[0]);assert.equal(page.selectedTextRange.end,3);
 await send("text");assert.equal(page.selectedTextRange.node,badge.children[0]);
 badge.children[0].characters="Продолжить";badge.children[0].width=85;
 change(badge.children[0],"characters");assert.equal(badge.width,97);
 const badgeX=badge.x;
 let visible=true,restore;
 figma.ui.hide=()=>{visible=false};figma.ui.show=()=>{visible=true};
 figma.notify=(msg,options)=>{restore=options.button.action};
 await send("hide");assert(!visible);assert.equal(live("port").length,0);
 const last=v.vectorPaths[0].data;b.x+=140;events.nodechange();
 assert.equal(badge.x,badgeX+70);
 checkEnds();
 assert.notEqual(last,v.vectorPaths[0].data);
 page.selection=[a];events.selectionchange();assert.equal(live("port").length,0);
 restore();assert(visible);assert.equal(live("port").length,4);
 for(const [i,dx,dy] of [[0,1,0],[1,0,1],[2,-1,0],[3,0,-1]]){
   page.selection=[c];events.selectionchange();
   page.selection=[live("port")[i]];events.selectionchange();
   await tick(450);
   const next=page.selection[0];
   assert.equal(next.type,"FRAME");assert.notEqual(next.id,c.id);
   assert.equal(page.selectedTextRange.node,next.children[1]);
   assert.equal(JSON.parse(next.getPluginData("block")).kind,3);
   if(dx)assert.equal(Math.sign(next.x-c.x),dx);
   if(dy)assert.equal(Math.sign(next.y-c.y),dy);
   assert.deepEqual(JSON.parse(live("ends").at(-1).getPluginData("ends")),[c.id,next.id]);
   page.selection=[next.children[1]];
   await send("save",1);assert.equal(next.children[0].type,"RECTANGLE");
   assert.equal(JSON.parse(next.getPluginData("block")).fill,"#112233");
 }
 const extra=await send("new");
 drag(extra,1300,1300);const child=await send("new");
 const line=live("ends").at(-1);
 page.selection=[line];page.selectedTextRange=null;events.selectionchange();
 const tag=await send("yes");
 const remove=async id=>figma.ui.onmessage({action:"remove",id});
 await remove(extra.id);assert(!line.removed);
 await remove(figma.ui.state.activeId);
 assert(line.removed && tag.removed && !child.removed && !extra.removed);
 drag(child,1700,1700);const lastBlock=await send("new");
 const incoming=live("ends").at(-1);
 drag(lastBlock,2100,2100);const endBlock=await send("new");
 const outgoing=live("ends").at(-1);
 page.selection=[incoming];events.selectionchange();await send("yes");
 page.selection=[outgoing];events.selectionchange();await send("no");
 page.selection=[lastBlock.children[1]];events.selectionchange();
 assert(figma.ui.state.chain);
 await remove(figma.ui.state.activeId);
 assert(lastBlock.removed && incoming.removed && outgoing.removed);
 assert(!child.removed && !endBlock.removed && !v.removed);
 const bridge=live("ends").at(-1);
 assert.deepEqual(JSON.parse(bridge.getPluginData("ends")),[child.id,endBlock.id]);
 const bridgeLabel=live("arrowLabel").find(l=>l.getPluginData("arrowLabel")===bridge.id);
 assert.equal(bridgeLabel.children[0].characters,"да → нет");
 page.selection=[child];events.selectionchange();assert(!figma.ui.state.chain);
 await remove(child.id);assert(bridge.removed && bridgeLabel.removed && !endBlock.removed);
 console.log("OK: reconnect neighbours, preserve labels, remove endpoint");
 drag(extra,2600,2600);const middle=await send("new");
 drag(middle,3000,3000);const tail=await send("new");
 page.selection=[middle.children[1]];page.selectedTextRange={node:page.selection[0],start:0,end:1};
 events.selectionchange();page.selectedTextRange=null;events.selectionchange();
 assert.equal(page.selection[0].id,middle.id);
 function nativeDelete(n){
   page.selection=[];n.remove();events.selectionchange();
   events.nodechange({nodeChanges:[{type:"DELETE",id:n.id}]});
 }
 nativeDelete(middle);
 const direct=live("ends").at(-1);
 assert.deepEqual(JSON.parse(direct.getPluginData("ends")),[extra.id,tail.id]);
 page.selection=[direct];events.selectionchange();const directLabel=await send("yes");
 nativeDelete(direct);assert(directLabel.removed && !extra.removed && !tail.removed);
 console.log("OK: exit text, keyboard deletion, native chain repair and label cleanup");
 function clearInitial(t){
   page.selection=[t];events.selectionchange();
   t.characters="";page.selectedTextRange={node:t,start:0,end:0};
   change(t,"characters");
 }
 const temp=await send("new");
 const txt=temp.children[1];
 page.selection=[txt];page.selectedTextRange={node:txt,start:0,end:0};events.selectionchange();
 txt.characters="";change(txt,"characters");assert(!temp.removed);
 await send("text");clearInitial(txt);assert(temp.removed);
 drag(extra,3400,3400);const to=await send("new");
 const link=live("ends").at(-1);
 page.selection=[link];page.selectedTextRange=null;events.selectionchange();await tick(150);
 clearInitial(page.selectedTextRange.node);assert(link.removed && !extra.removed && !to.removed);
 console.log("OK: direct Delete on block and arrow, caret editing protected");
 console.log("OK: destination styling, remove arrow with label, remove block with both links");
 drag(c,900,900);events.close();assert.equal(live("draft").length+live("port").length,0);
 const afterClose=v.vectorPaths[0].data;
 const badgeY=badge.y;
 b.y+=180;page.selection=[];page.off=()=>{};
 page.findAllWithCriteria=()=>items.filter(n=>!n.removed);
 vm.runInNewContext(fs.readFileSync(__dirname+"/plugin/"+manifest.main,"utf8"),{figma,__html__:html,console});
 assert.notEqual(afterClose,v.vectorPaths[0].data);
 checkEnds();
 assert.equal(live("ends").length,6);
 assert.equal(badge.y,badgeY+90);
 assert.equal(badge.children[0].characters,"Продолжить");
 console.log("OK: arrow labels, quick answers, inline editing, four click directions, change shape");
 console.log("OK: click to type, drag guard, empty label cleanup, style while editing");
 console.log("OK: hide, move, show, reopen and restore connections");
 console.log("OK: UI, resize, inline text, auto height, preserved style changes, shapes and arrows");
})();
