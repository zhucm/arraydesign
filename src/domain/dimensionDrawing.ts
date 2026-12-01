export interface Point { x: number; y: number }
export interface DrawingOutline { points: Point[]; xLevels: number[]; yLevels: number[] }
export interface Dimension {
  id: string; axis: 'x' | 'y'; from: number; to: number;
  side: 'start' | 'end'; value: number | null; confidence?: number;
}
export interface DimensionDrawing extends DrawingOutline { dimensions: Dimension[] }
export interface DimensionText { axis: 'x' | 'y'; x: number; y: number; value: number; confidence: number; width?:number; height?:number }
export interface PixelLine { axis: 'x' | 'y'; at: number; from: number; to: number }

function levels(values: number[]) {
  const result: number[] = [];
  for (const value of [...values].sort((a, b) => a-b)) {
    if (!result.length || value-result.at(-1)! > 3) result.push(value);
  }
  return result;
}

export function drawingLines(mask: Uint8Array, width: number, height: number): PixelLine[] {
  const lines: PixelLine[] = [];
  const minimum = Math.max(20, Math.min(width, height)*0.07);
  for (const axis of ['x', 'y'] as const) {
    const across = axis === 'x' ? width : height;
    const scans = axis === 'x' ? height : width;
    for (let at=0; at<scans; at++) {
      let from = -1;
      for (let along=0; along<=across; along++) {
        const on = along<across && mask[axis === 'x' ? at*width+along : along*width+at];
        if (on && from<0) from=along;
        if (!on && from>=0) {
          if (along-from>=minimum) {
            const previous = lines.find(line => line.axis===axis && Math.abs(line.at-at)<=3 && Math.abs(line.from-from)<=3 && Math.abs(line.to-along)<=3);
            if (!previous) lines.push({ axis, at, from, to: along-1 });
          }
          from=-1;
        }
      }
    }
  }
  return lines;
}

