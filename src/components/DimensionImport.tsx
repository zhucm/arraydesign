import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { drawingCoordinates, type DimensionDrawing } from '../domain/dimensionDrawing';
import { imageFromTransfer, recognizeDimensionImage } from '../domain/dimensionRecognition';
import { roofFromDrawing } from '../domain/roof';
import type { PositionedDrawing } from '../domain/site';
import type { SketchUnit } from '../domain/sketchImage';
import { dimensionDescription, dimensionTextLocation, reshapeSketch, sketchPlacements, type SketchRecognition, type SketchShape } from '../domain/sketch';

const shapeOptions=[['rectangle','矩形'],['nw','L形 · 西北缺口'],['ne','L形 · 东北缺口'],['sw','L形 · 西南缺口'],['se','L形 · 东南缺口']] as const;

function DimensionPreview({ drawing, svgRef }: { drawing: DimensionDrawing; svgRef: React.RefObject<SVGSVGElement | null> }) {
  const coordinates=drawingCoordinates(drawing);
  const xs=coordinates.complete ? coordinates.x as number[] : drawing.xLevels.map(value => value-drawing.xLevels[0]);
  const ys=coordinates.complete ? coordinates.y as number[] : drawing.yLevels.map(value => value-drawing.yLevels[0]);
  const width=xs.at(-1)!,height=ys.at(-1)!;
  const scale=Math.min(610/width,450/height);
  const left=140+(610-width*scale)/2,top=110+(450-height*scale)/2;
  const point=(x:number,y:number) => `${left+xs[drawing.xLevels.indexOf(x)]*scale},${top+ys[drawing.yLevels.indexOf(y)]*scale}`;
  const lanes=new Map<string,{from:number;to:number}[][]>();
  return <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 700" role="img" aria-label="识别生成的屋面尺寸图" fontFamily="Segoe UI, Microsoft YaHei, sans-serif">
    <rect width="900" height="700" fill="#fff" />
    <text x="28" y="35" fontSize="16" fill="#7f8f97">单位：mm</text>
    <g stroke="#718b7e" fill="none"><path d="M835 85V42m-6 9 6-9 6 9M813 66h44" /></g><text x="835" y="28" textAnchor="middle" fontSize="16" fill="#536d60">北 N</text>
    <polygon points={drawing.points.map(p=>point(p.x,p.y)).join(' ')} fill="#edf3f0" stroke="#405e50" strokeWidth="2" />
    {drawing.dimensions.map((dimension,index) => {
      const laneKey=dimension.axis+dimension.side;
      const occupied=lanes.get(laneKey) ?? [];
      let lane=occupied.findIndex(segments=>segments.every(segment=>dimension.to<=segment.from || dimension.from>=segment.to));
      if (lane<0) {lane=occupied.length;occupied.push([]);}
      occupied[lane].push(dimension);lanes.set(laneKey,occupied);
      const horizontal=dimension.axis==='x';
      const start=(horizontal ? xs : ys)[dimension.from]*scale;
      const end=(horizontal ? xs : ys)[dimension.to]*scale;
      const across=horizontal ? (dimension.side==='start' ? top-28-lane*34 : top+height*scale+28+lane*34) : (dimension.side==='start' ? left-32-lane*34 : left+width*scale+32+lane*34);
      const x1=horizontal ? left+start : across,y1=horizontal ? across : top+start;
      const x2=horizontal ? left+end : across,y2=horizontal ? across : top+end;
      const text=dimension.value===null ? '待补充' : Math.round(dimension.value).toLocaleString('zh-CN');
      const color=dimension.value===null ? '#c27b34' : '#467e67';
      return <g key={dimension.id} stroke={color} strokeWidth="1" fill="none">
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        <path d={horizontal ? `M${x1} ${y1-5}v10 M${x2} ${y2-5}v10` : `M${x1-5} ${y1}h10 M${x2-5} ${y2}h10`} />
        <text x={(x1+x2)/2+(horizontal ? 0 : -9)} y={(y1+y2)/2+(horizontal ? -9 : 0)} transform={horizontal ? undefined : `rotate(-90 ${x1-9} ${(y1+y2)/2})`} textAnchor="middle" fill={color} stroke="none" fontSize="16">D{index+1} · {text}</text>
      </g>;
    })}
    <text x="450" y="657" textAnchor="middle" fontSize="16" fill="#718178">上北下南 · 左西右东</text>
  </svg>;
}

