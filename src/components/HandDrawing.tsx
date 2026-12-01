import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Point } from '../domain/dimensionDrawing';
import { cardinalHouseGaps, changeSegmentLength, moveOutline, moveOutlineVertex, nextPoint, normalizeOutline, snapPoint, straightenSegment, visibleGridStep } from '../domain/handDrawing';

type View={x:number;y:number;w:number;h:number};
type Tool='select'|'pan'|'rectangle'|'polyline';
type PointerStart={id:number;point:Point;screen:Point;pan:boolean;moved:boolean;selection?:{house:number;vertex:number|null;outline:Point[]};box?:boolean};
const initialView:View={x:-20000,y:-13000,w:40000,h:26000};
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);

export function HandDrawing({currentOutline,onDesign,onError}:{currentOutline:Point[];onDesign:(outlines:Point[][])=>boolean;onError:(message:string)=>void}) {
  const [open,setOpen]=useState(false),[tool,setTool]=useState<Tool>('rectangle');
  const [orthogonal,setOrthogonal]=useState(true),[outlines,setOutlines]=useState<Point[][]>([]);
  const [active,setActive]=useState<Point[]>([]),[corner,setCorner]=useState<Point|null>(null),[hover,setHover]=useState<Point|null>(null);
  const gridSize=10,[selectedHouse,setSelectedHouse]=useState<number|null>(null);
  const [boxSelected,setBoxSelected]=useState<number[]>([]),[selectionBox,setSelectionBox]=useState<{from:Point;to:Point}|null>(null);
  const [selected,setSelected]=useState<{house:number;edge:number}|null>(null),[lengthDraft,setLengthDraft]=useState('');
  const [drawWidth,setDrawWidth]=useState(''),[drawHeight,setDrawHeight]=useState(''),[drawLength,setDrawLength]=useState('');
  const [rectangleField,setRectangleField]=useState<'width'|'height'>('width');
  const [view,setView]=useState<View>(initialView),[space,setSpace]=useState(false),[message,setMessage]=useState(''),[confirmImport,setConfirmImport]=useState(false),[confirmDelete,setConfirmDelete]=useState<number[]|null>(null);
  const [canvasWidth,setCanvasWidth]=useState(0),[helpOpen,setHelpOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLElement>(null),confirmDialog=useRef<HTMLElement>(null),canvas=useRef<SVGSVGElement>(null),snapMarker=useRef<HTMLDivElement>(null),helpButton=useRef<HTMLButtonElement>(null);
  const widthInput=useRef<HTMLInputElement>(null),heightInput=useRef<HTMLInputElement>(null),lineInput=useRef<HTMLInputElement>(null),edgeInput=useRef<HTMLInputElement>(null);
  const pointers=useRef(new Map<number,Point>()),start=useRef<PointerStart|null>(null);
  const hoverFrame=useRef<number|null>(null),hoverScreen=useRef<Point|null>(null);
  const gesture=useRef<{distance:number;center:Point}|null>(null),viewRef=useRef(view);
  const openingFit=useRef(false);
  viewRef.current=view;
  const allPoints=[...outlines.flat(),...active,...(corner?[corner]:[])];
  const selectedIndices=boxSelected.length?boxSelected:selectedHouse===null?[]:[selectedHouse];
  const gridStep=visibleGridStep(gridSize,view.w,canvasWidth||800);
  const svgPoint=(clientX:number,clientY:number):Point=>{
    const matrix=canvas.current?.getScreenCTM();
    if(!matrix) return {x:0,y:0};
    const point=new DOMPoint(clientX,clientY).matrixTransform(matrix.inverse());
    return {x:point.x,y:point.y};
  };
  const tolerance=()=>10*viewRef.current.w/(canvasWidth||800);
  const gridSnap=(point:Point)=>{const grid={x:Math.round(point.x/gridStep)*gridStep,y:Math.round(point.y/gridStep)*gridStep};return distance(point,grid)<=tolerance()?grid:null;};
  const candidateFromPoint=(point:Point,from?:Point)=>{
    const snapped=snapPoint(point,allPoints,tolerance(),gridStep);
    if(from && active.length>=3 && distance(snapped,active[0])<=tolerance()) return active[0];
    return from?nextPoint(from,snapped,orthogonal):snapped;
  };
  const candidate=(clientX:number,clientY:number,from?:Point)=>candidateFromPoint(svgPoint(clientX,clientY),from);
  const hideSnap=()=>{if(snapMarker.current) snapMarker.current.style.visibility='hidden';};
  const snapMove=useRef<(event:PointerEvent)=>void>(()=>{});
  snapMove.current=(event)=>{
    const marker=snapMarker.current,svg=canvas.current,current=start.current;
    if(!marker || !svg || event.pointerType==='touch' || gesture.current || current?.pan || current?.box || (tool==='select' || tool==='pan') && !current?.selection) {hideSnap();return;}
    const matrix=svg.getScreenCTM();
    if(!matrix) {hideSnap();return;}
    const raw=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    const selection=current?.selection;
    const anchor=selection?.vertex===null?{x:selection.outline[0].x+raw.x-current!.point.x,y:selection.outline[0].y+raw.y-current!.point.y}:raw;
    const grid=gridSnap(anchor);
    const endpoints=selection?.vertex!=null?outlines.flatMap((points,index)=>index===selection.house?[]:points):allPoints;
    const point=selection?.vertex===null?grid:selection?.vertex!=null?snapPoint(raw,endpoints,tolerance(),gridStep):candidateFromPoint(raw,tool==='polyline'?active.at(-1):undefined);
    const snapped=point && (grid && point.x===grid.x && point.y===grid.y || endpoints.some(end=>end.x===point.x && end.y===point.y && distance(raw,end)<=tolerance()));
    if(!point || !snapped) {hideSnap();return;}
    const screen=new DOMPoint(point.x,point.y).matrixTransform(matrix);
    const wrap=svg.parentElement!,rect=wrap.getBoundingClientRect();
    marker.style.transform=`translate3d(${screen.x-rect.left-wrap.clientLeft-5}px,${screen.y-rect.top-wrap.clientTop-5}px,0)`;
    marker.style.visibility='visible';
  };
  const zoom=(factor:number,screen?:Point)=>{
    const rect=canvas.current?.getBoundingClientRect();
    const anchor=screen && rect?svgPoint(screen.x,screen.y):{x:viewRef.current.x+viewRef.current.w/2,y:viewRef.current.y+viewRef.current.h/2};
    setView(old=>{
      const w=Math.max(800,Math.min(300000,old.w*factor)),h=old.h*w/old.w;
      return {x:anchor.x-(anchor.x-old.x)*w/old.w,y:anchor.y-(anchor.y-old.y)*h/old.h,w,h};
    });
  };
  const reset=()=>{
    if(!allPoints.length) {setView(initialView);return;}
    const xs=allPoints.map(point=>point.x),ys=allPoints.map(point=>point.y);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    const rect=canvas.current?.getBoundingClientRect(),ratio=rect?.width && rect.height?rect.width/rect.height:initialView.w/initialView.h;
    const w=Math.max(16000,right-left+6000,(bottom-top+6000)*ratio),h=w/ratio;
    setView({x:(left+right-w)/2,y:(top+bottom-h)/2,w,h});
  };
  useLayoutEffect(()=>{
    if(!open || !canvas.current) return;
    const rect=canvas.current.getBoundingClientRect();
    if(!rect.width || !rect.height) return;
    setCanvasWidth(rect.width);
    if(openingFit.current) {
      openingFit.current=false;
      const xs=currentOutline.map(point=>point.x),ys=currentOutline.map(point=>point.y),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
      const ratio=rect.width/rect.height,w=Math.max(16000,right-left+6000,(bottom-top+6000)*ratio),h=w/ratio;
      setView({x:(left+right-w)/2,y:(top+bottom-h)/2,w,h});
    } else setView(old=>{const h=old.w*rect.height/rect.width;return Math.abs(h-old.h)<1?old:{...old,y:old.y+(old.h-h)/2,h};});
  },[open]);
  useEffect(()=>{
    if(!open || !canvas.current) return;
    const element=canvas.current;
    const wheel=(event:WheelEvent)=>{event.preventDefault();zoom(event.deltaY<0?.85:1/.85,{x:event.clientX,y:event.clientY});};
    element.addEventListener('wheel',wheel,{passive:false});
    return ()=>element.removeEventListener('wheel',wheel);
  },[open]);
  useEffect(()=>{
    if(!open || !canvas.current) return;
    const element=canvas.current;
    const move=(event:PointerEvent)=>snapMove.current(event);
    const hide=()=>hideSnap();
    element.addEventListener('pointermove',move);
    element.addEventListener('pointerleave',hide);
    element.addEventListener('pointercancel',hide);
    return ()=>{element.removeEventListener('pointermove',move);element.removeEventListener('pointerleave',hide);element.removeEventListener('pointercancel',hide);};
  },[open]);
  useEffect(()=>{hideSnap();},[tool]);
  useEffect(()=>{
    if(!open || !canvas.current) return;
    const element=canvas.current;
    const observer=new ResizeObserver(()=>{
      const rect=element.getBoundingClientRect();
      if(!rect.width || !rect.height) return;
      setCanvasWidth(rect.width);
      setView(old=>{
        const h=old.w*rect.height/rect.width;
        return Math.abs(h-old.h)<1?old:{...old,y:old.y+(old.h-h)/2,h};
      });
    });
    observer.observe(element);
    return ()=>observer.disconnect();
  },[open]);
  useEffect(()=>{
    if(!helpOpen) return;
    const outside=(event:PointerEvent)=>{if(!helpButton.current?.contains(event.target as Node) && !(event.target as Element).closest('.hand-help-panel')) setHelpOpen(false);};
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[helpOpen]);
  useEffect(()=>{
    if(!open) return;
    (confirmImport || confirmDelete?confirmDialog:dialog).current?.focus({preventScroll:true});
  },[open,confirmImport,confirmDelete]);
  const focusAndSelect=(input:HTMLInputElement|null)=>{if(!input)return;input.focus({preventScroll:true});input.select();};
  useEffect(()=>{if(selected) focusAndSelect(edgeInput.current);},[selected]);
  useEffect(()=>{if(open && corner) focusAndSelect((rectangleField==='width'?widthInput:heightInput).current);},[rectangleField]);
  useEffect(()=>{
    if(!open) return;
    const down=(event:KeyboardEvent)=>{
      const input=event.target instanceof HTMLInputElement;
      if(event.code==='Space' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLButtonElement)) {event.preventDefault();setSpace(true);}
      if(event.key==='Escape') {
        event.preventDefault();event.stopPropagation();
        if(confirmImport) setConfirmImport(false);
        else if(confirmDelete) setConfirmDelete(null);
        else if(helpOpen) setHelpOpen(false);
        else if(selected) {setSelected(null);setLengthDraft('');}
        else if(input && (event.target===widthInput.current || event.target===heightInput.current || event.target===lineInput.current)) {setDrawWidth('');setDrawHeight('');setDrawLength('');canvas.current?.focus();}
        else if(active.length || corner) {setActive([]);setCorner(null);setHover(null);setDrawWidth('');setDrawHeight('');setDrawLength('');setRectangleField('width');setMessage('已取消当前轮廓，可继续使用当前绘制工具。');}
        else close();
        return;
      }
      if(!confirmImport && !confirmDelete && !input && !(event.target instanceof HTMLButtonElement) && /^\d$/.test(event.key)) {
        if(tool==='rectangle' && corner) {event.preventDefault();if(rectangleField==='width') {setDrawWidth(old=>old+event.key);widthInput.current?.focus();} else {setDrawHeight(old=>old+event.key);heightInput.current?.focus();}}
        else if(tool==='polyline' && active.length && hover) {event.preventDefault();setDrawLength(old=>old+event.key);lineInput.current?.focus();}
      }
      if(event.key==='Enter' && active.length && !input) finishPolyline();
      if(event.key==='Delete' && !confirmImport && !confirmDelete && tool==='select' && selectedIndices.length && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLElement && event.target.isContentEditable)) {event.preventDefault();setConfirmDelete(selectedIndices);}
      if(event.key==='Tab') {
        if(tool==='rectangle' && corner && ((!input && !(event.target instanceof HTMLButtonElement)) || event.target===widthInput.current || event.target===heightInput.current)) {event.preventDefault();setRectangleField(old=>old==='width'?'height':'width');return;}
        const elements=[...(confirmImport || confirmDelete?confirmDialog.current:dialog.current)!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)')];
        const first=elements[0],last=elements.at(-1);
        if(event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
        else if(!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
      }
    };
    const up=(event:KeyboardEvent)=>{if(event.code==='Space') setSpace(false);};
    document.addEventListener('keydown',down,true);document.addEventListener('keyup',up,true);
    return ()=>{document.removeEventListener('keydown',down,true);document.removeEventListener('keyup',up,true);};
  },[open,active,corner,hover,selected,rectangleField,confirmImport,confirmDelete,helpOpen,tool,selectedHouse,boxSelected]);
  function close() {setOpen(false);setHelpOpen(false);setConfirmImport(false);setConfirmDelete(null);setSpace(false);setDrawWidth('');setDrawHeight('');setDrawLength('');setRectangleField('width');pointers.current.clear();start.current=null;gesture.current=null;if(hoverFrame.current!==null) cancelAnimationFrame(hoverFrame.current);hoverFrame.current=null;trigger.current?.focus();}
  function openDrawing() {
    const outline=currentOutline.every(point=>Number.isFinite(point.x) && Number.isFinite(point.y))?currentOutline:[];
    setOutlines(outline.length?[outline]:[]);setTool('select');setSelectedHouse(null);setBoxSelected([]);setSelected(null);
    setActive([]);setCorner(null);setHover(null);setMessage(outline.length?'当前房屋尺寸已载入，可直接编辑或继续绘制。':'当前房屋尺寸无效，请先在设计参数中修正。');
    openingFit.current=outline.length>0;if(!outline.length) setView(initialView);setOpen(true);
  }
  function addRectangle(a:Point,b:Point) {
    const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
    try {const points=normalizeOutline([{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}]);setOutlines(old=>[...old,points]);setCorner(null);setDrawWidth('');setDrawHeight('');setRectangleField('width');setMessage('已添加矩形房屋。');}
    catch(error) {setMessage((error as Error).message);}
  }
  function finishPolyline() {
    try {const points=normalizeOutline(active,true);setOutlines(old=>[...old,points]);setActive([]);setHover(null);setMessage('已添加多线段房屋。');}
    catch(error) {setMessage((error as Error).message);}
  }
  function addPoint(point:Point) {
    if(!active.length) {setActive([point]);setMessage('连续点击绘制线段；点击起点或“完成轮廓”闭合。');return;}
    if(distance(point,active[0])<=tolerance() && active.length>=3) {finishPolyline();return;}
    const next=nextPoint(active.at(-1)!,point,orthogonal);
    if(distance(next,active.at(-1)!)<1) return;
    setActive(old=>[...old,next]);
  }
  function commitRectangle() {
    if(!corner) return;
    const target=hover ?? {x:corner.x+1000,y:corner.y+1000};
    const width=drawWidth===''?Math.round(Math.abs(target.x-corner.x)):Number(drawWidth);
    const height=drawHeight===''?Math.round(Math.abs(target.y-corner.y)):Number(drawHeight);
    if(!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<400 || height<400 || width>100000 || height>100000) {setMessage('矩形宽度和高度须为 400–100000 mm 的整数。');return;}
    addRectangle(corner,{x:corner.x+(target.x<corner.x?-width:width),y:corner.y+(target.y<corner.y?-height:height)});
  }
  function commitSegment() {
    if(!active.length || !hover) return;
    const length=Number(drawLength),from=active.at(-1)!,direction=nextPoint(from,hover,orthogonal),dx=direction.x-from.x,dy=direction.y-from.y;
    if(!Number.isSafeInteger(length) || length<1 || length>100000 || Math.hypot(dx,dy)<1) {setMessage('请先移动鼠标确定方向，再输入 1–100000 mm 的整数长度。');return;}
    const scale=length/Math.hypot(dx,dy);
    addPoint({x:Math.round(from.x+dx*scale),y:Math.round(from.y+dy*scale)});setDrawLength('');
  }
  function pointerDown(event:React.PointerEvent<SVGSVGElement>) {
    if(event.button===2) return;
    if(!space && event.button!==1 && event.target!==event.currentTarget && (event.target as Element).closest('[data-edit-edge]')) return;
    const screen={x:event.clientX,y:event.clientY};pointers.current.set(event.pointerId,screen);
    if(pointers.current.size===2) {
      start.current=null;
      const [a,b]=[...pointers.current.values()];gesture.current={distance:distance(a,b),center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
      return;
    }
    const element=event.target as Element,vertexElement=element.closest('[data-hand-vertex]');
    const pan=event.button===1 || space || tool==='pan' && !vertexElement;
    if((tool==='select' || vertexElement) && !pan) {
      const houseElement=element.closest('[data-hand-house]');
      if(!houseElement) {
        const point=svgPoint(screen.x,screen.y);
        setSelectedHouse(null);setBoxSelected([]);setSelected(null);
        start.current={id:event.pointerId,point,screen,pan:false,moved:false,box:true};
        event.currentTarget.setPointerCapture(event.pointerId);return;
      }
      const house=Number(houseElement.getAttribute('data-hand-house'));
      setSelectedHouse(house);setBoxSelected([]);setSelected(null);
      start.current={id:event.pointerId,point:svgPoint(screen.x,screen.y),screen,pan:false,moved:false,selection:{house,vertex:vertexElement?Number(vertexElement.getAttribute('data-hand-vertex')):null,outline:outlines[house]}};
    } else start.current={id:event.pointerId,point:candidate(event.clientX,event.clientY,tool==='polyline'?active.at(-1):undefined),screen,pan,moved:false};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event:React.PointerEvent<SVGSVGElement>) {
    const screen={x:event.clientX,y:event.clientY};
    if(pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId,screen);
    if(pointers.current.size===2 && gesture.current) {
      const [a,b]=[...pointers.current.values()],center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const factor=gesture.current.distance/distance(a,b);
      if(Number.isFinite(factor) && factor>0) zoom(factor,center);
      const dx=center.x-gesture.current.center.x,dy=center.y-gesture.current.center.y;
      setView(old=>({ ...old,x:old.x-dx*old.w/(canvas.current?.clientWidth||800),y:old.y-dy*old.h/(canvas.current?.clientHeight||520)}));
      gesture.current={distance:distance(a,b),center};return;
    }
    const current=start.current;
    if(current?.id===event.pointerId) {
      if(distance(screen,current.screen)>5) current.moved=true;
      if(current.box) {if(current.moved) setSelectionBox({from:current.point,to:svgPoint(screen.x,screen.y)});return;}
      if(current.selection) {
        if(current.moved) {
          const {house,vertex,outline}=current.selection;
          const raw=svgPoint(screen.x,screen.y);
          const anchor={x:outline[0].x+raw.x-current.point.x,y:outline[0].y+raw.y-current.point.y};
          const target=vertex===null?gridSnap(anchor)??anchor:snapPoint(raw,outlines.flatMap((points,index)=>index===house?[]:points),tolerance(),gridStep);
          try {
            const updated=vertex===null?moveOutline(outline,target.x-outline[0].x,target.y-outline[0].y):moveOutlineVertex(outline,vertex,target);
            setOutlines(previous=>previous.map((points,index)=>index===house?updated:points));
          } catch { /* 拖动经过无效形状时保留上一个有效轮廓。 */ }
        }
        return;
      }
      if(current.pan) {
        const before=svgPoint(current.screen.x,current.screen.y),after=svgPoint(screen.x,screen.y);
        setView(old=>({...old,x:old.x+before.x-after.x,y:old.y+before.y-after.y}));
        current.screen=screen;return;
      }
    }
    if(tool==='select') return;
    hoverScreen.current=screen;
    if(hoverFrame.current===null) hoverFrame.current=requestAnimationFrame(()=>{
      const latest=hoverScreen.current;
      if(latest) setHover(candidate(latest.x,latest.y,tool==='polyline'?active.at(-1):undefined));
      hoverFrame.current=null;
    });
  }
  function pointerUp(event:React.PointerEvent<SVGSVGElement>) {
    if(event.button===2) return;
    pointers.current.delete(event.pointerId);
    if(gesture.current) {if(pointers.current.size<2) gesture.current=null;start.current=null;return;}
    const current=start.current;
    if(!current || current.id!==event.pointerId) return;
    start.current=null;
    if(current.box) {
      if(current.moved) {
        const to=svgPoint(event.clientX,event.clientY),left=Math.min(current.point.x,to.x),right=Math.max(current.point.x,to.x),top=Math.min(current.point.y,to.y),bottom=Math.max(current.point.y,to.y);
        const matches=outlines.flatMap((points,index)=>{
          const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
          return Math.max(...xs)>=left && Math.min(...xs)<=right && Math.max(...ys)>=top && Math.min(...ys)<=bottom?[index]:[];
        });
        setBoxSelected(matches);setSelectedHouse(matches.length===1?matches[0]:null);setMessage(`已框选 ${matches.length} 栋房屋。`);
      }
      setSelectionBox(null);return;
    }
    if(current.selection) {if(current.moved) setMessage('房屋轮廓已调整。');return;}
    if(current.pan || event.button===1) return;
    if(tool==='select') return;
    const point=candidate(event.clientX,event.clientY,tool==='polyline'?active.at(-1):undefined);
    if(tool==='rectangle') {
      if(corner) addRectangle(corner,point);
      else if(current.moved) addRectangle(current.point,point);
      else {setCorner(point);setRectangleField('width');setMessage('点击对角点或拖动，完成矩形。');}
    } else if(!current.moved) {addPoint(point);setDrawLength('');}
  }
  function editLength() {
    if(!selected) return;
    const length=Number(lengthDraft);
    try {
      const updated=changeSegmentLength(outlines[selected.house],selected.edge,length);
      setOutlines(old=>old.map((outline,index)=>index===selected.house?updated:outline));setSelected(null);setMessage('线段长度已更新。');
    } catch(error) {setMessage((error as Error).message);}
  }
  function straighten(axis:'x'|'y') {
    if(!selected) return;
    try {const updated=straightenSegment(outlines[selected.house],selected.edge,axis);setOutlines(old=>old.map((outline,index)=>index===selected.house?updated:outline));setSelected(null);setMessage('线段已改为正交方向。');}
    catch(error) {setMessage((error as Error).message);}
  }
  function importHouses() {
    try {
      if(active.length || corner) throw new Error('请先完成或取消当前轮廓。');
      outlines.forEach(points=>normalizeOutline(points));
      setConfirmImport(true);
    } catch(error) {const message=(error as Error).message;setMessage(message);onError(message);}
  }
  function confirmDesign() {setConfirmImport(false);if(onDesign(outlines)) close();}
  function deleteSelectedHouse() {
    if(!confirmDelete) return;
    setOutlines(old=>old.filter((_,index)=>!confirmDelete.includes(index)));
    setMessage(`已删除 ${confirmDelete.length} 栋房屋。`);setSelectedHouse(null);setBoxSelected([]);setSelected(null);setConfirmDelete(null);
  }
  const display=[...outlines,...(active.length?[active]:[])];
  const font=14*view.w/(canvasWidth||800);
  const rectangleAnchor=corner ?? (tool==='rectangle' && start.current?.moved && !start.current.pan ? start.current.point : null);
  const rectangleEnd=rectangleAnchor && hover?{x:rectangleAnchor.x+(hover.x<rectangleAnchor.x?-1:1)*(drawWidth && Number(drawWidth)>0?Number(drawWidth):Math.abs(hover.x-rectangleAnchor.x)),y:rectangleAnchor.y+(hover.y<rectangleAnchor.y?-1:1)*(drawHeight && Number(drawHeight)>0?Number(drawHeight):Math.abs(hover.y-rectangleAnchor.y))}:null;
  const previewStart=active.at(-1),previewDirection=previewStart && hover?nextPoint(previewStart,hover,orthogonal):null,previewDistance=previewStart && previewDirection?distance(previewStart,previewDirection):0;
  const previewLine=previewStart && previewDirection ? {start:previewStart,end:drawLength && Number(drawLength)>0 && previewDistance>0?{x:previewStart.x+(previewDirection.x-previewStart.x)*Number(drawLength)/previewDistance,y:previewStart.y+(previewDirection.y-previewStart.y)*Number(drawLength)/previewDistance}:previewDirection} : null;
  const overlayAt=(point:Point)=>({left:`${Math.max(12,Math.min(88,(point.x-view.x)/view.w*100))}%`,top:`${Math.max(10,Math.min(90,(point.y-view.y)/view.h*100))}%`});
  const offsetFromLine=(point:Point,vertical:boolean)=>({x:point.x+(vertical?-24*view.w/(canvasWidth||800):0),y:point.y+(vertical?0:24*view.w/(canvasWidth||800))});
  let importError='';
  try {outlines.forEach(points=>normalizeOutline(points));} catch(error) {importError=(error as Error).message;}
  const selectedEdge=selected?{start:outlines[selected.house]?.[selected.edge],end:outlines[selected.house]?.[(selected.edge+1)%outlines[selected.house].length]}:null;
  const diagonal=selectedEdge?.start && selectedEdge.end && selectedEdge.start.x!==selectedEdge.end.x && selectedEdge.start.y!==selectedEdge.end.y;
  const gaps=tool==='select' && selectedIndices.length===1?cardinalHouseGaps(outlines,selectedIndices[0]):[];
  const helpPosition={top:'calc(100% + 4px)',right:window.innerWidth<=800?44:48};
  return <>
    <button ref={trigger} type="button" className="icon-action hand-drawing-trigger" aria-label="手绘图纸" title="手绘图纸" onClick={openDrawing}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4" width="14" height="15" rx="1.5" stroke="currentColor" strokeWidth="1.7"/><path d="M6.5 15.5 10 12l2.2 2.2 2.1-2.1M13 19l6.9-6.9a1.5 1.5 0 0 1 2.1 2.1L15.1 21l-3 .9.9-2.9Z" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg><span>编辑草图</span></button>
    {open && createPortal(<div className="dimension-overlay" onPointerDown={event=>{if(event.target===event.currentTarget) close();}}>
      <section ref={dialog} className="dimension-dialog hand-dialog" role="dialog" aria-modal="true" aria-labelledby="hand-title" tabIndex={-1}>
        <header className="hand-dialog-header"><div><h2 id="hand-title">手绘图纸</h2><p>单位：mm · 上北下南 · 每个闭合轮廓为一栋房屋</p></div><button ref={helpButton} className="dimension-close hand-header-help" title="绘图帮助" aria-label="绘图帮助" aria-expanded={helpOpen} aria-controls="hand-help-panel" onClick={()=>setHelpOpen(old=>!old)}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4.4 1.6c-.9.9-1.9 1.2-1.9 2.8M12 17.5h.01"/></svg></button><button className="dimension-close" aria-label="关闭手绘图纸" onClick={close}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>{helpOpen && <div id="hand-help-panel" className="hand-help-panel" style={helpPosition}><ol><li>选择／编辑：空白处拖出框选多栋。</li><li>房屋可拖动并吸附网格，四向间距分别标注。</li><li>角点可直接拖动，松开后继续原工具。</li><li>矩形起点确定后，宽度线上显示输入框；Tab 切到高度线，Enter 按尺寸绘制。</li><li>连续多线段移动鼠标确定方向后输入长度，Enter 绘制该段。</li><li>点击已绘线段可原位修改长度，Enter 应用，Esc 取消。</li><li>Delete 删除前会确认。</li><li>右键切回选择。</li><li>平移工具可左键拖动。</li></ol></div>}</header>
        <div className="hand-toolbar">
          <button className="hand-tool-button" title="选择／编辑" aria-label="选择／编辑" aria-pressed={tool==='select'} onClick={()=>{setTool('select');setActive([]);setCorner(null);setHover(null);setDrawWidth('');setDrawHeight('');setDrawLength('');}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3l6 17 2.5-6.5L19 11z"/><path d="M12.5 13.5l5 6"/></svg></button>
          <button className="hand-tool-button" title="平移" aria-label="平移" aria-pressed={tool==='pan'} onClick={()=>{setTool('pan');setActive([]);setCorner(null);setHover(null);setSelectedHouse(null);setBoxSelected([]);setSelected(null);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14V9a1.5 1.5 0 0 1 3 0v3-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v7c0 4-2 7-6 7h-1c-2 0-3-1-4-3l-3-4a1.5 1.5 0 0 1 2-2z"/></svg></button>
          <button className="hand-tool-button" title="矩形" aria-label="矩形" aria-pressed={tool==='rectangle'} onClick={()=>{setTool('rectangle');setActive([]);setHover(null);setSelectedHouse(null);setBoxSelected([]);setSelected(null);}}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="1"/></svg></button>
          <button className="hand-tool-button" title="连续多线段" aria-label="连续多线段" aria-pressed={tool==='polyline'} onClick={()=>{setTool('polyline');setCorner(null);setHover(null);setSelectedHouse(null);setBoxSelected([]);setSelected(null);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18l6-12 6 10 6-8"/><circle cx="3" cy="18" r="1.5"/><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="16" r="1.5"/><circle cx="21" cy="8" r="1.5"/></svg></button>
          <span className="hand-toolbar-divider" aria-hidden="true"/>
          <button className="hand-tool-button hand-action-group" title="撤销上一段" aria-label="撤销上一段" disabled={!active.length} onClick={()=>setActive(old=>old.slice(0,-1))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19L9 5l5 10"/><path d="M16 8l5 6m0-6l-5 6"/></svg></button>
          <button className="hand-tool-button hand-action-group" title="完成轮廓" aria-label="完成轮廓" disabled={!active.length} onClick={finishPolyline}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8l7-5 9 6-3 11H5z"/><path d="M8 12l3 3 5-6"/></svg></button>
          <button className="hand-tool-button hand-action-group" title="撤销上一栋" aria-label="撤销上一栋" disabled={!outlines.length} onClick={()=>{setOutlines(old=>old.slice(0,-1));setSelectedHouse(null);setBoxSelected([]);setSelected(null);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12l9-8 9 8M6 10v10h12V10"/><path d="M15 15H9m0 0 2-2m-2 2 2 2"/></svg></button>
          <button className="hand-tool-button hand-action-group" title="删除选中房屋" aria-label="删除选中房屋" disabled={tool!=='select' || !selectedIndices.length} onClick={()=>setConfirmDelete(selectedIndices)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button>
          <button className="hand-tool-button hand-orthogonal-toggle" type="button" aria-pressed={orthogonal} aria-label="水平／垂直约束" title={orthogonal?'关闭水平／垂直约束':'开启水平／垂直约束'} onClick={()=>setOrthogonal(value=>!value)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V5h14M5 12h7V5"/><path d="M8 19h9M17 19l-2-2m2 2-2 2M19 8v9M19 17l-2-2m2 2 2-2"/></svg></button>
          <div className="hand-toolbar-status"><span>当前网格 {gridStep.toLocaleString('zh-CN')} mm</span><span>{outlines.length} 栋已完成{selectedIndices.length?` · 已选中 ${selectedIndices.length} 栋`:''}</span></div>
        </div>
        <div className="hand-canvas-wrap" onPointerLeave={()=>{if(!start.current && !corner && !active.length) setHover(null);}}>
          <svg ref={canvas} className={`hand-canvas${tool==='select'?' is-select':tool==='pan'?' is-pan':''}`} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} onContextMenu={event=>{event.preventDefault();if(tool!=='rectangle' && tool!=='polyline')return;if(active.length || corner) {setActive([]);setCorner(null);setHover(null);setDrawWidth('');setDrawHeight('');setDrawLength('');setRectangleField('width');setMessage('已取消当前轮廓，可继续使用当前绘制工具。');} else {setTool('select');setHover(null);setMessage('已切换到选择／编辑。');}start.current=null;}} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={event=>{pointers.current.delete(event.pointerId);start.current=null;gesture.current=null;setSelectionBox(null);}} aria-label="手绘房屋画布">
            <defs><pattern id="hand-grid" width={gridStep} height={gridStep} patternUnits="userSpaceOnUse"><path d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`} fill="none" stroke="#dfeae3" strokeWidth={view.w/900}/></pattern><pattern id="hand-major-grid" width={gridStep*10} height={gridStep*10} patternUnits="userSpaceOnUse"><path d={`M ${gridStep*10} 0 L 0 0 0 ${gridStep*10}`} fill="none" stroke="#b8cec0" strokeWidth={view.w/500}/></pattern></defs>
            <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="#f9fcfa"/>
            <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#hand-grid)" pointerEvents="none"/>
            <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#hand-major-grid)" pointerEvents="none"/>
            {display.map((points,house)=><g key={house} data-hand-house={house<outlines.length?house:undefined}>
              {points.length>=3 && house<outlines.length && <polygon points={points.map(p=>`${p.x},${p.y}`).join(' ')} fill={selectedIndices.includes(house)?'#e9d6a9':'#b7d9c5'} fillOpacity=".5" stroke={selectedIndices.includes(house)?'#bc7b2e':'#387459'} strokeWidth={view.w/600} pointerEvents={tool==='select'?'all':'none'}/>}
              {points.map((point,index)=>{
                const next=points[index+1]??(house<outlines.length?points[0]:null);
                if(!next) return null;
                const length=Math.round(distance(point,next));
                const edgeSelected=selected?.house===house && selected.edge===index;
                const vertical=point.x===next.x && point.y!==next.y;
                const rectangle=points.length===4 && points.every((vertex,vertexIndex)=>{const following=points[(vertexIndex+1)%points.length];return vertex.x===following.x || vertex.y===following.y;});
                return <g key={index} data-edit-edge={tool==='select' && house<outlines.length?'true':undefined} onClick={event=>{
                  if(tool!=='select' || house>=outlines.length) return;
                  event.stopPropagation();setSelectedHouse(house);setBoxSelected([]);setSelected({house,edge:index});setLengthDraft(String(length));
                }}>
                  <line x1={point.x} y1={point.y} x2={next.x} y2={next.y} stroke={edgeSelected?'#cf3030':'#386b55'} strokeWidth={view.w/450} strokeLinecap="round" pointerEvents={tool==='select' && house<outlines.length?'stroke':'none'}/>
                  {(!rectangle || index<2) && <text x={(point.x+next.x)/2} y={(point.y+next.y)/2-font*.45} transform={vertical?`rotate(90 ${(point.x+next.x)/2} ${(point.y+next.y)/2})`:undefined} textAnchor="middle" fontSize={font} fill={edgeSelected?'#cf3030':'#24573e'} stroke="#f9fcfa" strokeWidth={font*.25} paintOrder="stroke" pointerEvents={tool==='select' && house<outlines.length?'all':'none'}>{length.toLocaleString('zh-CN')} mm</text>}
                </g>;
              })}
              {tool==='select' && selectedIndices.includes(house) && points.map((point,index)=><circle key={index} data-hand-vertex={house<outlines.length?index:undefined} cx={point.x} cy={point.y} r={view.w/180} fill="#fff5db" stroke="#bc7b2e" strokeWidth={view.w/900} pointerEvents={house<outlines.length?'all':'none'}/>)}
              {house<outlines.length && <text x={Math.min(...points.map(p=>p.x))} y={Math.min(...points.map(p=>p.y))-font} fontSize={font*1.1} fill="#24573e" pointerEvents="none">房屋 {String.fromCharCode(65+house)}</text>}
            </g>)}
            {rectangleAnchor && rectangleEnd && <g pointerEvents="none"><rect x={Math.min(rectangleAnchor.x,rectangleEnd.x)} y={Math.min(rectangleAnchor.y,rectangleEnd.y)} width={Math.abs(rectangleAnchor.x-rectangleEnd.x)} height={Math.abs(rectangleAnchor.y-rectangleEnd.y)} fill="#b7d9c555" stroke="#438d68" strokeWidth={view.w/700} strokeDasharray={`${view.w/250} ${view.w/350}`}/>{(!corner || rectangleField==='height') && <text x={(rectangleAnchor.x+rectangleEnd.x)/2} y={Math.min(rectangleAnchor.y,rectangleEnd.y)-font*.8} textAnchor="middle" fontSize={font} fill="#24573e" stroke="#fff" strokeWidth={font*.25} paintOrder="stroke">{Math.round(Math.abs(rectangleAnchor.x-rectangleEnd.x)).toLocaleString('zh-CN')} mm</text>}{(!corner || rectangleField==='width') && <text x={Math.max(rectangleAnchor.x,rectangleEnd.x)} y={(rectangleAnchor.y+rectangleEnd.y)/2-font*.8} transform={`rotate(90 ${Math.max(rectangleAnchor.x,rectangleEnd.x)} ${(rectangleAnchor.y+rectangleEnd.y)/2})`} textAnchor="middle" fontSize={font} fill="#24573e" stroke="#fff" strokeWidth={font*.25} paintOrder="stroke">{Math.round(Math.abs(rectangleAnchor.y-rectangleEnd.y)).toLocaleString('zh-CN')} mm</text>}</g>}
            {previewLine && <g pointerEvents="none"><line x1={previewLine.start.x} y1={previewLine.start.y} x2={previewLine.end.x} y2={previewLine.end.y} stroke="#438d68" strokeWidth={view.w/550} strokeDasharray={`${view.w/250} ${view.w/350}`}/><text x={(previewLine.start.x+previewLine.end.x)/2} y={(previewLine.start.y+previewLine.end.y)/2-font*.8} transform={previewLine.start.x===previewLine.end.x?`rotate(90 ${(previewLine.start.x+previewLine.end.x)/2} ${(previewLine.start.y+previewLine.end.y)/2})`:undefined} textAnchor="middle" fontSize={font} fill="#24573e" stroke="#fff" strokeWidth={font*.25} paintOrder="stroke">{Math.round(distance(previewLine.start,previewLine.end)).toLocaleString('zh-CN')} mm</text></g>}
            {gaps.map(gap=><g key={gap.direction} pointerEvents="none"><line x1={gap.from.x} y1={gap.from.y} x2={gap.to.x} y2={gap.to.y} stroke="#65716d" strokeWidth={view.w/700} strokeDasharray={`${view.w/300} ${view.w/400}`}/><text x={(gap.from.x+gap.to.x)/2} y={(gap.from.y+gap.to.y)/2-font*.8} transform={gap.direction==='north'||gap.direction==='south'?`rotate(90 ${(gap.from.x+gap.to.x)/2} ${(gap.from.y+gap.to.y)/2})`:undefined} textAnchor="middle" fontSize={font} fill="#49534e" stroke="#fff" strokeWidth={font*.25} paintOrder="stroke">{Math.round(gap.distance).toLocaleString('zh-CN')} mm</text></g>)}
            {selectionBox && <rect pointerEvents="none" x={Math.min(selectionBox.from.x,selectionBox.to.x)} y={Math.min(selectionBox.from.y,selectionBox.to.y)} width={Math.abs(selectionBox.to.x-selectionBox.from.x)} height={Math.abs(selectionBox.to.y-selectionBox.from.y)} fill="#5484b822" stroke="#547da8" strokeWidth={view.w/700} strokeDasharray={`${view.w/300} ${view.w/400}`}/>}
          </svg>
          <div ref={snapMarker} className="hand-snap-marker" aria-hidden="true"/>
          {tool==='rectangle' && corner && rectangleEnd && <div className={`hand-dimension-entry hand-draw-entry${rectangleField==='height'?' is-vertical':''}`} style={overlayAt(offsetFromLine(rectangleField==='width'?{x:(corner.x+rectangleEnd.x)/2,y:Math.max(corner.y,rectangleEnd.y)}:{x:Math.max(corner.x,rectangleEnd.x),y:(corner.y+rectangleEnd.y)/2},rectangleField==='height'))} onPointerDown={event=>event.stopPropagation()}>{rectangleField==='width'?<input ref={widthInput} aria-label="矩形宽度，毫米" type="number" min="400" max="100000" step="1" placeholder={String(Math.round(Math.abs(hover!.x-corner.x)))} value={drawWidth} onChange={event=>setDrawWidth(event.target.value)} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();commitRectangle();}}}/>:<input ref={heightInput} aria-label="矩形高度，毫米" type="number" min="400" max="100000" step="1" placeholder={String(Math.round(Math.abs(hover!.y-corner.y)))} value={drawHeight} onChange={event=>setDrawHeight(event.target.value)} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();commitRectangle();}}}/>}</div>}
          {tool==='polyline' && previewLine && <div className={`hand-dimension-entry hand-draw-entry${previewLine.start.x===previewLine.end.x && previewLine.start.y!==previewLine.end.y?' is-vertical':''}`} style={overlayAt(offsetFromLine({x:(previewLine.start.x+previewLine.end.x)/2,y:(previewLine.start.y+previewLine.end.y)/2},previewLine.start.x===previewLine.end.x))} onPointerDown={event=>event.stopPropagation()}><input ref={lineInput} aria-label="当前线段长度，毫米" type="number" min="1" max="100000" step="1" placeholder={String(Math.round(distance(previewLine.start,previewLine.end)))} value={drawLength} onChange={event=>setDrawLength(event.target.value)} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();commitSegment();}}}/></div>}
          {selectedEdge?.start && selectedEdge.end && <div className={`hand-dimension-entry hand-edge-entry${selectedEdge.start.x===selectedEdge.end.x && selectedEdge.start.y!==selectedEdge.end.y?' is-vertical':''}`} style={overlayAt({x:(selectedEdge.start.x+selectedEdge.end.x)/2,y:(selectedEdge.start.y+selectedEdge.end.y)/2})} onPointerDown={event=>event.stopPropagation()}><input ref={edgeInput} aria-label="选中线段长度，毫米" type="number" min="1" max="100000" step="1" value={lengthDraft} onChange={event=>setLengthDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();editLength();}}}/>{diagonal && <div className="hand-edge-actions"><button onClick={()=>straighten('y')}>改水平</button><button onClick={()=>straighten('x')}>改垂直</button></div>}</div>}
          <div className="hand-zoom"><button aria-label="放大画布" onClick={()=>zoom(.8)}>＋</button><button aria-label="缩小画布" onClick={()=>zoom(1.25)}>－</button><button onClick={reset}>复位</button></div>
        </div>
        <footer><div className="dimension-footer-info" role="status">{importError || message || '绘制轮廓后，可将全部房屋替换到当前场景。'}</div><div className="dimension-footer-actions"><button onClick={close}>取消</button><button className="dimension-design" disabled={!outlines.length || !!active.length || !!corner || !!importError} onClick={importHouses}>按手绘图纸设计</button></div></footer>
      </section>
      {confirmImport && <div className="hand-confirm-overlay" onPointerDown={event=>event.stopPropagation()}><section ref={confirmDialog} tabIndex={-1} className="hand-confirm" role="alertdialog" aria-modal="true" aria-labelledby="hand-confirm-title" aria-describedby="hand-confirm-description"><h3 id="hand-confirm-title">替换当前场景？</h3><p id="hand-confirm-description">将以这 {outlines.length} 栋手绘房屋新建方案并自动排布组件。当前场景中未保存的修改将丢失，已保存的方案不受影响。</p><div><button onClick={()=>setConfirmImport(false)}>返回图纸</button><button className="hand-confirm-apply" onClick={confirmDesign}>确认替换</button></div></section></div>}
      {confirmDelete && <div className="hand-confirm-overlay" onPointerDown={event=>event.stopPropagation()}><section ref={confirmDialog} tabIndex={-1} className="hand-confirm" role="alertdialog" aria-modal="true" aria-labelledby="hand-delete-title" aria-describedby="hand-delete-description"><h3 id="hand-delete-title">删除选中的房屋？</h3><p id="hand-delete-description">将从草图中删除选中的 {confirmDelete.length} 栋房屋。</p><div><button onClick={()=>setConfirmDelete(null)}>取消删除</button><button className="hand-confirm-apply" onClick={deleteSelectedHouse}>确认删除</button></div></section></div>}
    </div>,document.body)}
  </>;
}
