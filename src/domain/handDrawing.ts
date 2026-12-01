import type { Point } from './dimensionDrawing';

export type HandOutline = Point[];
export const DRAWING_GRID_MM = 100;

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

export function visibleGridStep(minimum: number, viewWidth: number, pixelWidth: number): number {
  const required=12*viewWidth/pixelWidth;
  let magnitude=1;
  while(minimum*magnitude*10<required) magnitude*=10;
  for(const factor of [1,2,5,10]) if(minimum*magnitude*factor>=required) return minimum*magnitude*factor;
  return minimum*magnitude*10;
}

export function snapPoint(point: Point, endpoints: Point[], tolerance: number, gridStep=DRAWING_GRID_MM): Point {
  const closest = endpoints.filter(end => Math.hypot(end.x-point.x, end.y-point.y) <= tolerance)
    .sort((a,b) => Math.hypot(a.x-point.x,a.y-point.y)-Math.hypot(b.x-point.x,b.y-point.y))[0];
  if(closest) return closest;
  const grid={x:Math.round(point.x/gridStep)*gridStep,y:Math.round(point.y/gridStep)*gridStep};
  return Math.hypot(grid.x-point.x,grid.y-point.y)<=tolerance?grid:{x:Math.round(point.x),y:Math.round(point.y)};
}

export function nextPoint(start: Point, target: Point, orthogonal: boolean): Point {
  if (!orthogonal) return target;
  return Math.abs(target.x-start.x) >= Math.abs(target.y-start.y) ? {x:target.x,y:start.y} : {x:start.x,y:target.y};
}

export function normalizeOutline(raw: Point[], allowDiagonal=false): Point[] {
  const points=raw.length>1 && same(raw[0],raw.at(-1)!) ? raw.slice(0,-1) : [...raw];
  if(points.length<(allowDiagonal?3:4) || points.length>40) throw new Error('每栋房屋须由 3–40 个顶点组成闭合轮廓。');
  if(points.some(point=>!point || !Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y))) throw new Error('顶点坐标须为整数毫米。');
  for(let i=0;i<points.length;i++) {
    const a=points[i],b=points[(i+1)%points.length];
    if(same(a,b)) throw new Error('轮廓含零长度线段。');
    if(!allowDiagonal && a.x!==b.x && a.y!==b.y) throw new Error('斜边房屋暂不能自动排布，请修正为水平或垂直线段。');
  }
  const clean=points.filter((point,i)=>{
    const before=points[(i+points.length-1)%points.length],after=points[(i+1)%points.length];
    return !((before.x===point.x && point.x===after.x) || (before.y===point.y && point.y===after.y));
  });
  if(clean.length<(allowDiagonal?3:4)) throw new Error('轮廓须包含足够的有效边。');
  const xs=clean.map(point=>point.x),ys=clean.map(point=>point.y);
  const width=Math.max(...xs)-Math.min(...xs),height=Math.max(...ys)-Math.min(...ys);
  if(width<400 || width>100000 || height<400 || height>100000) throw new Error('每栋房屋的东西和南北总尺寸须为 0.4–100 m。');
  const area=clean.reduce((sum,point,i)=>{const next=clean[(i+1)%clean.length];return sum+point.x*next.y-next.x*point.y;},0);
  if(area===0) throw new Error('轮廓面积须大于零。');
  const crosses=(a:Point,b:Point,c:Point,d:Point)=>{
    const turn=(u:Point,v:Point,w:Point)=>(v.x-u.x)*(w.y-u.y)-(v.y-u.y)*(w.x-u.x);
    const ab1=turn(a,b,c),ab2=turn(a,b,d),cd1=turn(c,d,a),cd2=turn(c,d,b);
    if(ab1===0 && ab2===0) return Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x))<=Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x)) && Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y))<=Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y));
    return ab1*ab2<=0 && cd1*cd2<=0;
  };
  for(let i=0;i<clean.length;i++) for(let j=i+1;j<clean.length;j++) {
    if(j===i+1 || (i===0 && j===clean.length-1)) continue;
    const a=clean[i],b=clean[(i+1)%clean.length],c=clean[j],d=clean[(j+1)%clean.length];
    if(crosses(a,b,c,d)) throw new Error('单栋房屋轮廓不能自交或重复经过顶点。');
  }
  return clean;
}