export function DimensionImport({ onError,sceneRef,onDesign }: { onError: (message:string)=>void; sceneRef: React.RefObject<HTMLElement|null>; onDesign: (drawings:PositionedDrawing[])=>boolean }) {
  const [open,setOpen]=useState(false);
  const [unit,setUnit]=useState<SketchUnit>('m');
  const [source,setSource]=useState<string|null>(null);
  const [imageOpen,setImageOpen]=useState(false);
  const [imageZoom,setImageZoom]=useState(1);
  const [imagePan,setImagePan]=useState({x:0,y:0});
  const [name,setName]=useState('');
  const [drawing,setDrawing]=useState<DimensionDrawing|null>(null);
  const [recognition,setRecognition]=useState<SketchRecognition|null>(null);
  const [regions,setRegions]=useState<SketchRecognition[]>([]);
  const [regionIndex,setRegionIndex]=useState(0);
  const [placements,setPlacements]=useState<{x:number|null;y:number|null}[]>([]);
  const [placementDrafts,setPlacementDrafts]=useState<Record<string,string>>({});
  const [shape,setShape]=useState<SketchShape|null>(null);
  const [shapeEditing,setShapeEditing]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState('');
  const [progressPercent,setProgressPercent]=useState<number|null>(null);
  const [dragging,setDragging]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const dialog=useRef<HTMLElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const imageCloseButton=useRef<HTMLButtonElement>(null);
  const imageDialog=useRef<HTMLDivElement>(null);
  const imageViewport=useRef<HTMLDivElement>(null);
  const imageDrag=useRef<{x:number;y:number;panX:number;panY:number}|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const preview=useRef<SVGSVGElement>(null);
  const request=useRef<AbortController|null>(null);
  const lastFile=useRef<File|null>(null);
  const regionEdits=useRef(new Map<number,{drawing:DimensionDrawing;shape:SketchShape|null;drafts:Record<string,string>;confirmed:boolean}>());
  const error=useRef(onError);
  const sceneArmed=useRef(false);
  error.current=onError;
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>()=>{if(source) URL.revokeObjectURL(source);},[source]);
  const load=useCallback(async (file:File,sourceUnit:SketchUnit=unit) => {
    lastFile.current=file;
    setShapeEditing(false);
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setProgressPercent(null);setDrawing(null);setRecognition(null);setRegions([]);setRegionIndex(0);regionEdits.current.clear();setShape(null);setConfirmed(false);setDrafts({});setName(file.name || '剪贴板图片');
    setSource(URL.createObjectURL(file));
    try {
      const result=await recognizeDimensionImage(file,(message,percent)=>{if(controller.signal.aborted) return;setProgress(message);setProgressPercent(percent??null);},controller.signal,sourceUnit);
      if (controller.signal.aborted) return;
      setRegions(result.regions??[result]);setDrawing(result.drawing);setRecognition(result);setShape(result.shape);setConfirmed(false);
      setPlacements(sketchPlacements(result));
      setPlacementDrafts({});
      setDrafts(Object.fromEntries(result.drawing.dimensions.map(dimension=>[dimension.id,dimension.value===null?'':String(dimension.value)])));
    } catch (failure) {
      if (!controller.signal.aborted) error.current(failure instanceof Error ? failure.message : '图片识别失败，请使用清晰的尺寸图重试。');
    } finally {if(request.current===controller) setBusy(false);}
  },[unit]);
  const close=useCallback(()=>{
    request.current?.abort();setBusy(false);setImageOpen(false);setOpen(false);trigger.current?.focus();
  },[]);
  const closeImage=()=>{setImageOpen(false);dialog.current?.focus({preventScroll:true});};
  const openImage=()=>{setImageZoom(1);setImagePan({x:0,y:0});setImageOpen(true);};
  const drop=useCallback(async (transfer:DataTransfer)=>{
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    setOpen(true);setBusy(true);setDrawing(null);setRecognition(null);setRegions([]);setRegionIndex(0);regionEdits.current.clear();setShape(null);setConfirmed(false);setDrafts({});setSource(null);setName('');setProgress('读取拖入的图片…');
    try {
      const file=await imageFromTransfer(transfer,controller.signal);
      if(!controller.signal.aborted) await load(file);
    } catch(failure) {if(!controller.signal.aborted) error.current(failure instanceof Error?failure.message:'无法读取拖入的图片。');}
    finally {if(request.current===controller) setBusy(false);}
  },[load]);
  useEffect(()=>{
    const inScene=(target:EventTarget|null)=>target instanceof Element && !!target.closest('.scene-canvas,.empty-scene') && !!sceneRef.current?.contains(target);
    const pointer=(event:PointerEvent)=>{
      sceneArmed.current=inScene(event.target);
      if(sceneArmed.current) {
        const canvas=(event.target as Element).closest<HTMLElement>('.scene-canvas,.empty-scene')!;
        canvas.tabIndex=-1;canvas.focus({preventScroll:true});
      }
    };
    const paste=(event:ClipboardEvent)=>{
      if(!open && (!sceneArmed.current || document.activeElement?.closest('input,textarea,[contenteditable="true"]'))) return;
      const file=[...(event.clipboardData?.items ?? [])].find(item=>item.type.startsWith('image/'))?.getAsFile();
      if(file) {event.preventDefault();setOpen(true);void load(file);}
    };
    const dragover=(event:DragEvent)=>{
      if(!inScene(event.target) || !event.dataTransfer) return;
      if(![...event.dataTransfer.types].some(type=>['Files','text/uri-list','text/html'].includes(type))) return;
      event.preventDefault();event.dataTransfer.dropEffect='copy';
    };
    const dropped=(event:DragEvent)=>{if(inScene(event.target) && event.dataTransfer) {event.preventDefault();void drop(event.dataTransfer);}};
    document.addEventListener('pointerdown',pointer,true);document.addEventListener('paste',paste);document.addEventListener('dragover',dragover);document.addEventListener('drop',dropped);
    return ()=>{document.removeEventListener('pointerdown',pointer,true);document.removeEventListener('paste',paste);document.removeEventListener('dragover',dragover);document.removeEventListener('drop',dropped);};
  },[open,load,drop,sceneRef]);
  useEffect(()=>{
    if(!open) return;
    dialog.current?.focus({preventScroll:true});
    const keydown=(event:KeyboardEvent)=>{
      if(imageOpen) {
        if(event.key==='Escape') {event.preventDefault();event.stopPropagation();setImageOpen(false);dialog.current?.focus({preventScroll:true});}
        if(event.key==='Tab') {
          const buttons=[...imageDialog.current!.querySelectorAll<HTMLButtonElement>('button')];
          const first=buttons[0],last=buttons.at(-1);
          if(event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
          else if(!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
        }
        return;
      }
      if(event.key==='Escape') {event.preventDefault();event.stopPropagation();close();}
      if(event.key==='Tab') {
        const elements=[...dialog.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([hidden]):not(:disabled),select:not(:disabled),a[href]')];
        const first=elements[0],last=elements.at(-1);
        if(event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
        else if(!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',keydown,true);
    return ()=>{document.removeEventListener('keydown',keydown,true);};
  },[open,load,close,imageOpen]);
  useEffect(()=>{if(imageOpen) imageCloseButton.current?.focus();},[imageOpen]);
  useEffect(()=>{
    if(!imageOpen || !imageViewport.current) return;
    const viewport=imageViewport.current;
    const wheel=(event:WheelEvent)=>{
      event.preventDefault();
      setImageZoom(value=>Math.max(.5,Math.min(5,Number((value*(event.deltaY<0?1.15:1/1.15)).toFixed(2)))));
    };
    viewport.addEventListener('wheel',wheel,{passive:false});
    return ()=>viewport.removeEventListener('wheel',wheel);
  },[imageOpen]);
  async function clipboard() {
    try {
      if(!navigator.clipboard?.read) throw new Error('当前浏览器不支持读取图片，请粘贴或上传图片。');
      const items=await navigator.clipboard.read();
      for(const item of items) {
        const type=item.types.find(value=>['image/png','image/jpeg','image/webp'].includes(value));
        if(type) {await load(new File([await item.getType(type)],'clipboard.png',{type}));return;}
      }
      throw new Error('剪贴板中没有图片，请先复制图片。');
    } catch(failure) {error.current(failure instanceof DOMException && failure.name==='NotAllowedError' ? '剪贴板读取未获授权，请使用粘贴或上传图片。' : failure instanceof Error ? failure.message : '无法读取剪贴板图片。');}
  }
  function commit(id:string) {
    const draft=drafts[id]?.trim() ?? '';
    const number=Number(draft);
    const value=draft!=='' && Number.isFinite(number) && number>0 && number<=1000000 ? Math.round(number) : null;
    setDrafts(previous=>({...previous,[id]:value===null?'':String(value)}));
    if(drawing?.dimensions.find(dimension=>dimension.id===id)?.value===value) return;
    setConfirmed(false);
    setDrawing(previous=>previous ? {...previous,dimensions:previous.dimensions.map(dimension=>dimension.id===id ? {...dimension,value,confidence:undefined} : dimension)} : null);
  }
  function chooseShape(next:SketchShape) {
    setShapeEditing(false);
    if(!drawing || next===shape) return;
    const result=reshapeSketch(drawing,next,recognition?.texts??[],recognition?.width??1,recognition?.height??1);
    setDrawing(result);setShape(next);setConfirmed(false);
    setDrafts(Object.fromEntries(result.dimensions.map(dimension=>[dimension.id,dimension.value===null?'':String(dimension.value)])));
  }
  function chooseRegion(index:number) {
    if(index===regionIndex || !drawing) return;
    regionEdits.current.set(regionIndex,{drawing,shape,drafts,confirmed});
    const result=regions[index],saved=regionEdits.current.get(index);
    setShapeEditing(false);
    setRegionIndex(index);setRecognition(result);setDrawing(saved?.drawing??result.drawing);setShape(saved?saved.shape:result.shape);setConfirmed(saved?.confirmed??false);
    setDrafts(saved?.drafts??Object.fromEntries(result.drawing.dimensions.map(dimension=>[dimension.id,dimension.value===null?'':String(dimension.value)])));
  }
  function assignNumber(id:string,index:string) {
    const text=recognition?.texts[Number(index)];
    if(!text) return;
    setDrafts(previous=>({...previous,[id]:String(text.value)}));setConfirmed(false);
    setDrawing(previous=>previous?{...previous,dimensions:previous.dimensions.map(dimension=>dimension.id===id?{...dimension,value:text.value,confidence:text.confidence}:dimension)}:null);
  }
  function commitPlacement(axis:'x'|'y') {
    const key=`${regionIndex}-${axis}`,draft=placementDrafts[key]?.trim();
    if(draft===undefined) return;
    const numeric=Number(draft),value=draft!=='' && Number.isFinite(numeric) && Math.abs(numeric)<=1000000?Math.round(numeric):null;
    if(placements[regionIndex]?.[axis]===value) return;
    setPlacements(previous=>previous.map((placement,index)=>index===regionIndex?{...placement,[axis]:value}:placement));setConfirmed(false);
    setPlacementDrafts(previous=>({...previous,[key]:value===null?'':String(value)}));
  }
  function download() {
    if(!preview.current) return;
    const clone=preview.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('width','900');clone.setAttribute('height','700');
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=(name.replace(/\.[^.]+$/,'') || 'roof')+(regions.length>1?`-房屋${regionIndex+1}`:'')+'-尺寸图.svg';link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const coordinates=drawing ? drawingCoordinates(drawing) : null;
  const ready=!!coordinates?.complete && !!shape && confirmed;
  const entries=regions.map((region,index)=>index===regionIndex && drawing?{drawing,shape,confirmed}:regionEdits.current.get(index)??{drawing:region.drawing,shape:region.shape,confirmed:false});
  const rectangles=entries.filter(entry=>entry.shape==='rectangle').length,lShapes=entries.filter(entry=>entry.shape && entry.shape!=='rectangle').length;
  const shapeSummary=[rectangles?`矩形 ${rectangles} 栋`:'',lShapes?`L 形 ${lShapes} 栋`:'',entries.length-rectangles-lShapes?`形状待核对 ${entries.length-rectangles-lShapes} 栋`:''].filter(Boolean).join('，');
  const pending=entries.filter((entry,index)=>{
    if(!entry.confirmed || !entry.shape || placements[index]?.x==null || placements[index]?.y==null) return true;
    try {roofFromDrawing(entry.drawing);return false;} catch {return true;}
  }).length;
  const designReady=entries.length>0 && pending===0;
  let designError='';
  if(drawing && coordinates?.complete) {try {roofFromDrawing(drawing);} catch(failure) {designError=(failure as Error).message;}}
  return <>
    <button ref={trigger} type="button" className="text-button dimension-import-trigger" onClick={()=>setOpen(true)}>识别尺寸图</button>
    {open && createPortal(<div className="dimension-overlay" onPointerDown={event=>{if(event.target===event.currentTarget) close();}}>
      <section ref={dialog} className="dimension-dialog" role="dialog" aria-modal="true" aria-labelledby="dimension-import-title" tabIndex={-1}>
        <header><div><h2 id="dimension-import-title">识别尺寸图</h2><p>原图单位：{unit==='m'?'米':'毫米'} · 上北下南 · 计算及尺寸图统一为 mm</p></div><button ref={closeButton} className="dimension-close" aria-label="关闭尺寸图识别" onClick={close}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg></button></header>
        <div className="dimension-scroll">
        <div className="dimension-actions"><div className="dimension-actions-main"><button onClick={()=>fileInput.current?.click()}>上传图片</button><button onClick={()=>void clipboard()}>读取剪贴板</button><span>也可在窗口中粘贴图片</span></div><label className="dimension-unit">原图尺寸单位<select aria-label="草图尺寸单位" value={unit} disabled={busy} onChange={event=>{const next=event.target.value as SketchUnit;setUnit(next);if(lastFile.current) void load(lastFile.current,next);}}><option value="m">米（m）</option><option value="mm">毫米（mm）</option></select><span>切换单位会重新识别原图</span></label></div>
        <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="上传尺寸图片" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file) void load(file);}} />
        {!!regions.length && <div className="sketch-review sketch-regions"><strong>识别结果：{regions.length} 栋房屋 · {shapeSummary}</strong>{regions.length>1 && <div className="sketch-shapes" role="group" aria-label="选择独立房屋">{regions.map((region,index)=>{
          const size=drawingCoordinates(regionIndex===index && drawing?drawing:regionEdits.current.get(index)?.drawing??region.drawing);
          const bounds=region.bounds,location=bounds?dimensionTextLocation({axis:'x',x:(bounds.left+bounds.right)/2,y:(bounds.top+bounds.bottom)/2,value:0,confidence:100},region.width,region.height):'';
          const label=shapeOptions.find(([value])=>value===entries[index]?.shape)?.[1]??'形状待核对';
          return <button key={index} type="button" aria-pressed={regionIndex===index} onClick={()=>chooseRegion(index)}>房屋 {String.fromCharCode(65+index)} · {label}{location?` · ${location}`:''}{size.complete?` · ${size.x.at(-1)} × ${size.y.at(-1)} mm`:' · 尺寸待补充'}{entries[index]?.confirmed?' · 已核对':''}</button>;
        })}</div>}<p>{regions.length>1?'逐栋核对尺寸和位置；“按此尺寸设计”将全部房屋加入同一个方案。':'请对照原图核对形状和尺寸。'}</p></div>}
        <div className="dimension-content">
          <div className={`dimension-source${dragging?' is-dragging':''}`} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);void drop(event.dataTransfer);}}>
            {source ? <><button type="button" className="dimension-image-trigger" aria-label="放大查看原图" onClick={openImage}><img src={source} alt="待识别的原始尺寸图" /></button><span>{name}</span></> : <p>将尺寸图片拖到这里<br /><small>支持 PNG、JPG、WebP，最大 20 MB</small></p>}
          </div>
          <div className="dimension-result">{drawing && shape ? <DimensionPreview drawing={drawing} svgRef={preview} /> : <p>{busy?'正在生成尺寸图…':drawing?'尚未确定屋面形状，请对照原图在下方选择。':'识别后在此生成尺寸图'}</p>}</div>
          {busy && <div className="dimension-progress" role="status"><div><span>{progress}</span><progress max="100" value={progressPercent??undefined} aria-label="识别模型下载进度"/>{progressPercent!==null && <span>{progressPercent}%</span>}</div></div>}
        </div>
        {drawing && <>
          <div className="sketch-review"><div className="sketch-result-heading"><strong>当前查看：房屋 {String.fromCharCode(65+regionIndex)} · {shapeOptions.find(([value])=>value===shape)?.[1]??'形状待核对'}</strong>{shape && <button type="button" className="text-button" aria-expanded={shapeEditing} aria-controls="sketch-shape-options" onClick={()=>setShapeEditing(previous=>!previous)}>{shapeEditing?'收起手动修正':'手动修正形状'}</button>}</div>{(shapeEditing || !shape) && <div id="sketch-shape-options" className="sketch-shape-correction"><p>{shape?'以下为手动修正选项，仅修改当前房屋。':'尚未确定形状，请对照原图手动选择。'}</p><div className="sketch-shapes" role="group" aria-label="草图形状与缺口方向">{shapeOptions.map(([value,label])=><button key={value} type="button" aria-pressed={shape===value} onClick={()=>chooseShape(value)}>{label}</button>)}</div></div>}<p>下方为当前房屋的尺寸，请对照原图核对或补充。</p></div>
          <div className="dimension-values">{drawing.dimensions.map((dimension,index)=><div key={dimension.id} className="dimension-field"><label htmlFor={`drawing-${dimension.id}`}><span>D{index+1} {dimensionDescription(drawing,dimension)}{dimension.confidence!==undefined && dimension.confidence<70 && <small>请核对</small>}</span></label><div className="dimension-number"><input id={`drawing-${dimension.id}`} aria-label={`D${index+1}尺寸`} type="number" min="1" max="1000000" step="1" placeholder="待补充" value={drafts[dimension.id] ?? ''} onChange={event=>setDrafts(previous=>({...previous,[dimension.id]:event.target.value}))} onBlur={()=>commit(dimension.id)} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();commit(dimension.id);}}}/><span>mm</span></div>{!!recognition?.texts.length && <select aria-label={`D${index+1}对应的识别数字`} value="" onChange={event=>assignNumber(dimension.id,event.target.value)}><option value="" disabled>选择识别数字</option>{recognition.texts.map((text,numberIndex)=><option key={numberIndex} value={numberIndex}>{text.value} · {dimensionTextLocation(text,recognition.width,recognition.height)}{text.confidence<70?' · 待核对':''}</option>)}</select>}</div>)}</div>
          {regions.length>1 && <div className="sketch-placement"><p>以房屋 A 西北角为原点，向东、向南为正。未标注的真实位置请补充，不按图片比例估算。</p><div className="dimension-values">{(['x','y'] as const).map(axis=>{const key=`${regionIndex}-${axis}`;return <div className="dimension-field" key={axis}><label htmlFor={`placement-${axis}`}><span>{axis==='x'?'西侧位置':'北侧位置'}（相对房屋 A）</span></label><div className="dimension-number"><input id={`placement-${axis}`} aria-label={axis==='x'?'草图房屋西侧位置':'草图房屋北侧位置'} type="number" min="-1000000" max="1000000" step="1" placeholder="待补充" value={placementDrafts[key]??(placements[regionIndex]?.[axis]==null?'':String(placements[regionIndex][axis]))} onChange={event=>setPlacementDrafts(previous=>({...previous,[key]:event.target.value}))} onBlur={()=>commitPlacement(axis)} onKeyDown={event=>{if(event.key==='Enter') {event.preventDefault();commitPlacement(axis);}}}/><span>mm</span></div></div>;})}</div></div>}
        </>}
        </div>
        <footer><div className="dimension-footer-info">{coordinates?.complete ? <span>总尺寸 {coordinates.x.at(-1)!.toLocaleString('zh-CN')} × {coordinates.y.at(-1)!.toLocaleString('zh-CN')} mm</span> : coordinates?.errors.map(message=><span className="dimension-missing" key={message}>{message}</span>)}{drawing && !confirmed && <span className="dimension-missing">核对后勾选确认，再下载或新建设计。</span>}{regions.length>1 && pending>0 && <span className="dimension-missing">还有 {pending} 栋房屋待核对或补充位置。</span>}{designError && <span className="dimension-missing">{designError}</span>}</div><div className="dimension-footer-controls">{drawing && <label className="sketch-confirm"><input type="checkbox" aria-label="已核对形状和尺寸" checked={confirmed} disabled={!shape || !coordinates?.complete || regions.length>1 && (placements[regionIndex]?.x==null || placements[regionIndex]?.y==null)} onChange={event=>setConfirmed(event.target.checked)}/>{regions.length>1?'已核对当前房屋的形状、尺寸和位置':'已对照原图核对形状、方向和尺寸'}</label>}<div className="dimension-footer-actions"><button disabled={!ready || busy} onClick={download}>下载 SVG</button><button className="dimension-design" disabled={!designReady || busy || !!designError} onClick={()=>{if(onDesign(entries.map((entry,index)=>({drawing:entry.drawing,x:placements[index].x!,y:placements[index].y!})))) close();}}>按此尺寸设计</button></div></div></footer>
      </section>
      {imageOpen && source && <div className="dimension-image-overlay" onPointerDown={event=>{if(event.target===event.currentTarget) closeImage();}}><div ref={imageDialog} className="dimension-image-view" role="dialog" aria-modal="true" aria-label="查看原始尺寸图">
        <button ref={imageCloseButton} type="button" className="dimension-image-close" aria-label="关闭原图大图" onClick={closeImage}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg></button>
        <div ref={imageViewport} className="dimension-image-viewport" onPointerDown={event=>{if(event.button!==0) return;event.currentTarget.setPointerCapture(event.pointerId);imageDrag.current={x:event.clientX,y:event.clientY,panX:imagePan.x,panY:imagePan.y};}} onPointerMove={event=>{if(!imageDrag.current) return;setImagePan({x:imageDrag.current.panX+event.clientX-imageDrag.current.x,y:imageDrag.current.panY+event.clientY-imageDrag.current.y});}} onPointerUp={()=>{imageDrag.current=null;}} onPointerCancel={()=>{imageDrag.current=null;}}><img src={source} alt="原始尺寸图大图" draggable={false} style={{transform:`translate(${imagePan.x}px,${imagePan.y}px) scale(${imageZoom})`}} /></div>
        <div className="dimension-image-controls"><button type="button" aria-label="缩小原图" disabled={imageZoom<=.5} onClick={()=>setImageZoom(value=>Math.max(.5,Number((value/1.25).toFixed(2))))}>−</button><span>{Math.round(imageZoom*100)}%</span><button type="button" aria-label="放大原图" disabled={imageZoom>=5} onClick={()=>setImageZoom(value=>Math.min(5,Number((value*1.25).toFixed(2))))}>+</button><button type="button" onClick={()=>{setImageZoom(1);setImagePan({x:0,y:0});}}>复位</button></div>
      </div></div>}
    </div>,document.body)}
  </>;
}
