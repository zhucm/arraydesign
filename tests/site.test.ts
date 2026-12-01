import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDimensionDrawing, drawingCoordinates, type DimensionDrawing } from '../src/domain/dimensionDrawing.ts';
import { reconstructSketchRegions, shapeOutline, sketchPlacements } from '../src/domain/sketch.ts';
import { designFromDrawings, housesOf, evaluateHouse, siteTotals, siteCollisions, worldPoint } from '../src/domain/site.ts';
import { defaultDesign, validateDesign, serializeDesign, parseDesign, encodeDesign, decodeDesign } from '../src/domain/design.ts';
import { savedDesignName, saveLocalDesign, readSavedDesigns } from '../src/domain/savedDesigns.ts';

function rectangle(length:number,width:number):DimensionDrawing {
  return {...shapeOutline('rectangle'),dimensions:[{id:'x-0-1',axis:'x',from:0,to:1,side:'start',value:length},{id:'y-0-1',axis:'y',from:0,to:1,side:'start',value:width}]};
}
function twoHouses() {return designFromDrawings([{drawing:rectangle(12000,8000),x:0,y:0},{drawing:rectangle(10000,6000),x:0,y:12000}]);}

test('同一方案中的两栋房屋独立按最小柱边距和整数柱距排布，汇总为实际数量之和',()=>{
  const design=twoHouses(),houses=housesOf(design),site=houses.map(house=>evaluateHouse(house,790));
  assert.equal(design.version,2);
  assert.equal(houses.length,2);
  assert.deepEqual(houses.map(house=>[house.x,house.y]),[[6000,4000],[5000,15000]]);
  for(const item of site) {
    assert.deepEqual(item.errors,[]);
    const {xPosts,yPosts}=item.layout!;
    assert.ok(xPosts.roofInsetStart>=100 && xPosts.roofInsetEnd>=100);
    assert.equal(xPosts.roofInsetStart,xPosts.roofInsetEnd);
    assert.ok(Number.isInteger(xPosts.spacing) && Number.isInteger(yPosts.spacing));
    assert.ok(xPosts.spacing<=3700 && yPosts.spacing<=4000);
  }
  const total=siteTotals(site);
  assert.equal(total.installed,site[0].stats.installed+site[1].stats.installed);
  assert.equal(total.kw,total.installed*790/1000);
  assert.equal(total.posts,site[0].layout!.posts.length+site[1].layout!.posts.length);
  assert.deepEqual(siteCollisions(site,790),[]);
});

test('隐藏组件和改变一栋房屋的柱边距不改变另一栋，名称使用总安装数',()=>{
  const design=twoHouses(),houses=housesOf(design),original=evaluateHouse(houses[1],790);
  const a=evaluateHouse(houses[0],790);
  houses[0].hiddenSlots=[a.layout!.slots[0].id];
  houses[0].settings={...houses[0].settings,minRoofInsetWest:400};
  const site=houses.map(house=>evaluateHouse(house,790));
  assert.deepEqual(site[1],original);
  assert.equal(site[0].stats.hidden,1);
  assert.equal(site[0].layout!.xPosts.positions[0],-6000+400);
  assert.ok(savedDesignName(design).includes(`-${siteTotals(site).installed}块-790W`));
});

test('矩形与真实 L 形可以共存，旋转各自屋面和屋脊且不跨房屋共柱',()=>{
  const l=buildDimensionDrawing(shapeOutline('se',[173,889,1179],[151,349,1112]),[
    {axis:'x',x:531,y:98,value:10900,confidence:95},{axis:'x',x:1034,y:98,value:4400,confidence:95},
    {axis:'y',x:91,y:632,value:14600,confidence:95},{axis:'y',x:1223,y:255,value:3000,confidence:95},
  ]);
  const design=designFromDrawings([{drawing:l,x:0,y:0},{drawing:rectangle(9000,14500),x:22000,y:0}]);
  design.houses![1].angle=90;
  const site=housesOf(design).map(house=>evaluateHouse(house,790));
  assert.equal(site[0].layout!.roofPoints!.length,6);
  assert.equal(site[1].layout!.roofPoints,null);
  assert.deepEqual(siteCollisions(site,790),[]);
  const house=design.houses![1];
  const rotated=worldPoint(house,{x:-4500,y:0});
  assert.ok(Math.abs(rotated.x-house.x)<1e-7);
  assert.equal(rotated.y,house.y-4500);
});

