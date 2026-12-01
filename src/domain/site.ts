import { defaultDesign, validateDesign, type DesignDocument, type HouseDesign } from './design';
import { createLayout, initialCounts, capacity, validateSettings, type Layout } from './layout';
import { MODULES } from './modules';
import { orientationControls } from './orientation';
import { polygonRoofRects, roofFromDrawing, roofRects, validateRoof, type RoofRect } from './roof';
import type { DimensionDrawing, Point } from './dimensionDrawing';
import { normalizeOutline } from './handDrawing';

export interface PositionedDrawing { drawing:DimensionDrawing; x:number; y:number }
export interface EvaluatedHouse { house:HouseDesign; layout:Layout|null; errors:string[]; stats:ReturnType<typeof capacity> }

export function housesOf(design:DesignDocument):HouseDesign[] {
  return design.houses??[{id:'house-a',name:'房屋 A',x:0,y:0,settings:design.settings,angle:design.angle,grid:design.grid,hiddenSlots:design.hiddenSlots,roof:design.roof}];
}

export function designFromDrawings(drawings:PositionedDrawing[]):DesignDocument {
  if(!drawings.length || drawings.length>20) throw new Error('请选择 1–20 栋房屋。');
  const base=defaultDesign(),spec=MODULES.find(item=>item.power===base.modulePower)!;
  const houses=drawings.map(({drawing,x,y},index)=>{
    if(!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('请补充各栋房屋的实际相对位置。');
    const dimensions=roofFromDrawing(drawing),settings={...base.settings,length:dimensions.length,width:dimensions.width};
    return {id:`house-${index+1}`,name:`房屋 ${String.fromCharCode(65+index)}`,x:x+dimensions.length*500,y:y+dimensions.width*500,settings,angle:0,grid:{...initialCounts(settings,spec,dimensions.roof),mode:'auto' as const},hiddenSlots:[],roof:dimensions.roof};
  });
  const first=houses[0];
  return validateDesign({...base,...first,version:houses.length>1?2:1,...(houses.length>1?{houses}:{})});
}

export function designFromHandOutlines(outlines:Point[][]):DesignDocument {
  if(!outlines.length || outlines.length>20) throw new Error('请绘制 1–20 栋闭合房屋。');
  const base=defaultDesign(),spec=MODULES.find(item=>item.power===base.modulePower)!;
  const normalized=outlines.map(points=>normalizeOutline(points));
  const origin={x:Math.min(...normalized[0].map(point=>point.x)),y:Math.min(...normalized[0].map(point=>point.y))};
  const houses=normalized.map((points,index)=>{
    const left=Math.min(...points.map(point=>point.x)),top=Math.min(...points.map(point=>point.y));
    const width=Math.max(...points.map(point=>point.x))-left,height=Math.max(...points.map(point=>point.y))-top;
    const settings={...base.settings,length:width/1000,width:height/1000};
    const local=points.map(point=>({x:point.x-left,y:point.y-top}));
    const roof=local.length===4?undefined:validateRoof({kind:'polygon',points:local},settings.length,settings.width);
    return {id:`house-${index+1}`,name:`房屋 ${String.fromCharCode(65+index)}`,x:left-origin.x+width/2,y:top-origin.y+height/2,settings,angle:0,grid:{...initialCounts(settings,spec,roof),mode:'auto' as const},hiddenSlots:[],roof};
  });
  const first=houses[0];
  return validateDesign({...base,...first,version:houses.length>1?2:1,...(houses.length>1?{houses}:{})});
}

export function evaluateHouse(house:HouseDesign,power:number):EvaluatedHouse {
  const spec=MODULES.find(item=>item.power===power)!;
  const errors=validateSettings(house.settings);
  try {validateRoof(house.roof,house.settings.length,house.settings.width);} catch(error) {errors.push((error as Error).message);}
  if(!Number.isFinite(house.angle) || house.angle < -180 || house.angle>180) errors.push('朝向角度请输入 -180° 至 180°。');
  if(!Number.isFinite(house.x) || !Number.isFinite(house.y)) errors.push('房屋位置无效。');
  if(errors.length) return {house,layout:null,errors,stats:{installed:0,hidden:0,kw:0}};
  const grid=house.grid.mode==='auto'?initialCounts(house.settings,spec,house.roof):house.grid;
  const layout=createLayout(house.settings,spec,grid.cols,grid.rows,house.grid.northRows,house.roof);
  const controls=orientationControls(house.angle);
  if(grid.cols<1 || grid.rows<2) errors.push('当前条件不足以生成双坡阵列，至少需要 1 列、2 行。');
  if(!house.roof) {
    if(layout.xPosts.error) errors.push(`${controls.horizontalCount==='cols'?'东西':'南北'}方向：${layout.xPosts.error}`);
    if(layout.yPosts.error) errors.push(`${controls.horizontalCount==='cols'?'南北':'东西'}方向：${layout.yPosts.error}`);
  }
  errors.push(...layout.geometryErrors.map(error=>error.replace(/[北东南西](?=侧)/g,side=>'北东南西'[('北东南西'.indexOf(side)+controls.quarter)%4])));
  const eligible=new Set(layout.slots.map(slot=>slot.id));
  const {northRows,...remainingGrid}=house.grid;
  const resolved={...house,grid:{...remainingGrid,...grid,...(northRows!==undefined && layout.northRows>0 && layout.southRows>0?{northRows:layout.northRows}:{})},hiddenSlots:house.hiddenSlots.filter(id=>eligible.has(id))};
  return {house:resolved,layout,errors,stats:capacity(layout.slots,new Set(resolved.hiddenSlots),power)};
}

export function siteTotals(houses:EvaluatedHouse[]) {
  return houses.reduce((total,item)=>({installed:total.installed+item.stats.installed,hidden:total.hidden+item.stats.hidden,kw:Math.round((total.kw+item.stats.kw)*1000)/1000,posts:total.posts+(item.layout?.posts.length??0),slots:total.slots+(item.layout?.slots.length??0)}),{installed:0,hidden:0,kw:0,posts:0,slots:0});
}

export function worldPoint(house:HouseDesign,point:Point):Point {
  const radians=house.angle*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians);
  return {x:house.x+point.x*c-point.y*s,y:house.y+point.x*s+point.y*c};
}

