import { GAP, mm, SLOPE, type ModuleSpec } from '../domain/modules';
import { type Layout, type Settings } from '../domain/layout';
import { orientationControls } from '../domain/orientation';
import { HouseDrawing } from './HouseDrawing';
import { houseExtent, type EvaluatedHouse } from '../domain/site';
import { useCallback, useEffect, useRef, useState } from 'react';

interface Props {
  layout: Layout; settings: Settings; spec: ModuleSpec; angle: number;
  hidden: Set<string>; onToggle: (id: string) => void; valid: boolean;
  onRidgeChange: (northRows: number) => void;
  houses?:EvaluatedHouse[];
  activeHouseId?:string;
  onSelectHouse?:(id:string)=>void;
  onToggleHouse?:(id:string,slot:string)=>void;
  onRidgeHouse?:(id:string,rows:number)=>void;
}

export function Scene({ layout, settings, spec, angle, hidden, onToggle, onRidgeChange, valid,houses,activeHouseId,onSelectHouse,onToggleHouse,onRidgeHouse }: Props) {
  const drawing = useRef<SVGSVGElement>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width:800px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width:800px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [legendVisible, setLegendVisible] = useState(true);
  const [viewportRatio,setViewportRatio]=useState(1);
  useEffect(()=>{
    const element=drawing.current;
    if(!element) return;
    const observer=new ResizeObserver(entries=>{const {width,height}=entries[0].contentRect;if(width>0 && height>0) setViewportRatio(width/height);});
    observer.observe(element);return ()=>observer.disconnect();
  },[]);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const changeZoom = useCallback((factor: number) => setZoom(value => Math.max(0.6, Math.min(3, Number((value * factor).toFixed(2))))), []);
  useEffect(() => {
    const element = drawing.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      changeZoom(event.deltaY < 0 ? 1.1 : 1/1.1);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [changeZoom]);
  const { arrayWidth, arrayHeight, arrayOffsetX, arrayOffsetY, panelHeight } = layout;
  const { firstSlope, secondSlope, slopeDirection } = orientationControls(angle);
  const a = Math.abs(angle * Math.PI / 180);
  const c = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const extentX = Math.max(arrayWidth + 2 * Math.abs(arrayOffsetX), settings.length * 1000);
  const extentY = Math.max(arrayHeight + 2 * Math.abs(arrayOffsetY), settings.width * 1000);
  const scale = Math.min((930 - 210 * c - 170 * sin) / (extentX * c + extentY * sin), (610 - 210 * sin - 170 * c) / (extentX * sin + extentY * c));
  const s = Math.max(0.0001, scale);
  const aw = arrayWidth * s;
  const ah = arrayHeight * s;
  const rw = settings.length * 1000 * s;
  const rh = settings.width * 1000 * s;
  const arrayLeft = arrayOffsetX * s - aw / 2;
  const arrayRight = arrayOffsetX * s + aw / 2;
  const arrayTop = arrayOffsetY * s - ah / 2;
  const arrayBottom = arrayOffsetY * s + ah / 2;
  const minX = Math.min(arrayLeft, -rw / 2);
  const maxX = Math.max(arrayRight, rw / 2);
  const minY = Math.min(arrayTop, -rh / 2);
  const maxY = Math.max(arrayBottom, rh / 2);
  const rotation = angle * Math.PI / 180;
  const annotationBottom = Math.max(...[minX-150, maxX+110].flatMap(x =>
    [minY-90, maxY+60].map(y => x*Math.sin(rotation) + y*Math.cos(rotation))));
  const diagramCenterY = Math.min(468, 720-annotationBottom);
  const horizontalExtent = Math.max(...[minX-150, maxX+110].flatMap(x =>
    [minY-90, maxY+60].map(y => Math.abs(530 + x*Math.cos(rotation) - y*Math.sin(rotation) - 550))));
  const visible=houses?.filter(item=>item.layout)??[];
  const extents=visible.map(item=>houseExtent(item.house,item.layout));
  const siteBounds={left:Math.min(...extents.map(item=>item.left)),right:Math.max(...extents.map(item=>item.right)),top:Math.min(...extents.map(item=>item.top)),bottom:Math.max(...extents.map(item=>item.bottom))};
  const siteScale=extents.length?Math.min(720/Math.max(1,siteBounds.right-siteBounds.left),460/Math.max(1,siteBounds.bottom-siteBounds.top)):s;
  const siteX=(siteBounds.left+siteBounds.right)/2,siteY=(siteBounds.top+siteBounds.bottom)/2;
  const siteViewWidth=Math.max((siteBounds.right-siteBounds.left)*siteScale+360,760*viewportRatio);
  const viewWidth=(visible.length && mobile?siteViewWidth:mobile?Math.max(760,horizontalExtent*2+40):1100)/zoom;
  const viewHeight=(visible.length && mobile?siteViewWidth/viewportRatio:820)/zoom;
  const legendScale = 86 / spec.height;
  const sideX = 128;
  const sideY = 88;
  const sideEndX = sideX + panelHeight * legendScale;
  const sideEndY = sideY - spec.height * Math.sin(SLOPE * Math.PI / 180) * legendScale;
  function legendFigure(x: number, height: number, title: string, sourceHeight: number) {
    const width = spec.width * legendScale;
    const y = 110 - height;
    return <g data-legend-figure={title}>
      <rect x={x} y={y} width={width} height={height} fill="#3b4656" fillOpacity="1" stroke="#718293" strokeWidth="1.5" />
      <line x1={x+1} y1={y+height/2} x2={x+width-1} y2={y+height/2} stroke="#d8e0e6" strokeOpacity="0.45" />
      <path d={`M ${x} 15 V 9 M ${x} 12 H ${x+width} M ${x+width} 9 V 15 M ${x+width+9} ${y} h 6 M ${x+width+12} ${y} V 110 M ${x+width+9} 110 h 6`} fill="none" stroke="#98a5af" strokeWidth="0.7" />
      <text x={x+width/2} y="6" textAnchor="middle" fill="#6b7d8b" fontSize="9">{spec.width}</text>
      <text x={x+width+23} y={y+height/2} textAnchor="middle" dominantBaseline="central" transform={`rotate(-90 ${x+width+23} ${y+height/2})`} fill="#6b7d8b" fontSize="9">{mm(sourceHeight)}</text>
      <text x={x+width/2} y="145" textAnchor="middle" fill="#6b7d8b" fontSize="10">{title}</text>
    </g>;
  }

  return <div className="scene-canvas">
    {legendVisible ? <div className="module-legend">
      <div className="legend-header"><div className="eyebrow">当前组件 / MODULE</div><strong>{spec.power}<small> W</small></strong><button type="button" className="legend-close" aria-label="关闭组件图例" title="关闭组件图例" onClick={() => setLegendVisible(false)}>×</button></div>
      <svg className="module-comparison" viewBox="0 0 240 160" role="img" aria-label={`真实 ${spec.width} × ${spec.height} mm，侧视图倾角 5°，水平投影长 ${mm(panelHeight)} mm，投影宽 ${spec.width} mm`}>
        {legendFigure(26, spec.height * legendScale, '真实尺寸', spec.height)}
        <g data-legend-figure="侧视投影">
          <line className="legend-side-panel" x1={sideX} y1={sideY} x2={sideEndX} y2={sideEndY} stroke="#3b4656" strokeWidth="3" />
          <path d={`M ${sideX} ${sideY} V 115 M ${sideEndX} ${sideEndY} V 115 M ${sideX} ${sideY} H ${sideX+36}`} fill="none" stroke="#a0acb5" strokeWidth="0.7" strokeDasharray="3 2" />
          <path d={`M ${sideX} 112 V 118 M ${sideX} 115 H ${sideEndX} M ${sideEndX} 112 V 118`} fill="none" stroke="#56816c" strokeWidth="0.8" />
          <path d={`M ${sideX} ${sideY-12} L ${sideEndX} ${sideEndY-12}`} fill="none" stroke="#98a5af" strokeWidth="0.7" />
          <text x={(sideX+sideEndX)/2} y={sideEndY-21} textAnchor="middle" fill="#6b7d8b" fontSize="9">组件长 {spec.height}</text>
          <path d={`M ${sideX+30} ${sideY} A 30 30 0 0 0 ${sideX+30*Math.cos(SLOPE*Math.PI/180)} ${sideY-30*Math.sin(SLOPE*Math.PI/180)}`} fill="none" stroke="#56816c" strokeWidth="0.8" />
          <text x={sideX+33} y={sideY+13} textAnchor="middle" fill="#56816c" fontSize="9">5°</text>
          <text x={(sideX+sideEndX)/2} y="129" textAnchor="middle" fill="#56816c" fontSize="9">投影 {mm(panelHeight)}</text>
          <text x={(sideX+sideEndX)/2} y="145" textAnchor="middle" fill="#6b7d8b" fontSize="10">侧视投影</text>
        </g>
      </svg>
      <p className="legend-foot">同一比例 · 单位 mm · 投影宽 {spec.width}，保持不变</p>
    </div> : <button type="button" className="legend-show" onClick={() => setLegendVisible(true)}>组件图例</button>}
    <div className="compass" aria-label="上北下南，默认大门朝南">
      <svg viewBox="0 0 80 90"><text x="40" y="12" textAnchor="middle">北 N</text><path d="M40 68V24M18 49H62" stroke="currentColor" fill="none" /><path d="M40 20L35 32L40 29L45 32Z" fill="currentColor"/><text x="11" y="53">西</text><text x="65" y="53">东</text><text x="40" y="83" textAnchor="middle">南</text></svg>
      <span>{angle === 0 ? '正南朝向' : `朝向偏转 ${angle}°`}</span>
    </div>
    <svg ref={drawing} className="drawing" preserveAspectRatio={mobile ? 'xMidYMin meet' : 'xMidYMid meet'} viewBox={`${550-viewWidth/2-pan.x} ${410-viewHeight/2-pan.y} ${viewWidth} ${viewHeight}`} role="group" aria-label="阳光棚组件与立柱俯视排布图" onClickCapture={event => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; } }} onPointerDown={event => { suppressClick.current = false; pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; pinch.current = { distance: Math.hypot(a.x-b.x, a.y-b.y), zoom }; drag.current = null; suppressClick.current = true; } else { drag.current = { x: event.clientX, y: event.clientY, moved: false }; if (!(event.target as Element).closest('.panel-slot') && !(houses?.length && (event.target as Element).closest('[data-house]'))) event.currentTarget.setPointerCapture(event.pointerId); } }} onPointerMove={event => { if (!pointers.current.has(event.pointerId)) return; pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (pinch.current && pointers.current.size >= 2) { const [a, b] = [...pointers.current.values()]; const distance = Math.hypot(a.x-b.x, a.y-b.y); setZoom(Math.max(.6, Math.min(3, Number((pinch.current.zoom*distance/pinch.current.distance).toFixed(2))))); return; } if (!drag.current) return; const dxPixels = event.clientX-drag.current.x; const dyPixels = event.clientY-drag.current.y; if (!drag.current.moved && Math.hypot(dxPixels, dyPixels) < 4) return; drag.current.moved = true; suppressClick.current = true; if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId); const rect = event.currentTarget.getBoundingClientRect(); const dx = dxPixels*viewWidth/rect.width; const dy = dyPixels*viewHeight/rect.height; drag.current = { x: event.clientX, y: event.clientY, moved: true }; setPan(previous => ({ x: previous.x+dx, y: previous.y+dy })); }} onPointerUp={event => { pointers.current.delete(event.pointerId); if (pointers.current.size < 2) pinch.current = null; drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={event => { pointers.current.delete(event.pointerId); pinch.current = null; drag.current = null; }}>
      {visible.length?visible.map(item=><HouseDrawing key={item.house.id} houseId={item.house.id} name={item.house.name} selected={item.house.id===activeHouseId} layout={item.layout!} settings={item.house.settings} spec={spec} angle={item.house.angle} hidden={new Set(item.house.hiddenSlots)} onToggle={slot=>onToggleHouse?.(item.house.id,slot)} onRidgeChange={rows=>onRidgeHouse?.(item.house.id,rows)} onSelect={()=>onSelectHouse?.(item.house.id)} valid={!item.errors.length} scale={siteScale} x={550+(item.house.x-siteX)*siteScale} y={370+(item.house.y-siteY)*siteScale}/>):<HouseDrawing layout={layout} settings={settings} spec={spec} angle={angle} hidden={hidden} onToggle={onToggle} onRidgeChange={onRidgeChange} valid={valid} scale={s} x={530} y={diagramCenterY}/>}
      <text x="550" y={visible.length?690:760} textAnchor="middle" className="drawing-caption">{visible.length?`俯视图 · ${visible.find(item=>item.house.id===activeHouseId)?.house.name??''} · ${slopeDirection}`:`俯视图 · ${slopeDirection} · ${firstSlope}坡 ${layout.northRows} 排 / ${secondSlope}坡 ${layout.southRows} 排`}</text>
      <text x="550" y={visible.length?720:784} textAnchor="middle" className={`drawing-subcaption${visible.length?' multi-slope-caption':''}`}>{visible.length?`${firstSlope}坡 ${layout.northRows} 排 / ${secondSlope}坡 ${layout.southRows} 排`:!valid?'立柱为超限参考排布 · 红色组件边距超出允许上限 · 单位 mm':'角部尺寸为组件边距（柱中心至组件外缘）· 单位 mm'}</text>
    </svg>
    <div className="canvas-hint"><span className="mouse-icon">↖</span> 拖动画面移动 · 单击组件切换安装 / 占位</div><div className="canvas-view-controls"><button aria-label="放大排布图" title="放大" onClick={() => changeZoom(1.2)}>＋</button><button aria-label="缩小排布图" title="缩小" onClick={() => changeZoom(1/1.2)}>−</button><button onClick={() => { setPan({ x: 0, y: 0 }); setZoom(1); }}>复位</button></div>
    <div className="slope-tag">双坡 <b>5°</b><span>组件净间距 {GAP} mm</span></div>
  </div>;
}


