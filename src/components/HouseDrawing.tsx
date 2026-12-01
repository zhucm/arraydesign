import { useRef } from 'react';
import { mm, POST_SIZE, type ModuleSpec } from '../domain/modules';
import { installedCountsBySlope, ridgeRowsAtPosition, type Layout, type Settings } from '../domain/layout';
import { orientationControls, ridgeLeaderGeometry } from '../domain/orientation';

interface Props {
  layout:Layout; settings:Settings; spec:ModuleSpec; angle:number; hidden:Set<string>;
  onToggle:(id:string)=>void; onRidgeChange:(northRows:number)=>void; valid:boolean;
  scale:number; x:number; y:number; houseId?:string; name?:string; selected?:boolean; onSelect?:()=>void;
}

export function HouseDrawing({layout,settings,spec,angle,hidden,onToggle,onRidgeChange,valid,scale:s,x,y,houseId,name,selected,onSelect}:Props) {
  const frame=useRef<SVGGElement>(null),ridgePointer=useRef<number|null>(null);
  const {arrayWidth,arrayHeight,arrayOffsetX,arrayOffsetY,panelHeight,xPosts,yPosts}=layout;
  const {firstSlope,secondSlope}=orientationControls(angle);
  const ridgeLeader=ridgeLeaderGeometry(angle),rotation=angle*Math.PI/180;
  const aw=arrayWidth*s,ah=arrayHeight*s,rw=settings.length*1000*s,rh=settings.width*1000*s;
  const arrayLeft=arrayOffsetX*s-aw/2,arrayRight=arrayOffsetX*s+aw/2,arrayTop=arrayOffsetY*s-ah/2,arrayBottom=arrayOffsetY*s+ah/2;
  const minX=Math.min(arrayLeft,-rw/2),maxX=Math.max(arrayRight,rw/2),minY=Math.min(arrayTop,-rh/2),maxY=Math.max(arrayBottom,rh/2);
  const font=10.5,installedBySlope=installedCountsBySlope(layout.slots,hidden),hasPosts=layout.posts.length>0;
  const roofPolygon=layout.roofPoints?.map(point=>`${point.x*s},${point.y*s}`).join(' ');
  const boundary=layout.roofPoints??[{x:-settings.length*500,y:-settings.width*500},{x:settings.length*500,y:-settings.width*500},{x:settings.length*500,y:settings.width*500},{x:-settings.length*500,y:settings.width*500}];
  const horizontalEdge=(y:number)=>{
    const segments=boundary.map((point,index)=>({a:point,b:boundary[(index+1)%boundary.length]})).filter(({a,b})=>Math.abs(a.y-y)<1e-7 && a.y===b.y).sort((a,b)=>Math.abs(b.b.x-b.a.x)-Math.abs(a.b.x-a.a.x));
    return segments.length?(segments[0].a.x+segments[0].b.x)/2*s:0;
  };
  function label(x: number, y: number, value: string, color = '#657382', size = font, rotation = -angle) {
    return <text x={x} y={y} textAnchor="middle" dominantBaseline="central" transform={`rotate(${rotation},${x},${y})`} fill={color} fontSize={size} className="dimension-label">{value}</text>;
  }
  function dim(x1: number, y1: number, x2: number, y2: number, value: string, color = '#7d8e9d', vertical = false) {
    const horizontal = !vertical && y1 === y2;
    return <g className="dimension" stroke={color} fill="none">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <path d={horizontal ? `M ${x1} ${y1-4} v 8 M ${x2} ${y2-4} v 8` : `M ${x1-4} ${y1} h 8 M ${x2-4} ${y2} h 8`} />
      {horizontal ? label((x1+x2)/2, y1-11, value, color) : label(x1-11, (y1+y2)/2, value, color, font, angle < 0 ? 90 : -90)}
    </g>;
  }
  const west = xPosts.positions[0] * s;
  const east = xPosts.positions.at(-1)! * s;
  const north = yPosts.positions[0] * s;
  const south = yPosts.positions.at(-1)! * s;
  function corner(name: string, x: number, y: number, edgeX: number, edgeY: number, dimensionY: number, dimensionX: number) {
    const color = '#b17565';
    const edgeDistanceX = name === 'southeast' ? xPosts.edgeEnd : xPosts.edgeStart;
    const edgeDistanceY = name === 'northwest' ? yPosts.edgeStart : yPosts.edgeEnd;
    const overX = edgeDistanceX < -1e-7 || edgeDistanceX > settings.maxEdgeX + 1e-7;
    const overY = edgeDistanceY < -1e-7 || edgeDistanceY > settings.maxEdgeY + 1e-7;
    const extensionY = dimensionY + (dimensionY < 0 ? -4 : 4);
    const extensionX = dimensionX + (dimensionX < 0 ? -4 : 4);
    return <g className="corner-note" data-corner={name}>
      <title>组件边距：立柱中心到组件外缘；水平 {mm(edgeDistanceX)} mm，垂直 {mm(edgeDistanceY)} mm</title>
      <g stroke={color} strokeWidth="0.6" strokeDasharray="2 3" opacity="0.75">
        <line x1={edgeX} y1={edgeY} x2={edgeX} y2={extensionY} />
        <line x1={x} y1={y} x2={x} y2={extensionY} />
        <line x1={edgeX} y1={edgeY} x2={extensionX} y2={edgeY} />
        <line x1={x} y1={y} x2={extensionX} y2={y} />
      </g>
      <g className={overX ? 'over-limit' : ''} data-edge-axis="x" data-over-limit={overX}>{dim(Math.min(edgeX, x), dimensionY, Math.max(edgeX, x), dimensionY, mm(edgeDistanceX), overX ? '#cc4035' : color)}</g>
      <g className={overY ? 'over-limit' : ''} data-edge-axis="y" data-over-limit={overY}>{dim(dimensionX, Math.min(edgeY, y), dimensionX, Math.max(edgeY, y), mm(edgeDistanceY), overY ? '#cc4035' : color, true)}</g>
    </g>;
  }

  return (
      <g ref={frame} transform={`translate(${x} ${y}) rotate(${angle})`} data-house={houseId} data-selected={selected} onClickCapture={onSelect}>
        {name && <>
          <rect x={minX-7} y={minY-7} width={maxX-minX+14} height={maxY-minY+14} fill="none" stroke={selected?'#3c9b76':'#a7b8af'} strokeWidth={selected?2:1} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" pointerEvents="none"/>
        </>}
        {roofPolygon ? <g data-roof-kind={layout.roofKind}>
          <polygon className="roof" data-testid="roof" points={roofPolygon}/>
          <polygon className="roof-outline-halo" points={roofPolygon} fill="none" stroke="#edf2f4" strokeWidth="3.5" vectorEffect="non-scaling-stroke" pointerEvents="none"/>
          <polygon className="roof-outline" points={roofPolygon} fill="none" stroke="#667c88" strokeWidth="1.3" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none"><title>房屋屋面边界，立柱完整位于屋面内</title></polygon>
        </g> : <>
        <rect className="roof" data-testid="roof" x={-rw/2} y={-rh/2} width={rw} height={rh} />
        <rect className="roof-outline-halo" x={-rw/2} y={-rh/2} width={rw} height={rh} fill="none" stroke="#edf2f4" strokeWidth="3.5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        <rect className="roof-outline" x={-rw/2} y={-rh/2} width={rw} height={rh} fill="none" stroke="#667c88" strokeWidth="1.3" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none"><title>房屋屋面边界，填充及边框均位于组件下方</title></rect>
        </>}
        <path d={`M ${horizontalEdge(settings.width*500)-12} ${rh/2} h 24`} stroke="#396f61" strokeWidth="4" />
        {label(horizontalEdge(settings.width*500), rh/2+13, '大门', '#396f61', 9)}
        {layout.slots.map(slot => {
          const off = hidden.has(slot.id);
          return <g key={slot.id} role="button" tabIndex={0} aria-label={`${slot.side === 'north' ? firstSlope : secondSlope}坡 第${slot.row+1}行 第${slot.col+1}列，${off ? '未安装，点击恢复' : '已安装，点击隐藏'}`} aria-pressed={!off} data-slot={slot.id} className={`panel-slot ${off ? 'is-hidden' : ''}`} onClick={() => onToggle(slot.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onToggle(slot.id); } }}>
            <title>{off ? '点击恢复安装' : '点击取消安装'} · 第 {slot.row+1} 行 / 第 {slot.col+1} 列</title>
            <g transform={`translate(${slot.x*s} ${slot.y*s})`}>
              <rect className="panel-placeholder" width={spec.width*s} height={panelHeight*s} rx="1.5" fill={off ? '#dce1e5' : 'none'} fillOpacity="0.4" stroke={off ? '#9aabb5' : 'none'} strokeWidth="0.7" />
              {!off && <>
                <rect className="panel-body" width={spec.width*s} height={panelHeight*s} rx="1.5" fill="#3b4656" fillOpacity="0.8" stroke="#425365" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
                <rect className="panel-frame" x="1.5" y="1.5" width={Math.max(0, spec.width*s-3)} height={Math.max(0, panelHeight*s-3)} rx="0.5" fill="none" stroke="#e9eef2" strokeWidth="1" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                <line className="panel-midline" x1="1.5" y1={panelHeight*s/2} x2={spec.width*s-1.5} y2={panelHeight*s/2} stroke="#cbd5df" strokeOpacity="0.45" strokeWidth="1" vectorEffect="non-scaling-stroke" pointerEvents="none" />
              </>}
            </g>
          </g>;
        })}
        {label(horizontalEdge(-settings.width*500), -rh/2+14, name || (layout.roofKind==='l'?'L 形屋面':layout.roofKind==='polygon'?'多边形屋面':'房屋屋面'), '#536d7d', 10)}
        {layout.slots.length > 0 && <>
          {dim(arrayLeft, minY-30, arrayRight, minY-30, `阵列 ${mm(arrayWidth)} mm`, '#396f61')}
          {dim(maxX+35, arrayTop, maxX+35, arrayBottom, `${mm(arrayHeight)} mm`, '#396f61')}
        </>}
        {dim(-rw/2, minY-66, rw/2, minY-66, `房屋长 ${settings.length} m`)}
        {dim(maxX+88, -rh/2, maxX+88, rh/2, `房屋宽 ${settings.width} m`)}
        {layout.roofCut && <g data-roof-cut-dimensions="true">
          {dim(layout.roofCut.left*s,(layout.roofCut.top+(layout.roofCut.bottom-layout.roofCut.top)*.32)*s,layout.roofCut.right*s,(layout.roofCut.top+(layout.roofCut.bottom-layout.roofCut.top)*.32)*s,`凹口 ${mm(layout.roofCut.right-layout.roofCut.left)} mm`)}
          {dim((layout.roofCut.right-(layout.roofCut.right-layout.roofCut.left)*.18)*s,layout.roofCut.top*s,(layout.roofCut.right-(layout.roofCut.right-layout.roofCut.left)*.18)*s,layout.roofCut.bottom*s,`凹口 ${mm(layout.roofCut.bottom-layout.roofCut.top)} mm`)}
        </g>}
        {hasPosts && layout.roofPoints && <g data-post-layout={valid?'valid':'preview'}>
          {layout.posts.map((point,index)=><rect key={index} data-post={index} x={(point.x-POST_SIZE/2)*s} y={(point.y-POST_SIZE/2)*s} width={POST_SIZE*s} height={POST_SIZE*s} fill="#d95145" stroke="#fff" strokeWidth="0.6" pointerEvents="none"><title>立柱中心：({mm(point.x)}, {mm(point.y)}) mm</title></rect>)}
          {layout.postGroups.map((group,index)=>{
            if(!group.arrayBounds || !group.xs.length || !group.ys.length) return null;
            const bounds=group.arrayBounds;
            const rulerY=bounds.bottom*s+38,rulerX=index===0?bounds.left*s-38:bounds.right*s+64;
            const firstX=group.xs[0]*s,lastX=group.xs.at(-1)!*s,firstY=group.ys[0]*s,lastY=group.ys.at(-1)!*s;
            const edge=(value:number,max:number)=>value<0||value>max?'#cc4035':'#b17565';
            return <g key={group.name} data-post-zone={group.name}>
              {group.xs.map((x,i)=><g key={i}><line x1={x*s} y1={lastY} x2={x*s} y2={rulerY+4} stroke="#bdc8d1" strokeWidth="0.6" strokeDasharray="2 3"/>{i>0 && dim(group.xs[i-1]*s,rulerY,x*s,rulerY,mm(x-group.xs[i-1]))}</g>)}
              {group.ys.map((y,i)=><g key={i}><line x1={firstX} y1={y*s} x2={rulerX-4} y2={y*s} stroke="#bdc8d1" strokeWidth="0.6" strokeDasharray="2 3"/>{i>0 && dim(rulerX,group.ys[i-1]*s,rulerX,y*s,mm(y-group.ys[i-1]))}</g>)}
              {index===0 && <>{dim(bounds.left*s,bounds.top*s-12,firstX,bounds.top*s-12,mm(group.xs[0]-bounds.left),edge(group.xs[0]-bounds.left,settings.maxEdgeX))}{dim(bounds.left*s,rulerY,firstX,rulerY,mm(group.xs[0]-bounds.left),edge(group.xs[0]-bounds.left,settings.maxEdgeX))}{dim(lastX,rulerY,bounds.right*s,rulerY,mm(bounds.right-group.xs.at(-1)!),edge(bounds.right-group.xs.at(-1)!,settings.maxEdgeX))}</>}
              {dim(rulerX,bounds.top*s,rulerX,firstY,mm(group.ys[0]-bounds.top),edge(group.ys[0]-bounds.top,settings.maxEdgeY),true)}
              {dim(rulerX,lastY,rulerX,bounds.bottom*s,mm(bounds.bottom-group.ys.at(-1)!),edge(bounds.bottom-group.ys.at(-1)!,settings.maxEdgeY),true)}
              {index===0 && dim(bounds.right*s+20,lastY,bounds.right*s+20,bounds.bottom*s,mm(bounds.bottom-group.ys.at(-1)!),edge(bounds.bottom-group.ys.at(-1)!,settings.maxEdgeY),true)}
            </g>;
          })}
        </g>}
        {hasPosts && !layout.roofPoints && <g data-post-layout={valid ? 'valid' : 'preview'}>
          {xPosts.positions.map((x, i) => <g key={i}>
            {yPosts.positions.map((y, j) => <rect data-post={`${i}:${j}`} key={j} x={(x-POST_SIZE/2)*s} y={(y-POST_SIZE/2)*s} width={POST_SIZE*s} height={POST_SIZE*s} fill="#d95145" stroke="#fff" strokeWidth="0.6" pointerEvents="none"><title>立柱中心：({mm(x)}, {mm(y)}) mm</title></rect>)}
            <line x1={x*s} y1={south} x2={x*s} y2={maxY+42} stroke="#bdc8d1" strokeWidth="0.6" strokeDasharray="2 3" pointerEvents="none" />
            {i > 0 && dim(xPosts.positions[i-1]*s, maxY+38, x*s, maxY+38, mm(xPosts.spacing))}
          </g>)}
          {yPosts.positions.map((y, i) => <g key={i}>
            <line x1={west} y1={y*s} x2={minX-42} y2={y*s} stroke="#bdc8d1" strokeWidth="0.6" strokeDasharray="2 3" pointerEvents="none" />
            {i > 0 && dim(minX-38, yPosts.positions[i-1]*s, minX-38, y*s, mm(yPosts.spacing))}
          </g>)}
          {corner('northwest', west, north, arrayLeft, arrayTop, minY-12, minX-38)}
          {corner('southwest', west, south, arrayLeft, arrayBottom, maxY+38, minX-38)}
          {corner('southeast', east, south, arrayRight, arrayBottom, maxY+38, maxX+20)}
        </g>}
        {layout.northRows > 0 && layout.southRows > 0 && <g className="ridge-control" role="slider" tabIndex={0}
          aria-label="组件棚架屋脊线" aria-orientation={Math.abs(Math.sin(rotation)) > Math.abs(Math.cos(rotation)) ? 'horizontal' : 'vertical'}
          aria-valuemin={1} aria-valuemax={layout.northRows+layout.southRows-1} aria-valuenow={layout.northRows}
          aria-valuetext={`${firstSlope}坡 ${layout.northRows} 排，${secondSlope}坡 ${layout.southRows} 排`}
          data-ridge-north-rows={layout.northRows}
          onPointerDown={event => {
            event.stopPropagation();
            if (!event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.focus();
            ridgePointer.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            event.stopPropagation();
            if (ridgePointer.current !== event.pointerId) return;
            const matrix = frame.current?.getScreenCTM();
            if (!matrix) return;
            const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
            onRidgeChange(ridgeRowsAtPosition(layout, point.y/s));
          }}
          onPointerUp={event => {
            event.stopPropagation();
            ridgePointer.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={event => { event.stopPropagation(); ridgePointer.current = null; }}
          onClick={event => event.stopPropagation()}
          onKeyDown={event => {
            const arrows: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
            const direction = arrows[event.key];
            if (!direction) return;
            event.preventDefault();
            event.stopPropagation();
            const delta = -direction[0]*Math.sin(rotation)+direction[1]*Math.cos(rotation);
            if (Math.abs(delta) > 1e-7) onRidgeChange(Math.max(1, Math.min(layout.northRows+layout.southRows-1, layout.northRows+Math.sign(delta))));
          }}>
          <title>拖动屋脊线，按组件排缝调整双坡分界</title>
          <line x1={minX-24} x2={maxX+24} y1={layout.ridgeY*s} y2={layout.ridgeY*s} stroke="transparent" strokeWidth="24" vectorEffect="non-scaling-stroke" />
          <line className="ridge-line" x1={minX-24} x2={maxX+24} y1={layout.ridgeY*s} y2={layout.ridgeY*s} stroke="#f0526d" strokeWidth="2.5" strokeDasharray="12 7" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <rect x={(arrayLeft+arrayRight)/2-12} y={layout.ridgeY*s-4} width="24" height="8" rx="4" fill="#fff6f8" stroke="#f0526d" strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        </g>}
        {layout.northRows > 0 && layout.southRows > 0 && <g className="ridge-annotation" pointerEvents="none" transform={`translate(${minX-110+ridgeLeader.labelShiftX*Math.cos(rotation)} ${layout.ridgeY*s-42-ridgeLeader.labelShiftX*Math.sin(rotation)}) rotate(${-angle})`}>
          <path d={`M ${ridgeLeader.startX} ${ridgeLeader.startY} L ${ridgeLeader.elbowX} 9 H ${ridgeLeader.underlineEndX}`} fill="none" stroke="#d83d5c" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <g className="ridge-slope-count">{label(0, -27, `${firstSlope}坡 ${installedBySlope.north} 块`, '#657382', font, 0)}</g>
          {label(0, -7, '屋脊线', '#d83d5c', font, 0)}
          <g className="ridge-slope-count">{label(0, 26, `${secondSlope}坡 ${installedBySlope.south} 块`, '#657382', font, 0)}</g>
        </g>}
      </g>
  );
}