export function houseExtent(house:HouseDesign,layout:Layout|null) {
  const width=house.settings.length*1000,height=house.settings.width*1000;
  const left=Math.min(-width/2,layout?layout.arrayOffsetX-layout.arrayWidth/2:0),right=Math.max(width/2,layout?layout.arrayOffsetX+layout.arrayWidth/2:0);
  const top=Math.min(-height/2,layout?layout.arrayOffsetY-layout.arrayHeight/2:0),bottom=Math.max(height/2,layout?layout.arrayOffsetY+layout.arrayHeight/2:0);
  const points=[{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}].map(point=>worldPoint(house,point));
  return {left:Math.min(...points.map(point=>point.x)),right:Math.max(...points.map(point=>point.x)),top:Math.min(...points.map(point=>point.y)),bottom:Math.max(...points.map(point=>point.y))};
}

function polygon(house:HouseDesign,rect:RoofRect) {
  return [{x:rect.left,y:rect.top},{x:rect.right,y:rect.top},{x:rect.right,y:rect.bottom},{x:rect.left,y:rect.bottom}].map(point=>worldPoint(house,point));
}

function intersects(a:Point[],b:Point[]) {
  for(const points of [a,b]) for(let i=0;i<points.length;i++) {
    const next=points[(i+1)%points.length],normal={x:next.y-points[i].y,y:points[i].x-next.x};
    const project=(point:Point)=>point.x*normal.x+point.y*normal.y;
    const aa=a.map(project),bb=b.map(project);
    if(Math.max(...aa)<=Math.min(...bb)+1e-5 || Math.max(...bb)<=Math.min(...aa)+1e-5) return false;
  }
  return true;
}

export function siteCollisions(houses:EvaluatedHouse[],power:number):string[] {
  const errors:string[]=[],spec=MODULES.find(item=>item.power===power)!;
  const roofPolygons=(house:HouseDesign)=>{
    if(house.roof?.kind==='polygon') return polygonRoofRects(house.settings,house.roof).map(rect=>polygon(house,rect));
    if(house.roof?.kind==='l') {const {main,wing}=roofRects(house.settings,house.roof);return [polygon(house,main),polygon(house,wing)];}
    return [polygon(house,{left:-house.settings.length*500,right:house.settings.length*500,top:-house.settings.width*500,bottom:house.settings.width*500})];
  };
  for(let i=0;i<houses.length;i++) for(let j=i+1;j<houses.length;j++) {
    const a=houses[i],b=houses[j];
    if(!a.layout || !b.layout) continue;
    const aa=houseExtent(a.house,a.layout),bb=houseExtent(b.house,b.layout);
    if(aa.right<=bb.left || bb.right<=aa.left || aa.bottom<=bb.top || bb.bottom<=aa.top) continue;
    if(roofPolygons(a.house).some(pa=>roofPolygons(b.house).some(pb=>intersects(pa,pb)))) {errors.push(`${a.house.name}与${b.house.name}屋面重叠，请检查相对位置。`);continue;}
    const panels=(item:EvaluatedHouse)=>item.layout!.slots.filter(slot=>!item.house.hiddenSlots.includes(slot.id)).map(slot=>polygon(item.house,{left:slot.x,right:slot.x+spec.width,top:slot.y,bottom:slot.y+item.layout!.panelHeight}));
    const aPanels=panels(a),bPanels=panels(b);
    if(aPanels.some(pa=>bPanels.some(pb=>intersects(pa,pb)))) errors.push(`${a.house.name}与${b.house.name}组件重叠，请调整阵列边距或房屋位置。`);
  }
  return errors;
}