test('多栋房屋完整保存、导入、分享和本地恢复，旧单栋方案仍使用原格式',async()=>{
  const design=twoHouses();design.ownerName='谢宗成';
  design.houses![1].angle=90;
  design.houses![0].grid.northRows=1;
  design.houses![1].settings.arrayLeftInset=-400;
  design.houses![1].grid={cols:8,rows:3,mode:'manual',northRows:1};
  design.houses![1].hiddenSlots=['south:0:0'];
  const valid=validateDesign(design);
  assert.deepEqual(parseDesign(serializeDesign(design)),valid);
  const token=await encodeDesign(design);assert.ok(token.startsWith('2.'));
  assert.deepEqual(await decodeDesign(token),valid);
  const store=new Map<string,string>(),storage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value);}};
  const saved=saveLocalDesign(storage,design);
  assert.deepEqual(readSavedDesigns(storage)[0].design,valid);
  const updated=saveLocalDesign(storage,design,saved.items[0].id);assert.equal(updated.items.length,1);assert.equal(updated.updated,true);
  const old=defaultDesign();assert.equal(housesOf(old).length,1);assert.equal(validateDesign(old).version,1);
  assert.ok((await encodeDesign(old)).startsWith('1.'));
  assert.deepEqual(await decodeDesign(await encodeDesign(old)),old);
});

test('房屋间真实标注用于定位，不将间距数字分配给屋面尺寸；无间距时保留空值',()=>{
  const hints=[shapeOutline('rectangle',[200,600],[100,300]),shapeOutline('rectangle',[200,600],[500,700])];
  const regions=hints.map(hint=>({hint,bounds:{left:hint.xLevels[0],right:hint.xLevels.at(-1)!,top:hint.yLevels[0],bottom:hint.yLevels.at(-1)!}}));
  const numbers=[
    {axis:'x' as const,x:400,y:70,value:12000,confidence:95},{axis:'y' as const,x:160,y:200,value:8000,confidence:95},
    {axis:'x' as const,x:400,y:470,value:10000,confidence:95},{axis:'y' as const,x:160,y:600,value:6000,confidence:95},
  ];
  const noGap=reconstructSketchRegions(numbers,900,800,regions);
  assert.deepEqual(sketchPlacements(noGap),[{x:0,y:0},{x:0,y:null}]);
  const marked=reconstructSketchRegions([...numbers,{axis:'y',x:150,y:400,value:2000,confidence:95}],900,800,regions);
  assert.deepEqual(sketchPlacements(marked),[{x:0,y:0},{x:0,y:10000}]);
  assert.deepEqual(marked.regions!.map(region=>region.texts.length),[2,2]);
  assert.equal(drawingCoordinates(marked.regions![0].drawing).y.at(-1),8000);
});

test('屋面及安装组件相互重叠时提示，隐藏重叠位置的组件后不再提示组件碰撞',()=>{
  const design=twoHouses(),houses=housesOf(design);
  houses[1].x=houses[0].x;houses[1].y=houses[0].y;
  assert.match(siteCollisions(houses.map(house=>evaluateHouse(house,790)),790).join(''),/屋面重叠/);
  houses[1].y=houses[0].y+8000;
  assert.match(siteCollisions(houses.map(house=>evaluateHouse(house,790)),790).join(''),/组件重叠/);
  houses[1].hiddenSlots=evaluateHouse(houses[1],790).layout!.slots.map(slot=>slot.id);
  assert.deepEqual(siteCollisions(houses.map(house=>evaluateHouse(house,790)),790),[]);
});

test('多房屋导入拒绝重复标识、非法位置和损坏的第二栋参数',()=>{
  const data=twoHouses();
  assert.throws(()=>validateDesign({...data,houses:[data.houses![0],data.houses![0]]}),/标识重复/);
  assert.throws(()=>validateDesign({...data,houses:[data.houses![0],{...data.houses![1],x:NaN}]}),/位置/);
  assert.throws(()=>validateDesign({...data,houses:[data.houses![0],{...data.houses![1],settings:{...data.houses![1].settings,length:0}}]}),/参数/);
  assert.throws(()=>designFromDrawings([{drawing:rectangle(12000,8000),x:0,y:NaN}]),/相对位置/);
});