export function detectDrawingOutlines(lines: PixelLine[]): DrawingOutline[] {
  const xs = levels(lines.filter(line => line.axis==='y').map(line => line.at));
  const ys = levels(lines.filter(line => line.axis==='x').map(line => line.at));
  if (xs.length<2 || ys.length<2 || xs.length>40 || ys.length>40) throw new Error('未找到清晰的矩形或 L 形闭合轮廓。');
  const xGrid = [xs[0]-10, ...xs, xs.at(-1)!+10];
  const yGrid = [ys[0]-10, ...ys, ys.at(-1)!+10];
  const columns = xGrid.length-1;
  const rows = yGrid.length-1;
  const outside = new Uint8Array(columns*rows);
  const covered = (axis: 'x' | 'y', at: number, from: number, to: number) => lines.some(line => line.axis===axis && Math.abs(line.at-at)<=3 && line.from<=from+3 && line.to>=to-3);
  const queue = [0];
  outside[0]=1;
  for (let head=0; head<queue.length; head++) {
    const index=queue[head], x=index%columns, y=Math.floor(index/columns);
    const neighbours = [
      { x: x-1, y, blocked: covered('y', xGrid[x], yGrid[y], yGrid[y+1]) },
      { x: x+1, y, blocked: covered('y', xGrid[x+1], yGrid[y], yGrid[y+1]) },
      { x, y: y-1, blocked: covered('x', yGrid[y], xGrid[x], xGrid[x+1]) },
      { x, y: y+1, blocked: covered('x', yGrid[y+1], xGrid[x], xGrid[x+1]) },
    ];
    for (const next of neighbours) {
      if (next.x<0 || next.x>=columns || next.y<0 || next.y>=rows || next.blocked) continue;
      const target=next.y*columns+next.x;
      if (!outside[target]) { outside[target]=1; queue.push(target); }
    }
  }
  const inside = (x: number, y: number) => x>=0 && x<columns && y>=0 && y<rows && !outside[y*columns+x];
  const edges = new Map<string, Point>();
  const key = (point: Point) => `${point.x},${point.y}`;
  const add = (a: Point, b: Point) => edges.set(key(a), b);
  for (let y=0; y<rows; y++) for (let x=0; x<columns; x++) {
    if (!inside(x,y)) continue;
    const left=xGrid[x], right=xGrid[x+1], top=yGrid[y], bottom=yGrid[y+1];
    if (!inside(x,y-1)) add({x:left,y:top}, {x:right,y:top});
    if (!inside(x+1,y)) add({x:right,y:top}, {x:right,y:bottom});
    if (!inside(x,y+1)) add({x:right,y:bottom}, {x:left,y:bottom});
    if (!inside(x-1,y)) add({x:left,y:bottom}, {x:left,y:top});
  }
  const rings: Point[][]=[];
  while (edges.size) {
    const start=edges.keys().next().value!;
    let current=start;
    const ring: Point[]=[];
    do {
      const [x,y]=current.split(',').map(Number);
      ring.push({x,y});
      const next=edges.get(current);
      edges.delete(current);
      if (!next) break;
      current=key(next);
    } while (current!==start && ring.length<500);
    if (current===start) rings.push(ring);
  }
  const area = (ring: Point[]) => Math.abs(ring.reduce((sum, point, i) => {
    const next=ring[(i+1)%ring.length];
    return sum+point.x*next.y-next.x*point.y;
  },0));
  if (!rings.length) throw new Error('轮廓未闭合，请使用线条清晰、边界完整的尺寸图。');
  const outlines=rings.sort((a,b) => area(b)-area(a)).map(ring=>{
    const points=ring.filter((point,i) => {
      const before=ring[(i+ring.length-1)%ring.length], after=ring[(i+1)%ring.length];
      return !((before.x===point.x && after.x===point.x) || (before.y===point.y && after.y===point.y));
    });
    return { points, xLevels: levels(points.map(point => point.x)), yLevels: levels(points.map(point => point.y)) };
  }).filter(outline=>{
    const width=outline.xLevels.at(-1)!-outline.xLevels[0],height=outline.yLevels.at(-1)!-outline.yLevels[0];
    return (outline.points.length===4 || outline.points.length===6) && width>=Math.max(12,(xs.at(-1)!-xs[0])*.08) && height>=Math.max(12,(ys.at(-1)!-ys[0])*.08);
  });
  if (!outlines.length) throw new Error('当前支持矩形和 L 形轮廓，请裁剪掉其它图形后重试。');
  const contains=(outer:DrawingOutline,point:Point)=>{
    let inside=false;
    for(let i=0,j=outer.points.length-1;i<outer.points.length;j=i++) {
      const a=outer.points[i],b=outer.points[j];
      if((a.y>point.y)!==(b.y>point.y) && point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
    }
    return inside;
  };
  return outlines.filter((outline,index)=>!outlines.slice(0,index).some(outer=>outline.points.every(point=>contains(outer,point))));
}

export function detectDrawingOutline(lines: PixelLine[]): DrawingOutline {
  return detectDrawingOutlines(lines)[0];
}

export function buildDimensionDrawing(outline: DrawingOutline, texts: DimensionText[]): DimensionDrawing {
  const matches: (Dimension & { score: number })[]=[];
  const points=outline.points;
  for (const text of texts) {
    const coordinates=text.axis==='x' ? outline.xLevels : outline.yLevels;
    let best: Dimension & { score: number } | undefined;
    for (let from=0; from<coordinates.length-1; from++) for (let to=from+1; to<coordinates.length; to++) {
      const center=(coordinates[from]+coordinates[to])/2;
      const along=text.axis==='x' ? text.x : text.y;
      const centerError=Math.abs(along-center)/(coordinates[to]-coordinates[from]);
      if (centerError>0.35) continue;
      for (let i=0; i<points.length; i++) {
        const a=points[i], b=points[(i+1)%points.length];
        const parallel=text.axis==='x' ? a.y===b.y : a.x===b.x;
        const start=text.axis==='x' ? Math.min(a.x,b.x) : Math.min(a.y,b.y);
        const end=text.axis==='x' ? Math.max(a.x,b.x) : Math.max(a.y,b.y);
        if (!parallel || start>coordinates[from]+3 || end<coordinates[to]-3) continue;
        const across=text.axis==='x' ? text.y : text.x;
        const edge=text.axis==='x' ? a.y : a.x;
        const crossLevels=text.axis==='x' ? outline.yLevels : outline.xLevels;
        const distance=Math.abs(across-edge)/(crossLevels.at(-1)!-crossLevels[0]);
        if (distance>0.3) continue;
        const score=centerError+distance*0.25;
        if (!best || score<best.score) best={ id:'', axis:text.axis, from,to,side:across<(crossLevels[0]+crossLevels.at(-1)!)/2 ? 'start':'end', value:text.value,confidence:text.confidence,score };
      }
    }
    if (best) matches.push(best);
  }
  const dimensions: Dimension[]=[];
  for (const axis of ['x','y'] as const) {
    const coordinates=axis==='x' ? outline.xLevels : outline.yLevels;
    const parent=coordinates.map((_,i) => i);
    const root = (index: number): number => parent[index]===index ? index : root(parent[index]);
    const add = (dimension: Dimension) => {
      parent[root(dimension.to)]=root(dimension.from);
      dimensions.push({ ...dimension, id:`${axis}-${dimension.from}-${dimension.to}` });
    };
    let candidates=matches.filter(match => match.axis===axis).sort((a,b) => a.score-b.score || (b.confidence ?? 0)-(a.confidence ?? 0));
    if(coordinates.length===3) {
      const total=candidates.find(match=>match.from===0 && match.to===2);
      const first=candidates.find(match=>match.from===0 && match.to===1);
      const last=candidates.find(match=>match.from===1 && match.to===2);
      if(total && first && last && total.value!==null && first.value!==null && last.value!==null && total.value!==first.value+last.value && Math.min(first.confidence??0,last.confidence??0)>=(total.confidence??0)) {
        candidates=candidates.filter(match=>match!==total);
      }
    }
    for (const candidate of candidates) if (root(candidate.from)!==root(candidate.to)) {
      const {score,...dimension}=candidate;
      add(dimension);
    }
    for (let to=1; to<coordinates.length; to++) if (root(0)!==root(to)) add({ id:'',axis,from:0,to,side:'start',value:null });
  }
  return { ...outline, dimensions };
}

export function drawingCoordinates(drawing: DimensionDrawing) {
  const errors: string[]=[];
  const solve = (axis: 'x' | 'y') => {
    const result: (number|null)[]=(axis==='x' ? drawing.xLevels : drawing.yLevels).map(() => null);
    result[0]=0;
    const dimensions=drawing.dimensions.filter(dimension => dimension.axis===axis);
    for (let pass=0; pass<result.length; pass++) for (const dimension of dimensions) {
      const value=dimension.value;
      if (value===null || !Number.isFinite(value) || value<=0 || value>1000000) continue;
      const from=result[dimension.from], to=result[dimension.to];
      if (from!==null && to===null) result[dimension.to]=from+value;
      if (to!==null && from===null) result[dimension.from]=to-value;
    }
    if (result.some(value => value===null)) errors.push(`请补充${axis==='x'?'东西':'南北'}方向缺失的尺寸。`);
    if (result.some((value,i) => i>0 && value!==null && result[i-1]!==null && value<=result[i-1]!)) errors.push(`${axis==='x'?'东西':'南北'}尺寸不一致，请检查总长及分段尺寸。`);
    return result;
  };
  const x=solve('x'), y=solve('y');
  return { x,y,errors,complete:errors.length===0 };
}
