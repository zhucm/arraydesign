import { buildDimensionDrawing, drawingCoordinates, type Dimension, type DimensionDrawing, type DimensionText, type DrawingOutline } from './dimensionDrawing';

export type SketchShape='rectangle'|'nw'|'ne'|'sw'|'se';
export interface SketchRecognition {
  drawing: DimensionDrawing;
  texts: DimensionText[];
  shape: SketchShape|null;
  needsConfirmation: boolean;
  width: number;
  height: number;
  regions?: SketchRecognition[];
  bounds?: SketchBounds;
  spacing?: {from:number;to:number;axis:'x'|'y';value:number}[];
}
export interface SketchBounds { left:number; right:number; top:number; bottom:number }

export function reconstructSketchRegions(texts:DimensionText[], width:number, height:number, regions:{bounds:SketchBounds;hint?:DrawingOutline}[]):SketchRecognition {
  const sorted=[...regions].sort((a,b)=>a.bounds.top-b.bounds.top || a.bounds.left-b.bounds.left);
  const groups=sorted.map(()=>[] as DimensionText[]);
  const spacing:NonNullable<SketchRecognition['spacing']>=[];
  for(const text of texts) {
    let gap=false;
    for(let i=0;i<sorted.length && !gap;i++) for(let j=0;j<sorted.length && !gap;j++) {
      if(i===j || text.confidence<70) continue;
      const a=sorted[i].bounds,b=sorted[j].bounds;
      if(a.right<b.left && text.x>a.right && text.x<b.left && (text.y<Math.min(a.top,b.top) || text.y>Math.max(a.bottom,b.bottom))) {spacing.push({from:i,to:j,axis:'x',value:text.value});gap=true;}
      else if(a.bottom<b.top && text.y>a.bottom && text.y<b.top && (text.x<Math.min(a.left,b.left) || text.x>Math.max(a.right,b.right))) {spacing.push({from:i,to:j,axis:'y',value:text.value});gap=true;}
    }
    if(gap) continue;
    const scores=sorted.map(({bounds,hint})=>{
      if(hint && hint.points.length===6) {
        let inside=false,distance=Infinity;
        for(let i=0,j=hint.points.length-1;i<hint.points.length;j=i++) {
          const a=hint.points[i],b=hint.points[j],dx=b.x-a.x,dy=b.y-a.y;
          const t=Math.max(0,Math.min(1,((text.x-a.x)*dx+(text.y-a.y)*dy)/(dx*dx+dy*dy)));
          distance=Math.min(distance,(text.x-a.x-t*dx)**2+(text.y-a.y-t*dy)**2);
          if((a.y>text.y)!==(b.y>text.y) && text.x<(b.x-a.x)*(text.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
        }
        return inside?0:distance;
      }
      const dx=Math.max(bounds.left-text.x,0,text.x-bounds.right),dy=Math.max(bounds.top-text.y,0,text.y-bounds.bottom);
      return dx*dx+dy*dy;
    });
    const nearest=scores.indexOf(Math.min(...scores)),bounds=sorted[nearest]?.bounds;
    if(bounds) groups[nearest].push(Math.sqrt(scores[nearest])>Math.max(bounds.right-bounds.left,bounds.bottom-bounds.top)*.35?{...text,confidence:0}:text);
  }
  const results=sorted.map(({bounds,hint},index)=>({...reconstructSketch(groups[index],width,height,hint,bounds),bounds}));
  const unambiguous=spacing.filter(gap=>!spacing.some(other=>other.from===gap.from && other.to===gap.to && other.axis===gap.axis && other.value!==gap.value));
  return results.length?{...results[0],regions:results,spacing:unambiguous}:reconstructSketch(texts,width,height);
}

export function sketchPlacements(result:SketchRecognition) {
  const regions=result.regions??[result],origin=regions[0].bounds;
  const positions=regions.map((region,index)=>({x:index===0 || origin && region.bounds && Math.abs(region.bounds.left-origin.left)<=3?0:null as number|null,y:index===0 || origin && region.bounds && Math.abs(region.bounds.top-origin.top)<=3?0:null as number|null}));
  for(let pass=0;pass<regions.length;pass++) for(const gap of result.spacing??[]) {
    const coordinates=drawingCoordinates(regions[gap.from].drawing);
    const size=(gap.axis==='x'?coordinates.x:coordinates.y).at(-1);
    if(!coordinates.complete || size==null) continue;
    const from=positions[gap.from][gap.axis],to=positions[gap.to][gap.axis];
    if(from!==null && to===null) positions[gap.to][gap.axis]=from+size+gap.value;
    else if(from===null && to!==null) positions[gap.from][gap.axis]=to-size-gap.value;
  }
  return positions;
}

export function outlineShape(outline: DrawingOutline): SketchShape {
  if(outline.points.length===4) return 'rectangle';
  const left=outline.xLevels[0],right=outline.xLevels.at(-1)!,top=outline.yLevels[0],bottom=outline.yLevels.at(-1)!;
  const corners=[['nw',left,top],['ne',right,top],['sw',left,bottom],['se',right,bottom]] as const;
  return corners.find(([,x,y])=>!outline.points.some(point=>point.x===x && point.y===y))?.[0] ?? 'se';
}

export function shapeOutline(shape:SketchShape, xs=[0,50,100], ys=[0,50,100]): DrawingOutline {
  const left=xs[0],right=xs.at(-1)!,top=ys[0],bottom=ys.at(-1)!;
  const x=xs[1],y=ys[1];
  const coordinates=shape==='rectangle'?[[left,top],[right,top],[right,bottom],[left,bottom]]:
    shape==='nw'?[[x,top],[right,top],[right,bottom],[left,bottom],[left,y],[x,y]]:
    shape==='ne'?[[left,top],[x,top],[x,y],[right,y],[right,bottom],[left,bottom]]:
    shape==='sw'?[[left,top],[right,top],[right,bottom],[x,bottom],[x,y],[left,y]]:
    [[left,top],[right,top],[right,y],[x,y],[x,bottom],[left,bottom]];
  return {points:coordinates.map(([x,y])=>({x,y})),xLevels:shape==='rectangle'?[left,right]:xs,yLevels:shape==='rectangle'?[top,bottom]:ys};
}

export function positionDimensions(texts:DimensionText[], bounds:SketchBounds): DimensionText[] {
  const height=bounds.bottom-bounds.top,width=bounds.right-bounds.left;
  return texts.map(text=>{
    // 标在左右侧的数字可以横着写，不能只用文字朝向判断尺寸轴线。
    const beside=text.x<bounds.left+width*.2 || text.x>bounds.right-width*.2;
    const withinHeight=text.y>bounds.top-height*.08 && text.y<bounds.bottom+height*.08;
    const aboveOrBelow=text.y<bounds.top-height*.02 || text.y>bounds.bottom+height*.02;
    return {...text,axis:aboveOrBelow?'x':beside && withinHeight?'y':text.axis};
  });
}

interface AxisPlan { total:number|null; first:number|null; confidence?:number; corner?:SketchShape }

function axisPlan(texts:DimensionText[], axis:'x'|'y', width:number, height:number): AxisPlan {
  const along=(text:DimensionText)=>axis==='x'?text.x:text.y;
  const cross=(text:DimensionText)=>axis==='x'?text.y:text.x;
  const candidates:DimensionText[]=[];
  for(const text of texts.filter(text=>text.axis===axis && text.confidence>=25).sort((a,b)=>b.confidence-a.confidence)) {
    if(!candidates.some(previous=>Math.hypot(text.x-previous.x,text.y-previous.y)<18)) candidates.push(text);
  }
  if(!candidates.length) return {total:null,first:null};
  if(candidates.length===1) return {total:candidates[0].value,first:null,confidence:candidates[0].confidence};
  const tolerance=Math.max(12,(axis==='x'?height:width)*.08);
  const bands:DimensionText[][]=[];
  for(const text of candidates) {
    const band=bands.find(band=>Math.abs(cross(band[0])-cross(text))<tolerance);
    if(band) band.push(text);else bands.push([text]);
  }
  const pair=bands.filter(band=>band.length===2).sort((a,b)=>Math.abs(along(b[0])-along(b[1]))-Math.abs(along(a[0])-along(a[1])))[0];
  if(pair) {
    const [first,last]=[...pair].sort((a,b)=>along(a)-along(b));
    return {total:first.value+last.value,first:first.value,confidence:Math.min(first.confidence,last.confidence)};
  }
  if(bands.some(band=>band.length>2)) return {total:null,first:null};
  const [total,...rest]=[...candidates].sort((a,b)=>b.value-a.value);
  const partial=rest.find(text=>text.value<total.value);
  if(!partial) return {total:total.value,first:null,confidence:total.confidence};
  const atStart=along(partial)<along(total);
  const corner:SketchShape=axis==='y'?
    `${atStart?'s':'n'}${partial.x<total.x?'w':'e'}` as SketchShape:
    `${partial.y<total.y?'n':'s'}${atStart?'e':'w'}` as SketchShape;
  return {total:total.value,first:atStart?partial.value:total.value-partial.value,confidence:Math.min(total.confidence,partial.confidence),corner};
}

function plannedDrawing(shape:SketchShape, x:AxisPlan, y:AxisPlan): DimensionDrawing {
  const outline=shapeOutline(shape);
  const dimensions:Dimension[]=[];
  for(const axis of ['x','y'] as const) {
    const plan=axis==='x'?x:y,last=shape==='rectangle'?1:2;
    dimensions.push({id:`${axis}-0-${last}`,axis,from:0,to:last,side:'start',value:plan.total,confidence:plan.confidence});
    if(last===2) dimensions.push({id:`${axis}-0-1`,axis,from:0,to:1,side:'start',value:plan.first,confidence:plan.confidence});
  }
  return {...outline,dimensions};
}

export function reconstructSketch(texts:DimensionText[], width:number, height:number, hint?:DrawingOutline, bounds?:SketchBounds): SketchRecognition {
  const positioned=positionDimensions(texts,bounds ?? (hint?{left:hint.xLevels[0],right:hint.xLevels.at(-1)!,top:hint.yLevels[0],bottom:hint.yLevels.at(-1)!}:{left:width*.2,right:width*.8,top:height*.2,bottom:height*.8}));
  if(hint) {
    const drawing=buildDimensionDrawing(hint,positioned.filter(text=>text.confidence>=50));
    return {drawing,texts:positioned,shape:outlineShape(hint),needsConfirmation:!drawingCoordinates(drawing).complete || positioned.some(text=>text.confidence<70),width,height};
  }
  const x=axisPlan(positioned,'x',width,height),y=axisPlan(positioned,'y',width,height);
  const evidence=[x.corner,y.corner].filter((corner):corner is SketchShape=>!!corner);
  const shape=evidence.length && evidence.every(corner=>corner===evidence[0])?evidence[0]:(x.first!==null || y.first!==null || !positioned.length)?null:'rectangle';
  return {drawing:plannedDrawing(shape ?? 'se',x,y),texts:positioned,shape,needsConfirmation:true,width,height};
}

export function reshapeSketch(drawing:DimensionDrawing, shape:SketchShape, texts:DimensionText[], width:number, height:number): DimensionDrawing {
  if(drawing.xLevels.length===3 && shape!=='rectangle') return {...shapeOutline(shape,drawing.xLevels,drawing.yLevels),dimensions:drawing.dimensions.map(dimension=>({...dimension}))};
  const coordinates=drawingCoordinates(drawing);
  const x=axisPlan(texts,'x',width,height),y=axisPlan(texts,'y',width,height);
  const totalX=coordinates.x.at(-1),totalY=coordinates.y.at(-1);
  if(totalX!==null && totalX!==undefined && totalX>0) x.total=totalX;
  if(totalY!==null && totalY!==undefined && totalY>0) y.total=totalY;
  return plannedDrawing(shape,x,y);
}

export function dimensionDescription(drawing:DimensionDrawing, dimension:Dimension) {
  const last=(dimension.axis==='x'?drawing.xLevels:drawing.yLevels).length-1;
  if(dimension.from===0 && dimension.to===last) return dimension.axis==='x'?'东西总长':'南北总宽';
  if(dimension.axis==='x') return dimension.from===0?'西侧段长':'东侧段长';
  return dimension.from===0?'北侧段长':'南侧段长';
}

export function dimensionTextLocation(text:DimensionText,width:number,height:number) {
  const column=text.x<width/3?0:text.x>width*2/3?2:1,row=text.y<height/3?0:text.y>height*2/3?2:1;
  return [['左上','上方','右上'],['左侧','中间','右侧'],['左下','下方','右下']][row][column];
}
