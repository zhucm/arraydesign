import { drawingCoordinates, type DimensionDrawing, type Point } from './dimensionDrawing';
import { POST_SIZE, mm } from './modules';
import type { Settings, Slot } from './layout';
import { normalizeOutline } from './handDrawing';

export interface LRoofShape {
  kind: 'l';
  cutCorner: 'nw' | 'ne' | 'sw' | 'se';
  cutWidthMm: number;
  cutHeightMm: number;
  notchInsetX?: number;
  notchInsetY?: number;
}
export interface PolygonRoofShape { kind:'polygon'; points:Point[] }
export type RoofShape = LRoofShape | PolygonRoofShape;
export interface RoofRect { left: number; right: number; top: number; bottom: number }
export interface RoofPostGroup { name: string; xs: number[]; ys: number[]; bounds: RoofRect; arrayBounds?: RoofRect }

export function validateRoof(raw: unknown, length: number, width: number): RoofShape | undefined {
  if (raw === undefined) return;
  if (!raw || typeof raw !== 'object') throw new Error('屋面轮廓无效。');
  const shape=raw as RoofShape;
  if(shape.kind==='polygon') {
    if(!Array.isArray(shape.points)) throw new Error('多边形顶点无效。');
    const points=normalizeOutline(shape.points);
    const xs=points.map(point=>point.x),ys=points.map(point=>point.y);
    if(Math.min(...xs)!==0 || Math.min(...ys)!==0 || Math.max(...xs)!==length*1000 || Math.max(...ys)!==width*1000) throw new Error('多边形轮廓与房屋总尺寸不一致。');
    return {kind:'polygon',points};
  }
  if(shape.kind!=='l') throw new Error('屋面轮廓类型无效。');
  if (shape.kind!=='l' || !['nw','ne','sw','se'].includes(shape.cutCorner) ||
    !Number.isFinite(shape.cutWidthMm) || !Number.isFinite(shape.cutHeightMm) ||
    shape.cutWidthMm<=0 || shape.cutWidthMm>=length*1000 || shape.cutHeightMm<=0 || shape.cutHeightMm>=width*1000) throw new Error('L 形凹口尺寸须大于 0，且小于房屋对应方向总尺寸。');
  for(const value of [shape.notchInsetX,shape.notchInsetY]) if(value!==undefined && (!Number.isFinite(value) || value<100 || value>10000)) throw new Error('凹口柱边距请输入 100–10000 mm，按柱中心测量。');
  return {kind:'l',cutCorner:shape.cutCorner,cutWidthMm:shape.cutWidthMm,cutHeightMm:shape.cutHeightMm,...(shape.notchInsetX===undefined?{}:{notchInsetX:shape.notchInsetX}),...(shape.notchInsetY===undefined?{}:{notchInsetY:shape.notchInsetY})};
}

export function notchInsets(settings: Settings, roof: LRoofShape) {
  return {
    x:roof.notchInsetX ?? (roof.cutCorner.endsWith('w')?settings.minRoofInsetWest:settings.minRoofInsetEast),
    y:roof.notchInsetY ?? (roof.cutCorner.startsWith('n')?settings.minRoofInsetNorth:settings.minRoofInsetSouth),
  };
}

export function notchInsetDirections(roof: LRoofShape, quarter: number) {
  const directions=['北','东','南','西'];
  return {x:directions[((roof.cutCorner.endsWith('w')?3:1)+quarter)%4],y:directions[((roof.cutCorner.startsWith('n')?0:2)+quarter)%4]};
}

