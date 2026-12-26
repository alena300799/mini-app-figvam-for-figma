const font = {family:"Inter",style:"Regular"};
const names = ["Прямоугольник","Скруглённый прямоугольник","Ромб","Круг"];
const errorText = "Не удалось создать элемент. Попробуйте ещё раз";
const paint = hex => [{type:"SOLID",color:{r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5),16)/255}}];
const data = n => n && n.type==="FRAME" && n.getPluginData("block");
function selection(){
  const blocks=new Map();
  for(let n of figma.currentPage.selection){
    while(n && n.type!=="PAGE" && !data(n))n=n.parent;
    if(data(n))blocks.set(n.id,n);
  }
  return Array.from(blocks.values());
}
const box = n => {
  if(!n || n.removed)return null;
  const b=n.absoluteBoundingBox;
  if(b)return b;
  try{const t=n.absoluteTransform;return {x:t[0][2],y:t[1][2],width:n.width,height:n.height}}catch(e){return null}
};
let edges = [], pending = null, preview = null;
let panelHidden=false;
function hidePanel(){
  if(panelHidden || pending)return;
  stopAutoEdit();
  panelHidden=true;
  clearPorts();
  figma.ui.hide();
  figma.notify("Figvam · Стрелки активны",{
    timeout:Infinity,
    button:{text:"Показать панель",action:()=>{
      panelHidden=false;
      figma.ui.show();
      sync();
    }}
  });
}
let ports=[],owner=null,drag=null,settle=null,tracking=null,dropPoint=null,zoomTimer=null;
const blocks=new Map();
const directions=[[1,0],[0,1],[-1,0],[0,-1]];
function clearPorts(){
  const old=ports;
  ports=[];owner=null;drag=null;
  if(settle!==null)clearTimeout(settle);
  if(tracking!==null)clearTimeout(tracking);
  if(zoomTimer!==null)clearTimeout(zoomTimer);
  tracking=settle=null;
  for(const p of old)if(!p.node.removed)p.node.remove();
}
function positionPorts(){
  if(!owner || drag)return;
  if(owner.removed){clearPorts();return}
  const r=box(owner);
  if(!r)return;
  const z=Math.max(.15,figma.viewport.zoom||1);
  for(const p of ports){
    if(p.node.removed)continue;
    const d=14/z,offset=(Math.min(r.width,r.height)*z<52?32:22)/z;
    let x=r.x+r.width/2+p.dx*(r.width/2+offset)-d/2;
    let y=r.y+r.height/2+p.dy*(r.height/2+offset)-d/2;
    for(const n of blocks.values()){
      if(n.removed || n.id===owner.id || !n.visible)continue;
      const b=box(n);
      if(b && x+d>b.x && x<b.x+b.width && y+d>b.y && y<b.y+b.height){
        if(p.dx)y=b.y-1.4*d;
        else x=b.x+b.width+.4*d;
      }
    }
    if(Math.abs(p.node.width-d)>.05)p.node.resize(d,d);
    if(Math.abs(p.node.strokeWeight-1.5/z)>.05)p.node.strokeWeight=1.5/z;
    if(Math.abs(p.node.x-x)>.05)p.node.x=x;
    if(Math.abs(p.node.y-y)>.05)p.node.y=y;
    p.origin={x:x+d/2,y:y+d/2};
  }
}
function watchZoom(){
  const zoom=figma.viewport.zoom;
  zoomTimer=setTimeout(()=>{
    if(!owner || drag)return;
    if(figma.viewport.zoom!==zoom)positionPorts();
    watchZoom();
  },300);
}
function updatePorts(){
  const sel=figma.currentPage.selection;
  const point=ports.find(p=>!p.node.removed && sel.length===1 && p.node.id===sel[0].id);
  if(point){
    if(!drag && owner && !owner.removed){
      drag=point;
      beginLink(owner);
      preview.side=[point.dx,point.dy];
      trackPoint();
    }
    return;
  }
  const next=!pending && sel.length===1 ? selection()[0] : null;
  if(owner && next && owner.id===next.id && ports.every(p=>!p.node.removed)){
    positionPorts();return;
  }
  clearPorts();
  if(!next)return;
  owner=next;
  for(const [dx,dy] of directions){
    const node=figma.createEllipse();
    ports.push({node,dx,dy});
    node.name="Figvam · Нажмите для нового блока или тяните для связи";
    node.setPluginData("port","1");
    node.fills=paint("#6041ca");node.strokes=paint("#ffffff");
    node.strokeWeight=1.5/(figma.viewport.zoom||1);
  }
  positionPorts();
  watchZoom();
}
function targetAt(pt){
  const pad=7/(figma.viewport.zoom||1);
  let best=null,area=Infinity;
  for(const n of blocks.values()){
    if(n.removed || n.visible===false || n.id===pending.id)continue;
    const r=box(n);
    if(r && pt.x>=r.x-pad && pt.x<=r.x+r.width+pad && pt.y>=r.y-pad && pt.y<=r.y+r.height+pad && r.width*r.height<area){
      best=n;area=r.width*r.height;
    }
  }
  return best;
}
function trackPoint(){
  if(!drag || !pending)return;
  if(drag.node.removed || pending.removed){cancelLink();sync();return}
  const r=box(drag.node);
  if(r){
    const x=r.x+r.width/2,y=r.y+r.height/2;
    if(!dropPoint || Math.abs(dropPoint.x-x)+Math.abs(dropPoint.y-y)>.05){
      dropPoint={x,y};showArrow();
      if(settle!==null)clearTimeout(settle);
      settle=setTimeout(()=>finishDrag().catch(err=>{
        console.error(err);cancelLink();sync();figma.notify(errorText,{error:true});
      }),450);
    }
  }
  tracking=setTimeout(trackPoint,40);
}
async function finishDrag(){
  if(!pending || !drag || !dropPoint)return;
  const {origin,dx,dy}=drag;
  const click=origin && Math.hypot(dropPoint.x-origin.x,dropPoint.y-origin.y)*(figma.viewport.zoom||1)<4;
  if(click){
    const source=pending,point=drag;
    await ready;
    if(source!==pending || point!==drag || source.removed)return;
    const style=JSON.parse(data(source)),r=box(source);
    clearPorts();dropPoint=null;
    const n=create(style,source);
    try{
      n.x=r.x+(r.width-n.width)/2+dx*((r.width+n.width)/2+96);
      n.y=r.y+(r.height-n.height)/2+dy*((r.height+n.height)/2+96);
      // Keep successive branches from covering existing blocks.
      const baseX=n.x,baseY=n.y;
      for(let i=1;i<=blocks.size*2;i++){
        const collision=Array.from(blocks.values()).some(other=>{
          if(other.removed || other.id===n.id || other.visible===false)return false;
          const b=box(other);
          return b && n.x<b.x+b.width+12 && n.x+n.width+12>b.x && n.y<b.y+b.height+12 && n.y+n.height+12>b.y;
        });
        if(!collision)break;
        const offset=Math.ceil(i/2)*(i%2?1:-1);
        n.x=baseX+Math.abs(dy)*offset*(n.width+32);
        n.y=baseY+Math.abs(dx)*offset*(n.height+32);
      }
      placeInSourceFrame(n,source);
      connect(source,n);
    }catch(err){n.remove();throw err}
    cancelLink();
    figma.currentPage.selection=[n];
    editCaption(n);
    const view=figma.viewport.bounds;
    const bounds=box(n);
    if(view && bounds && (bounds.x<view.x || bounds.y<view.y || bounds.x+bounds.width>view.x+view.width || bounds.y+bounds.height>view.y+view.height))
      figma.viewport.scrollAndZoomIntoView([source,n]);
    figma.commitUndo();sync();return;
  }
  const target=targetAt(dropPoint);
  clearPorts();
  if(target){
    connect(pending,target);
    cancelLink();
    selectDestination(target);
    figma.commitUndo();
  }else{
    figma.currentPage.selection=[pending];
    showArrow();
  }
  sync();
}
function cancelLink(){
  if(drag)clearPorts();
  dropPoint=null;
  const old=preview;
  pending=null;preview=null;
  if(old && !old.v.removed)old.v.remove();
}
function showArrow(){
  const r=box(pending);
  if(!r)return;
  preview.b.absoluteBoundingBox={x:dropPoint?dropPoint.x:r.x+r.width+72,y:dropPoint?dropPoint.y:r.y+r.height/2,width:0,height:0};
  draw(preview);
}
function beginLink(a){
  const v=figma.createVector();
  pending=a;preview={a,b:{},v};
  try{
    v.name="Figvam · Выберите конец стрелки";
    v.setPluginData("draft","1");
    v.fills=[];v.strokes=paint("#6041ca");v.strokeWeight=3;
    showArrow();
  }catch(e){cancelLink();throw e}
}
let editTimer=null,editingId=null,emptyLabel=null,destinationId=null,objectId=null;
let initialEdit=null;
function startInline(t,target){
  const page=figma.currentPage;
  page.selectedTextRange={node:t,start:0,end:t.characters.length};
  initialEdit={page,textId:t.id,targetId:target.id,original:t.characters};
}
function initialSelection(){
  const state=initialEdit,page=figma.currentPage,r=page.selectedTextRange;
  if(!state || state.page!==page || panelHidden || pending || !r || r.node.id!==state.textId)return false;
  return r.start===0 && r.end===state.original.length && r.node.characters===state.original;
}
function checkInlineDelete(){
  if(!initialEdit || initialSelection())return false;
  const state=initialEdit,page=figma.currentPage,r=page.selectedTextRange;
  initialEdit=null;
  if(panelHidden || pending || state.page!==page || !r || r.node.id!==state.textId ||
     r.node.characters!=="" || !state.original || r.start!==0 || r.end!==0 ||
     page.selection.length!==1 || page.selection[0].id!==state.textId)return false;
  const edge=selectedEdge(),block=selection()[0],target=edge?edge.v:block;
  if(!target || target.id!==state.targetId)return false;
  stopAutoEdit();
  // Keep the original text on the object in the undo history.
  if(state.original!=="\u200b")r.node.characters=state.original;
  removeSelected(target.id,edge,block);
  return true;
}
function selectDestination(target){
  destinationId=target.id;
  figma.currentPage.selection=[target];
}
function stopAutoEdit(){
  if(editTimer!==null)clearTimeout(editTimer);
  editTimer=null;
}
function discardEmptyLabel(){
  const f=emptyLabel;
  emptyLabel=null;
  if(!f || f.removed)return;
  const t=caption(f);
  if(!t || !t.characters || t.characters==="\u200b")f.remove();
}
function autoEdit(){
  stopAutoEdit();
  const page=figma.currentPage, sel=page.selection;
  const edge=selectedEdge();
  const block=sel.length===1 && selection()[0];
  const target=edge?edge.v:block;
  if(objectId && sel.length===1 && sel[0].id===objectId && !page.selectedTextRange)return;
  objectId=null;
  if(destinationId && sel.length===1 && sel[0].id===destinationId){
    editingId=null;return;
  }
  destinationId=null;
  if(emptyLabel && (!edge || edge.label!==emptyLabel))discardEmptyLabel();
  if(panelHidden || pending || !target || target.removed){
    editingId=null;return;
  }
  if(page.selectedTextRange){
    editingId=target.id;return;
  }
  if(editingId===target.id && sel[0].type==="TEXT"){
    // On leaving text edit mode, Delete must act on the whole block or line.
    objectId=target.id;
    page.selection=[target];
    return;
  }
  editingId=target.id;
  // Figma reports selection changes for both clicks and drags.
  const geometry=()=>{const r=box(target);return r && [r.x,r.y,r.width,r.height].join()};
  const before=geometry(),id=sel[0].id;
  editTimer=setTimeout(async()=>{
    editTimer=null;
    try{
      await ready;
      if(panelHidden || pending || page!==figma.currentPage || page.selectedTextRange ||
         target.removed || page.selection.length!==1 || page.selection[0].id!==id ||
         before!==geometry())return;
      if(edge)editArrow(edge,null,true);
      else editCaption(block);
    }catch(err){console.error(err);figma.notify("Не удалось открыть подпись для ввода",{error:true})}
  },150);
}
function onSelection(){
  try{
    if(checkInlineDelete())return;
    if(pending){
      const targets=selection().filter(n=>n.id!==pending.id);
      if(pending.removed || preview.v.removed)cancelLink();
      else if(!drag && targets.length===1){
        connect(pending,targets[0]);
        cancelLink();
        selectDestination(targets[0]);
        figma.commitUndo();
      }
    }
  }catch(e){console.error(e);figma.notify(errorText,{error:true})}
  sync();
  autoEdit();
}
function sync(){
  if(panelHidden)return;
  updatePorts();
  const nodes=selection(), n=nodes[0];
  const info=n && JSON.parse(data(n));
  if(info) delete info.text;
  const edge=selectedEdge();
  const active=!pending && figma.currentPage.selection.length===1 && (edge?edge.v:n);
  figma.ui.postMessage({info,count:nodes.length,pending:!!pending,arrow:!!edge,typing:!!figma.currentPage.selectedTextRange && !initialSelection(),chain:!!active && !edge && !!chainLinks(active),
    activeId:active?active.id:null,destination:!!active && active.id===destinationId});
}
function removeConnection(edge){
  if(edge.label && !edge.label.removed)edge.label.remove();
  if(!edge.v.removed)edge.v.remove();
}
function chainLinks(block){
  const live=edges.filter(e=>!e.v.removed && (!e.a.removed || e.a.id===block.id) && (!e.b.removed || e.b.id===block.id));
  const incoming=live.filter(e=>e.b.id===block.id),outgoing=live.filter(e=>e.a.id===block.id);
  if(incoming.length!==1 || outgoing.length!==1)return null;
  const a=incoming[0].a,b=outgoing[0].b;
  if(a.removed || b.removed || a.id===b.id || a.id===block.id || b.id===block.id)return null;
  return {a,b,links:[incoming[0],outgoing[0]],existing:live.find(e=>e.a.id===a.id && e.b.id===b.id)};
}
function bridgeChain(chain,keepSelection=false){
  if(!chain || chain.existing)return;
  const titles=[];
  for(const e of chain.links){
    if(!e.label || e.label.removed)continue;
    const text=caption(e.label);
    const title=text && text.characters.replace(/\u200b/g,"").trim();
    if(title && !titles.includes(title))titles.push(title);
  }
  const bridge=connect(chain.a,chain.b);
  if(bridge && titles.length){
    try{editArrow(bridge,titles.join(" → "),false,keepSelection)}
    catch(err){removeConnection(bridge);throw err}
  }
}
function removeSelected(id,edge,block){
  const page=figma.currentPage, target=edge?edge.v:block;
  if(pending || !target || target.removed || target.id!==id || page.selection.length!==1)return;
  figma.commitUndo();
  if(!edge)bridgeChain(chainLinks(block));
  page.selection=[];
  clearPorts();
  destinationId=editingId=null;
  if(edge)removeConnection(edge);
  else{
    for(const e of edges){
      if(!e.v.removed && (e.a.id===id || e.b.id===id))removeConnection(e);
    }
    blocks.delete(id);
    block.remove();
  }
  figma.commitUndo();
  sync();
}
function selectedEdge(){
  const sel=figma.currentPage.selection;
  if(sel.length!==1 || pending)return null;
  const n=sel[0];
  return edges.find(e=>!e.v.removed && !e.a.removed && !e.b.removed &&
    (e.v.id===n.id || (e.label && !e.label.removed && (e.label.id===n.id || n.parent===e.label))));
}
function placeLabel(edge){
  const f=edge.label;
  if(!f || f.removed || !edge.center)return;
  const t=caption(f);
  if(!t)return;
  const w=Math.max(14,t.width+12),h=t.height+4;
  if(Math.abs(f.width-w)>.05 || Math.abs(f.height-h)>.05)f.resize(w,h);
  const tr=f.parent.type==="PAGE"?[[1,0,0],[0,1,0]]:f.parent.absoluteTransform;
  const x=edge.center[0]-w/2-tr[0][2],y=edge.center[1]-h/2-tr[1][2];
  if(Math.abs(f.x-x)>.05)f.x=x;
  if(Math.abs(f.y-y)>.05)f.y=y;
}
function editArrow(edge,value,auto=false,keepSelection=false){
  let f=edge.label;
  if(!f || f.removed){
    f=figma.createFrame();
    f.name="Figvam · Подпись стрелки";
    f.setPluginData("arrowLabel",edge.v.id);
    f.fills=paint("#ffffff");f.cornerRadius=5;f.clipsContent=false;
    const parent=edge.v.parent;
    if(parent.type==="FRAME" && parent.layoutMode==="NONE")parent.appendChild(f);
    edge.label=f;
  }
  let t=caption(f);
  if(!t){
    t=figma.createText();f.appendChild(t);
    t.fontName=font;t.fontSize=14;t.fills=paint("#302b54");
    t.textAutoResize="WIDTH_AND_HEIGHT";t.x=6;t.y=2;
  }
  if(auto && !t.characters){
    t.characters="\u200b";
    emptyLabel=f;
  }else if(value || !t.characters)t.characters=value||"Текст";
  placeLabel(edge);
  if(value && keepSelection)return;
  if(value)figma.currentPage.selection=[f];
  else startInline(t,edge.v);
}
const caption=n=>n.children.find(c=>c.type==="TEXT");
function addCaption(n,s){
  const t=figma.createText();
  n.appendChild(t);
  t.fontName=font;t.fontSize=s.size;t.fills=paint(s.ink);
  t.textAlignHorizontal="CENTER";
  t.characters="Текст";
  return t;
}
function fitBlock(n,k,grow){
  const bg=n.children[0],t=caption(n);
  if(!bg || bg===t)return;
  if(!bg.constraints || bg.constraints.horizontal!=="SCALE" || bg.constraints.vertical!=="SCALE")
    bg.constraints={horizontal:"SCALE",vertical:"SCALE"};
  if(t){
    const width=Math.max(1,n.width*(k===2?0.5:k===3?0.68:0.86));
    if(t.textAutoResize!=="HEIGHT")t.textAutoResize="HEIGHT";
    if(Math.abs(t.width-width)>0.05)t.resize(width,Math.max(1,t.height));
    const need=Math.ceil(k===2?t.height*2+8:k===3?t.height*1.5+8:t.height+16);
    if(grow && t.characters && n.height<need)n.resize(n.width,need);
    const x=(n.width-t.width)/2,y=(n.height-t.height)/2;
    if(Math.abs(t.x-x)>0.05)t.x=x;
    if(Math.abs(t.y-y)>0.05)t.y=y;
    if(!t.constraints || t.constraints.horizontal!=="SCALE" || t.constraints.vertical!=="CENTER")
      t.constraints={horizontal:"SCALE",vertical:"CENTER"};
  }
  if(Math.abs(bg.width-n.width)>0.05 || Math.abs(bg.height-n.height)>0.05)bg.resize(n.width,n.height);
  if(bg.x!==0)bg.x=0;
  if(bg.y!==0)bg.y=0;
}
function editCaption(n){
  const s=JSON.parse(data(n));
  const t=caption(n)||addCaption(n,s);
  if(!t.characters)t.characters="Текст";
  fitBlock(n,s.kind,false);
  startInline(t,n);
}
function layout(n,s){
  const bg=n.children[0],t=caption(n)||addCaption(n,s), k=s.kind;
  const old=data(n);
  t.fontSize=s.size;t.fills=paint(s.ink);
  if(!old){
    const dims=[[164,72],[164,72],[162,124],[120,120]][k];
    n.resize(dims[0],dims[1]);
  }
  if(bg.type==="RECTANGLE")bg.cornerRadius=k===1?16:0;
  bg.fills=paint(s.fill);bg.strokes=paint(s.stroke);
  fitBlock(n,k,!!old && (JSON.parse(old).size!==s.size || JSON.parse(old).kind!==k));
  n.name="Figvam · "+(t.characters||names[k]).slice(0,40);
  delete s.text;
  n.setPluginData("block",JSON.stringify(s));
}
function makeBg(k){
  if(k===3)return figma.createEllipse();
  if(k!==2)return figma.createRectangle();
  const v=figma.createVector();
  v.vectorPaths=[{windingRule:"NONZERO",data:"M 50 0 L 100 50 L 50 100 L 0 50 Z"}];
  return v;
}
function create(s,from){
  const n=figma.createFrame();
  try{
    n.fills=[];n.clipsContent=false;
    n.appendChild(makeBg(s.kind));
    layout(n,s);
    const b=from && box(from), c=figma.viewport.center;
    n.x=b?b.x+b.width+72:c.x-n.width/2;
    n.y=b?b.y+(b.height-n.height)/2:c.y-n.height/2;
    if(dropPoint && pending){
      const dx=dropPoint.x-b.x-b.width/2,dy=dropPoint.y-b.y-b.height/2;
      const horizontal=Math.abs(dx)>=Math.abs(dy);
      n.x=dropPoint.x-n.width/2+(horizontal?Math.sign(dx)*n.width/2:0);
      n.y=dropPoint.y-n.height/2+(horizontal?0:Math.sign(dy)*n.height/2);
    }
    blocks.set(n.id,n);
    return n;
  }catch(e){n.remove();throw e}
}
// Build the path in page coordinates. Each bend is a rounded quarter turn.
function arrowPath(start,end,horizontal,detour){
  const [sx,sy]=start,[ex,ey]=end;
  const mid=detour==null?(horizontal?(sx+ex)/2:(sy+ey)/2):detour;
  const points=horizontal?[start,[mid,sy],[mid,ey],end]:[start,[sx,mid],[ex,mid],end];
  if(detour==null && (horizontal?sy===ey:sx===ex))points.splice(1,2);
  const commands=[["M",start]];
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function toward(a,b,d){
    const ratio=d/(dist(a,b)||1);
    return [a[0]+(b[0]-a[0])*ratio,a[1]+(b[1]-a[1])*ratio];
  }
  for(let i=1;i<points.length-1;i++){
    const a=points[i-1],p=points[i],b=points[i+1];
    const r=Math.min(16,dist(a,p)/2,dist(p,b)/2);
    if(r<.01){commands.push(["L",p]);continue}
    commands.push(["L",toward(p,a,r)],["C",toward(p,a,r*.448),toward(p,b,r*.448),toward(p,b,r)]);
  }
  const prev=points[points.length-2],len=dist(end,prev);
  const head=Math.min(10,len*.65),base=toward(end,prev,head);
  const nx=(ey-base[1])/2,ny=(base[0]-ex)/2;
  commands.push(["L",end],["M",[base[0]+nx,base[1]+ny]],["L",end],["L",[base[0]-nx,base[1]-ny]]);
  const left=Math.min(sx,ex,base[0]-Math.abs(nx)),top=Math.min(sy,ey,base[1]-Math.abs(ny));
  const fmt=n=>String(Math.round(n*1000)/1000);
  const path=commands.map(([cmd,...ps])=>cmd+" "+ps.map(([x,y])=>fmt(x-left)+" "+fmt(y-top)).join(" ")).join(" ");
  return {left,top,path};
}
function draw(edge){
  const {a,b,v}=edge;
  if(a.removed||b.removed||v.removed)return;
  const A=box(a),B=box(b),P=v.parent;
  if(!A||!B)return;
  const dx=B.x+B.width/2-A.x-A.width/2,dy=B.y+B.height/2-A.y-A.height/2;
  const gapX=Math.abs(dx)-(A.width+B.width)/2,gapY=Math.abs(dy)-(A.height+B.height)/2;
  const outside=!edge.side && Math.max(gapX,gapY)<4;
  const horizontal=edge.side?!!edge.side[0]:outside?Math.abs(dy)>=Math.abs(dx):gapX>=gapY;
  const x=edge.side?edge.side[0]:horizontal?(outside?1:Math.sign(dx)||1):0;
  const y=edge.side?edge.side[1]:horizontal?0:(outside?1:Math.sign(dy)||1);
  const start=[A.x+(1+x)*A.width/2,A.y+(1+y)*A.height/2];
  const end=[B.x+(outside?1+x:1-x)*B.width/2,B.y+(outside?1+y:1-y)*B.height/2];
  const detour=outside?Math.max(start[horizontal?0:1],end[horizontal?0:1])+32:null;
  edge.center=[(start[0]+end[0])/2,(start[1]+end[1])/2];
  if(outside)edge.center[horizontal?0:1]=detour;
  placeLabel(edge);
  const tr=P.type==="PAGE"?[[1,0,0],[0,1,0]]:P.absoluteTransform;
  const key=[start,end,horizontal,detour,tr[0][2],tr[1][2]].join();
  if(key===edge.key && v.x===edge.x && v.y===edge.y)return;
  const route=arrowPath(start,end,horizontal,detour);
  if(route.path!==edge.path){
    v.vectorPaths=[{windingRule:"NONZERO",data:route.path}];
    edge.path=route.path;
  }
  v.x=route.left-tr[0][2];v.y=route.top-tr[1][2];
  edge.x=v.x;edge.y=v.y;
  edge.key=key;
}
function plainFrame(p){
  if(!p || p.type!=="FRAME" || p.layoutMode!=="NONE" || p.locked)return false;
  const [a,b]=p.absoluteTransform;
  return a[0]===1 && a[1]===0 && b[0]===0 && b[1]===1;
}
function placeInSourceFrame(n,source){
  const p=source && source.parent;
  if(!plainFrame(p) || n.parent.type!=="PAGE")return;
  const x=n.x-p.absoluteTransform[0][2],y=n.y-p.absoluteTransform[1][2];
  if(x<0 || y<0 || x+n.width>p.width || y+n.height>p.height)return;
  p.appendChild(n);n.x=x;n.y=y;
}
function connect(a,b){
  const existing=edges.find(e=>!e.v.removed && e.a.id===a.id && e.b.id===b.id);
  if(existing){draw(existing);figma.notify("Эти фигуры уже соединены");return}
  const v=figma.createVector();
  try{
    v.name="Figvam · Стрелка";v.fills=[];v.strokes=paint("#777594");v.strokeWeight=2;
    v.setPluginData("ends",JSON.stringify([a.id,b.id]));
    if(a.parent.id===b.parent.id && plainFrame(a.parent))a.parent.appendChild(v);
    const edge={a,b,v};draw(edge);edges.push(edge);return edge;
  }catch(e){v.remove();throw e}
}
function finishCaption(node){
  if(panelHidden || node.type!=="TEXT" || !node.characters.endsWith("\n"))return;
  const page=figma.currentPage, range=page.selectedTextRange;
  if(!range || range.node.id!==node.id || range.start!==range.end ||
     range.end!==node.characters.length || node.hasMissingFont)return;
  const parent=node.parent;
  if(!parent || parent.type!=="FRAME" || !(data(parent)||parent.getPluginData("arrowLabel")))return;
  if(node.fontName.family!==font.family || node.fontName.style!==font.style)return;
  stopAutoEdit();
  node.deleteCharacters(node.characters.length-1,node.characters.length);
  editingId=data(parent)?parent.id:parent.getPluginData("arrowLabel");
  page.selection=[node];
}
function refresh(event){
  if(checkInlineDelete())return;
  positionPorts();
  const changes=new Map();
  for(const c of (event && (event.nodeChanges || event.documentChanges))||[]){
    if(c.type==="CREATE" && c.node && !c.node.removed && data(c.node))blocks.set(c.node.id,c.node);
    if(c.type==="DELETE"){
      const deleted=blocks.get(c.id);
      if(deleted && deleted.removed){
        try{bridgeChain(chainLinks(deleted),true)}
        catch(err){console.error(err);figma.notify("Не удалось соединить соседние блоки",{error:true})}
      }
      blocks.delete(c.id);
      for(const e of edges){
        if((e.a.id===c.id && e.a.removed) || (e.b.id===c.id && e.b.removed) ||
           (e.v.id===c.id && e.v.removed))removeConnection(e);
      }
    }
    if(c.type!=="PROPERTY_CHANGE" || !c.node || c.node.removed)continue;
    const node=c.node,n=data(node)?node:node.parent;
    if(c.properties.includes("characters"))finishCaption(node);
    if(!data(n))continue;
    const typing=node.type==="TEXT" && c.properties.some(p=>p==="characters"||p==="fontSize");
    changes.set(n,typing||changes.get(n)||false);
  }
  for(const [n,typing] of changes){
    const k=JSON.parse(data(n)).kind;
    fitBlock(n,k,typing);
    if(typing)n.name="Figvam · "+((caption(n)||{}).characters||names[k]).slice(0,40);
  }
  if(pending){
    if(pending.removed||preview.v.removed){cancelLink();sync()}
    else showArrow();
  }
  for(const e of edges)try{draw(e)}catch(err){console.error(err)}
}
function scan(){
  stopAutoEdit();discardEmptyLabel();editingId=null;
  clearPorts();cancelLink();edges=[];blocks.clear();
  const nodes=figma.currentPage.findAllWithCriteria({types:["VECTOR","FRAME","ELLIPSE"]});
  for(const n of nodes){
    if(data(n))blocks.set(n.id,n);
    else if(n.getPluginData("port")==="1" || n.getPluginData("draft")==="1")n.remove();
  }
  for(const n of blocks.values()){
    try{fitBlock(n,JSON.parse(data(n)).kind,false)}catch(err){console.error(err)}
  }
  const labels=new Map();
  for(const f of nodes)if(!f.removed && f.type==="FRAME" && f.getPluginData("arrowLabel"))labels.set(f.getPluginData("arrowLabel"),f);
  for(const v of nodes){
    if(v.removed)continue;
    const value=v.getPluginData("ends");
    if(!value)continue;
    const ids=JSON.parse(value),a=blocks.get(ids[0]),b=blocks.get(ids[1]);
    if(a&&b)edges.push({a,b,v,label:labels.get(v.id)});
  }
  refresh();sync();
}
async function handle(m){
  stopAutoEdit();
  const nodes=selection(),a=nodes[0],s=m.style;
  if(m.action==="cancel")cancelLink();
  const edge=selectedEdge();
  if(m.action==="remove")return removeSelected(m.id,edge,a);
  if(edge && ["text","yes","no"].includes(m.action)){
    editArrow(edge,m.action==="yes"?"да":m.action==="no"?"нет":null);
    figma.commitUndo();sync();return;
  }
  if(m.action==="text"){
    if(nodes.length!==1 || pending)return figma.notify("Выберите одну фигуру Figvam");
    editCaption(a);
  }
  if(m.action==="new"){
    const n=create(s,pending||a);
    placeInSourceFrame(n,pending||a);
    if(pending){
      try{connect(pending,n)}catch(e){n.remove();throw e}
      cancelLink();
    }
    figma.currentPage.selection=[n];
    if(!figma.viewport.bounds || box(n).x+n.width>figma.viewport.bounds.x+figma.viewport.bounds.width)
      figma.viewport.scrollAndZoomIntoView(a?[a,n]:[n]);
    editCaption(n);
  }
  if(m.action==="save" && nodes.length===1 && !pending){
    const page=figma.currentPage, range=page.selectedTextRange;
    if(JSON.parse(data(a)).kind!==s.kind){
      const old=a.children[0];a.insertChild(0,makeBg(s.kind));old.remove();
      if(s.kind===3 && a.width!==a.height){
        const d=Math.max(a.width,a.height);
        a.x+=(a.width-d)/2;a.y+=(a.height-d)/2;
        a.resize(d,d);
      }
    }
    layout(a,s);refresh();
    const t=caption(a);
    if(range && range.node.id===t.id){
      page.selection=[t];
      page.selectedTextRange={node:t,start:range.start,end:range.end};
    }
  }
  figma.commitUndo();sync();
}
figma.showUI(__html__,{width:384,height:310,title:"Figvam"});
const ready=figma.loadFontAsync(font);
figma.ui.onmessage=async m=>{
  try{
    if(m.action==="ready"){sync();return}
    if(m.action==="hide"){hidePanel();return}
    await ready;await handle(m)
  }
  catch(e){console.error(e);figma.notify(errorText,{error:true})}
};
let edgeTimer=null;
function watchEdges(){
  if(typeof setTimeout!=="function")return;
  edgeTimer=setTimeout(()=>{
    edgeTimer=null;
    for(const e of edges)try{draw(e)}catch(err){console.error(err)}
    watchEdges();
  },120);
}
figma.on("selectionchange",onSelection);
figma.on("close",()=>{stopAutoEdit();discardEmptyLabel();clearPorts();cancelLink();if(edgeTimer!==null)clearTimeout(edgeTimer);edgeTimer=null});
let watchedPage;
function watchPage(){
  if(watchedPage)watchedPage.off("nodechange",refresh);
  watchedPage=figma.currentPage;
  watchedPage.on("nodechange",refresh);
  scan();
}
figma.on("currentpagechange",watchPage);
watchPage();
watchEdges();