export function changeSegmentLength(points: Point[], index: number, length: number): Point[] {
  if(!Number.isSafeInteger(length) || length<=0 || length>100000) throw new Error('线段长度须为 1–100000 mm 的整数。');
  const start=points[index],end=points[(index+1)%points.length];
  if(!start || !end) throw new Error('请选择有效线段。');
  const axis=start.y===end.y?'x':start.x===end.x?'y':null;
  if(!axis) {
    const current=Math.hypot(end.x-start.x,end.y-start.y);
    const updated=points.map((point,i)=>i===(index+1)%points.length?{x:Math.round(start.x+(end.x-start.x)*length/current),y:Math.round(start.y+(end.y-start.y)*length/current)}:point);
    normalizeOutline(updated,true);
    return updated;
  }
  const previous=end[axis],next=start[axis]+Math.sign(previous-start[axis])*length;
  const updated=points.map(point=>point[axis]===previous?{...point,[axis]:next}:point);
  normalizeOutline(updated,true);
  return updated;
}

export function straightenSegment(points:Point[],index:number,axis:'x'|'y'):Point[] {
  const start=points[index],end=points[(index+1)%points.length];
  if(!start || !end) throw new Error('请选择有效线段。');
  const updated=points.map((point,i)=>i===(index+1)%points.length?{...point,[axis]:start[axis]}:point);
  normalizeOutline(updated,true);
  return updated;
}

export function moveOutlineVertex(points:Point[],index:number,target:Point):Point[] {
  const current=points[index];
  if(!current) throw new Error('请选择有效顶点。');
  const x=Math.round(target.x),y=Math.round(target.y);
  const updated=points.map(point=>({x:point.x===current.x?x:point.x,y:point.y===current.y?y:point.y}));
  const diagonal=points.some((point,i)=>{const next=points[(i+1)%points.length];return point.x!==next.x && point.y!==next.y;});
  normalizeOutline(updated,diagonal);
  return updated;
}

export function moveOutline(points:Point[],dx:number,dy:number):Point[] {
  return points.map(point=>({x:point.x+Math.round(dx),y:point.y+Math.round(dy)}));
}

export type CardinalGap={direction:'west'|'east'|'north'|'south';house:number;from:Point;to:Point;distance:number};

export function cardinalHouseGaps(outlines:Point[][],selected:number):CardinalGap[] {
  const chosen=outlines[selected];
  if(!chosen) return [];
  const edges=(points:Point[])=>points.map((start,index)=>[start,points[(index+1)%points.length]] as const);
  const nearest=new Map<CardinalGap['direction'],CardinalGap>();
  const record=(gap:CardinalGap)=>{
    const old=nearest.get(gap.direction);
    if(!old || gap.distance<old.distance) nearest.set(gap.direction,gap);
  };
  for(let house=0;house<outlines.length;house++) {
    if(house===selected) continue;
    for(const [a,b] of edges(chosen)) for(const [c,d] of edges(outlines[house])) {
      if(a.x===b.x && c.x===d.x) {
        const low=Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y));
        const high=Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y));
        if(low>high || a.x===c.x) continue;
        const y=(low+high)/2,direction=c.x>a.x?'east':'west';
        record({direction,house,from:{x:a.x,y},to:{x:c.x,y},distance:Math.abs(c.x-a.x)});
      }
      if(a.y===b.y && c.y===d.y) {
        const low=Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x));
        const high=Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x));
        if(low>high || a.y===c.y) continue;
        const x=(low+high)/2,direction=c.y>a.y?'south':'north';
        record({direction,house,from:{x,y:a.y},to:{x,y:c.y},distance:Math.abs(c.y-a.y)});
      }
    }
  }
  return [...nearest.values()];
}