export function roofFromDrawing(drawing: DimensionDrawing) {
  const coordinates=drawingCoordinates(drawing);
  if (!coordinates.complete) throw new Error('请先补齐并核对尺寸。');
  const xs=coordinates.x as number[],ys=coordinates.y as number[];
  const length=xs.at(-1)!/1000,width=ys.at(-1)!/1000;
  if (length<0.4 || length>100 || width<0.4 || width>100) throw new Error('房屋总尺寸须在 0.4–100 m 范围内。');
  if (drawing.points.length===4) return {length,width,roof:undefined};
  if (drawing.points.length!==6 || xs.length!==3 || ys.length!==3) throw new Error('当前支持矩形和正交 L 形屋面。');
  const contains=(x:number,y:number)=>{
    let inside=false;
    for(let i=0,j=drawing.points.length-1;i<drawing.points.length;j=i++) {
      const a=drawing.points[i],b=drawing.points[j];
      if((a.y>y)!==(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) inside=!inside;
    }
    return inside;
  };
  const corners=(['nw','ne','sw','se'] as const).filter(corner=>{
    const x=corner.endsWith('w')?0:1,y=corner.startsWith('n')?0:1;
    return !contains((drawing.xLevels[x]+drawing.xLevels[x+1])/2,(drawing.yLevels[y]+drawing.yLevels[y+1])/2);
  });
  if(corners.length!==1) throw new Error('L 形轮廓的凹口无效。');
  const cutCorner=corners[0];
  const roof=validateRoof({kind:'l',cutCorner,cutWidthMm:cutCorner.endsWith('w')?xs[1]:xs[2]-xs[1],cutHeightMm:cutCorner.startsWith('n')?ys[1]:ys[2]-ys[1]},length,width)!;
  return {length,width,roof};
}

export function roofRects(settings: Pick<Settings,'length'|'width'>, roof: LRoofShape) {
  const left=-settings.length*500,right=-left,top=-settings.width*500,bottom=-top;
  const west=roof.cutCorner.endsWith('w'),north=roof.cutCorner.startsWith('n');
  const joinX=west ? left+roof.cutWidthMm : right-roof.cutWidthMm;
  const joinY=north ? top+roof.cutHeightMm : bottom-roof.cutHeightMm;
  const main={left:west?joinX:left,right:west?right:joinX,top,bottom};
  const wing={left:west?left:joinX,right:west?joinX:right,top:north?joinY:top,bottom:north?bottom:joinY};
  const cut={left:west?left:joinX,right:west?joinX:right,top:north?top:joinY,bottom:north?joinY:bottom};
  return {main,wing,cut,joinX,joinY};
}

export function roofPoints(settings: Pick<Settings,'length'|'width'>, roof: RoofShape): Point[] {
  if(roof.kind==='polygon') return roof.points.map(point=>({x:point.x-settings.length*500,y:point.y-settings.width*500}));
  const {main,wing,joinX,joinY}=roofRects(settings,roof);
  const left=Math.min(main.left,wing.left),right=Math.max(main.right,wing.right),top=main.top,bottom=main.bottom;
  switch(roof.cutCorner) {
    case 'se': return [{x:left,y:top},{x:right,y:top},{x:right,y:joinY},{x:joinX,y:joinY},{x:joinX,y:bottom},{x:left,y:bottom}];
    case 'ne': return [{x:left,y:top},{x:joinX,y:top},{x:joinX,y:joinY},{x:right,y:joinY},{x:right,y:bottom},{x:left,y:bottom}];
    case 'sw': return [{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:joinX,y:bottom},{x:joinX,y:joinY},{x:left,y:joinY}];
    case 'nw': return [{x:joinX,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom},{x:left,y:joinY},{x:joinX,y:joinY}];
  }
}

export function slotOnRoof(slot: Slot, panelWidth: number, panelHeight: number, settings: Settings, roof: LRoofShape) {
  const cut=roofRects(settings,roof).cut;
  const west=roof.cutCorner.endsWith('w'),north=roof.cutCorner.startsWith('n');
  const inset=notchInsets(settings,roof);
  const edgeX=west ? cut.right+inset.x-settings.maxEdgeX : cut.left-inset.x+settings.maxEdgeX;
  const edgeY=north ? cut.bottom+inset.y-settings.maxEdgeY : cut.top-inset.y+settings.maxEdgeY;
  const xOverlap=west ? slot.x<edgeX-1e-7 : slot.x+panelWidth>edgeX+1e-7;
  const yOverlap=north ? slot.y<edgeY-1e-7 : slot.y+panelHeight>edgeY+1e-7;
  return !(xOverlap && yOverlap);
}

export function roofAxisOffset(settings: Settings, roof: LRoofShape, axis: 'x'|'y', array: number, panel: number, gap: number, count: number, reference=false): number | null {
  const horizontal=axis==='x';
  const size=(horizontal?settings.length:settings.width)*1000;
  const insetStart=horizontal?settings.minRoofInsetWest:settings.minRoofInsetNorth;
  const insetEnd=horizontal?settings.minRoofInsetEast:settings.minRoofInsetSouth;
  const maximum=horizontal?settings.maxEdgeX:settings.maxEdgeY;
  const first=-size/2+insetStart,last=size/2-insetEnd;
  const lower=reference?last-array/2:Math.max(first+array/2-maximum,last-array/2);
  const upper=reference?first+array/2:Math.min(first+array/2,last-array/2+maximum);
  if(lower>upper+1e-7) return null;
  const atStart=horizontal?roof.cutCorner.endsWith('w'):roof.cutCorner.startsWith('n');
  const cutSize=horizontal?roof.cutWidthMm:roof.cutHeightMm;
  const boundary=atStart ? -size/2+cutSize : size/2-cutSize;
  const inset=notchInsets(settings,roof)[axis];
  const edgeLow=atStart?boundary+inset-maximum:boundary-inset;
  const edgeHigh=atStart?boundary+inset:boundary-inset+maximum;
  let best: number|null=null;
  for(let index=0;index<count;index++) {
    const relative=index*(panel+gap)+(atStart?0:panel)-array/2;
    const start=Math.max(lower,edgeLow-relative),end=Math.min(upper,edgeHigh-relative);
    if(start>end+1e-7) continue;
    const offset=Math.max(start,Math.min(0,end));
    if(best===null || Math.abs(offset)<Math.abs(best)) best=offset;
  }
  return best;
}

export function lRoofPosts(settings: Settings, roof: LRoofShape, slots: Slot[], panelWidth: number, panelHeight: number, outer?: {west:number;east:number;north:number;south:number}) {
  const {main,wing}=roofRects(settings,roof);
  const errors:string[]=[];
  function equalSegments(knots:number[], maximum:number) {
    const sorted=[...new Set(knots)].sort((a,b)=>a-b),positions:number[]=[];
    for(let i=0;i<sorted.length-1;i++) {
      const span=sorted[i+1]-sorted[i],intervals=Math.max(1,Math.ceil(span/Math.floor(maximum)));
      const spacing=Math.floor(span/intervals),extra=span-spacing*intervals;
      if(spacing<POST_SIZE) {errors.push('L 形分区固定退距后无法布置不重叠立柱，请调整屋面尺寸或退距。');return [];}
      for(let j=0;j<intervals;j++) positions.push(sorted[i]+spacing*j+Math.min(j,extra));
    }
    positions.push(sorted.at(-1)!);
    return positions;
  }
  const west=roof.cutCorner.endsWith('w'),north=roof.cutCorner.startsWith('n');
  const inset=notchInsets(settings,roof);
  const outerWest=outer?.west ?? settings.minRoofInsetWest,outerEast=outer?.east ?? settings.minRoofInsetEast;
  const outerNorth=outer?.north ?? settings.minRoofInsetNorth,outerSouth=outer?.south ?? settings.minRoofInsetSouth;
  const mainLeft=Math.ceil(main.left+(west?inset.x:outerWest)-1e-7),mainRight=Math.floor(main.right-(west?outerEast:inset.x)+1e-7);
  const mainTop=Math.ceil(main.top+outerNorth-1e-7),mainBottom=Math.floor(main.bottom-outerSouth+1e-7);
  const wingTop=Math.ceil(wing.top+(north?inset.y:outerNorth)-1e-7),wingBottom=Math.floor(wing.bottom-(north?outerSouth:inset.y)+1e-7);
  const wingOuter=west?Math.ceil(wing.left+outerWest-1e-7):Math.floor(wing.right-outerEast+1e-7);
  const belongsToMain=(slot:Slot)=>west?slot.x>=mainLeft-settings.maxEdgeX-1e-7:slot.x+panelWidth<=mainRight+settings.maxEdgeX+1e-7;
  const mainSlots=slots.filter(belongsToMain);
  const wingSlots=slots.filter(slot=>
    (west?slot.x<mainLeft:slot.x+panelWidth>mainRight) &&
    slot.y>=wingTop-settings.maxEdgeY-1e-7 && slot.y+panelHeight<=wingBottom+settings.maxEdgeY+1e-7);
  if(mainRight-mainLeft<POST_SIZE-1e-7 || mainBottom-mainTop<POST_SIZE-1e-7 || wingBottom-wingTop<POST_SIZE-1e-7) return {posts:[],groups:[],errors:['L 形分区固定退距后布柱空间不足，至少需要 200 mm 中心线跨度。']};
  if((west?mainLeft-wingOuter:wingOuter-mainRight)<POST_SIZE-1e-7) return {posts:[],groups:[],errors:['L 形侧翼东西方向固定退距后布柱空间不足。']};
  const shared=west?mainLeft:mainRight;
  const mainXs=equalSegments([mainLeft,mainRight],settings.maxSpacingX);
  const mainYs=equalSegments([mainTop,north?wingTop:wingBottom,mainBottom],settings.maxSpacingY);
  const groups:RoofPostGroup[]=[{name:'主屋面',xs:mainXs,ys:mainYs,bounds:main}];
  groups.push({name:'侧翼',xs:equalSegments(west?[wingOuter,shared]:[shared,wingOuter],settings.maxSpacingX),ys:equalSegments([wingTop,wingBottom],settings.maxSpacingY),bounds:wing});
  const posts:Point[]=[];
  const seen=new Set<string>();
  for(const [index,group] of groups.entries()) {
    const selected=index===0?mainSlots:wingSlots;
    if(!group.xs.length || !group.ys.length) continue;
    for(const x of group.xs) for(const y of group.ys) {
      const key=`${x.toFixed(5)},${y.toFixed(5)}`;
      if(!seen.has(key)) {seen.add(key);posts.push({x,y});}
    }
    if(!selected.length) {errors.push(`${group.name}当前没有完整组件覆盖固定柱网，请调整行列或阵列边距。`);continue;}
    const bounds={left:Math.min(...selected.map(p=>p.x)),right:Math.max(...selected.map(p=>p.x+panelWidth)),top:Math.min(...selected.map(p=>p.y)),bottom:Math.max(...selected.map(p=>p.y+panelHeight))};
    group.arrayBounds=bounds;
    const edgeDistances=[
      {side:'西',distance:group.xs[0]-bounds.left,limit:settings.maxEdgeX,skip:index===1&&!west},
      {side:'东',distance:bounds.right-group.xs.at(-1)!,limit:settings.maxEdgeX,skip:index===1&&west},
      {side:'北',distance:group.ys[0]-bounds.top,limit:settings.maxEdgeY,skip:false},
      {side:'南',distance:bounds.bottom-group.ys.at(-1)!,limit:settings.maxEdgeY,skip:false},
    ];
    for(const edge of edgeDistances) if(!edge.skip) {
      if(edge.distance < -1e-7) errors.push(`${group.name}${edge.side}侧：固定立柱超出组件 ${mm(-edge.distance)} mm，请调整阵列位置或行列。`);
      else if(edge.distance>edge.limit+1e-7) errors.push(`${group.name}${edge.side}侧：组件悬挑超限 ${mm(edge.distance-edge.limit)} mm。`);
    }
  }
  return {posts,groups,errors:[...new Set(errors)]};
}

export function polygonRoofRects(settings: Pick<Settings,'length'|'width'>, roof: PolygonRoofShape): RoofRect[] {
  const points=roofPoints(settings,roof);
  const xs=[...new Set(points.map(point=>point.x))].sort((a,b)=>a-b);
  const ys=[...new Set(points.map(point=>point.y))].sort((a,b)=>a-b);
  const inside=(x:number,y:number)=>{
    let hit=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
      const a=points[i],b=points[j];
      if((a.y>y)!==(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) hit=!hit;
    }
    return hit;
  };
  const rows:RoofRect[]=[];
  for(let yi=0;yi<ys.length-1;yi++) {
    let start=-1;
    for(let xi=0;xi<=xs.length-1;xi++) {
      const filled=xi<xs.length-1 && inside((xs[xi]+xs[xi+1])/2,(ys[yi]+ys[yi+1])/2);
      if(filled && start<0) start=xi;
      if(!filled && start>=0) {rows.push({left:xs[start],right:xs[xi],top:ys[yi],bottom:ys[yi+1]});start=-1;}
    }
  }
  const regions:RoofRect[]=[];
  for(const row of rows) {
    const previous=regions.find(rect=>rect.left===row.left && rect.right===row.right && rect.bottom===row.top);
    if(previous) previous.bottom=row.bottom;
    else regions.push({...row});
  }
  return regions;
}

function coveredByRects(target:RoofRect, rects:RoofRect[]):boolean {
  const xs=[target.left,target.right,...rects.flatMap(rect=>[rect.left,rect.right]).filter(x=>x>target.left && x<target.right)].sort((a,b)=>a-b);
  const ys=[target.top,target.bottom,...rects.flatMap(rect=>[rect.top,rect.bottom]).filter(y=>y>target.top && y<target.bottom)].sort((a,b)=>a-b);
  for(let i=0;i<xs.length-1;i++) for(let j=0;j<ys.length-1;j++) {
    const x=(xs[i]+xs[i+1])/2,y=(ys[j]+ys[j+1])/2;
    if(!rects.some(rect=>x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom)) return false;
  }
  return true;
}

export function polygonSlotOnRoof(slot:Slot,panelWidth:number,panelHeight:number,settings:Settings,roof:PolygonRoofShape,rects=polygonRoofRects(settings,roof)):boolean {
  const regions=rects.map(rect=>({
    left:rect.left+POST_SIZE/2-settings.maxEdgeX,right:rect.right-POST_SIZE/2+settings.maxEdgeX,
    top:rect.top+POST_SIZE/2-settings.maxEdgeY,bottom:rect.bottom-POST_SIZE/2+settings.maxEdgeY,
  })).filter(rect=>rect.left<rect.right && rect.top<rect.bottom);
  return coveredByRects({left:slot.x,right:slot.x+panelWidth,top:slot.y,bottom:slot.y+panelHeight},regions);
}

export function polygonRoofPosts(settings:Settings,roof:PolygonRoofShape,slots:Slot[],panelWidth:number,panelHeight:number) {
  const regions=polygonRoofRects(settings,roof),posts:Point[]=[],groups:RoofPostGroup[]=[],errors:string[]=[];
  const seen=new Set<string>();
  const positions=(roofStart:number,roofEnd:number,panelStart:number,panelEnd:number,startInset:number,endInset:number,maxSpacing:number,maxEdge:number):number[]|null=>{
    const first=Math.ceil(Math.max(roofStart+startInset,panelStart)-1e-7);
    const last=Math.floor(Math.min(roofEnd-endInset,panelEnd)+1e-7);
    if(first>panelStart+maxEdge+1e-7 || last<panelEnd-maxEdge-1e-7 || last-first<POST_SIZE) return null;
    const intervals=Math.max(1,Math.ceil((last-first)/Math.floor(maxSpacing)));
    if((last-first)/intervals<POST_SIZE) return null;
    return Array.from({length:intervals+1},(_,index)=>first+Math.floor((last-first)*index/intervals));
  };
  for(const [index,rect] of regions.entries()) {
    const selected=slots.filter(slot=>{
      const x=slot.x+panelWidth/2,y=slot.y+panelHeight/2;
      if(!regions.some(other=>other!==rect && x>=other.left && x<=other.right && y>=other.top && y<=other.bottom)) return x>=rect.left-settings.maxEdgeX && x<=rect.right+settings.maxEdgeX && y>=rect.top-settings.maxEdgeY && y<=rect.bottom+settings.maxEdgeY;
      return x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom;
    });
    if(!selected.length) continue;
    const bounds={left:Math.min(...selected.map(slot=>slot.x)),right:Math.max(...selected.map(slot=>slot.x+panelWidth)),top:Math.min(...selected.map(slot=>slot.y)),bottom:Math.max(...selected.map(slot=>slot.y+panelHeight))};
    const xs=positions(rect.left,rect.right,bounds.left,bounds.right,rect.left===-settings.length*500?settings.minRoofInsetWest:POST_SIZE/2,rect.right===settings.length*500?settings.minRoofInsetEast:POST_SIZE/2,settings.maxSpacingX,settings.maxEdgeX);
    const ys=positions(rect.top,rect.bottom,bounds.top,bounds.bottom,rect.top===-settings.width*500?settings.minRoofInsetNorth:POST_SIZE/2,rect.bottom===settings.width*500?settings.minRoofInsetSouth:POST_SIZE/2,settings.maxSpacingY,settings.maxEdgeY);
    if(!xs || !ys) {errors.push(`屋面分区 ${index+1} 无法同时满足立柱退距、最大柱距和组件边距。`);continue;}
    groups.push({name:`分区 ${index+1}`,xs,ys,bounds:rect,arrayBounds:bounds});
    for(const x of xs) for(const y of ys) {
      const key=`${x},${y}`;
      if(!seen.has(key)) {seen.add(key);posts.push({x,y});}
    }
  }
  if(slots.length && !posts.length && !errors.length) errors.push('多边形屋面无法在当前组件阵列下布置立柱。');
  return {posts,groups,errors};
}
