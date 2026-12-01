import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDimensionDrawing, type DimensionDrawing, type DrawingOutline } from '../src/domain/dimensionDrawing.ts';
import { orientationControls } from '../src/domain/orientation.ts';
import { designFromDrawing, defaultDesign, encodeDesign, decodeDesign, parseDesign, serializeDesign, validateDesign } from '../src/domain/design.ts';
import { createLayout, initialCounts, capacity } from '../src/domain/layout.ts';
import { MODULES, POST_SIZE, projectedHeight } from '../src/domain/modules.ts';
import { notchInsetDirections, notchInsets, roofRects, roofPoints, roofFromDrawing, slotOnRoof, validateRoof, type RoofShape } from '../src/domain/roof.ts';
import { savedDesignName, saveLocalDesign, readSavedDesigns } from '../src/domain/savedDesigns.ts';

const outline:DrawingOutline={points:[{x:173,y:151},{x:1179,y:151},{x:1179,y:349},{x:889,y:349},{x:889,y:1112},{x:173,y:1112}],xLevels:[173,889,1179],yLevels:[151,349,1112]};
const drawing=buildDimensionDrawing(outline,[
  {axis:'x',x:531,y:98,value:10900,confidence:96},
  {axis:'x',x:1034,y:98,value:4400,confidence:95},
  {axis:'y',x:91,y:632,value:14600,confidence:94},
  {axis:'y',x:1223,y:255,value:3000,confidence:93},
]);
const spec=MODULES.find(item=>item.power===790)!;

test('识别样图以真实 L 形新建方案，默认朝向、功率和自动排布',()=>{
  const design=designFromDrawing(drawing);
  assert.equal(design.settings.length,15.3);
  assert.equal(design.settings.width,14.6);
  assert.deepEqual(design.roof,{kind:'l',cutCorner:'se',cutWidthMm:4400,cutHeightMm:11600});
  assert.equal(design.angle,0);
  assert.equal(design.modulePower,790);
  assert.equal(design.grid.mode,'auto');
  const layout=createLayout(design.settings,spec,design.grid.cols,design.grid.rows,undefined,design.roof);
  assert.equal(layout.roofPoints?.length,6);
  assert.deepEqual(layout.geometryErrors,[]);
  assert.equal(layout.xPosts.error,null);
  assert.equal(layout.yPosts.error,null);
  assert.equal(layout.slots.length,76);
  assert.ok(layout.slots.length<design.grid.cols*design.grid.rows);
  assert.ok(layout.posts.length>0);
  assert.equal(savedDesignName(design),`晶澳-业主-${layout.slots.length}块-790W`);
});

test('四个凹口方向均允许有支撑的悬挑，柱体完整在屋面，分段柱距及共柱满足约束',()=>{
  const settings={...defaultDesign().settings,length:15.3,width:14.6};
  for(const cutCorner of ['nw','ne','sw','se'] as const) {
    const roof:RoofShape={kind:'l',cutCorner,cutWidthMm:4400,cutHeightMm:11600};
    const counts=initialCounts(settings,spec,roof);
    const layout=createLayout(settings,spec,counts.cols,counts.rows,undefined,roof);
    assert.deepEqual(layout.geometryErrors,[],cutCorner);
    const {cut}=roofRects(settings,roof);
    assert.ok(layout.slots.some(slot=>slot.x+spec.width>cut.left+1e-6 && slot.x<cut.right-1e-6 && slot.y+layout.panelHeight>cut.top+1e-6 && slot.y<cut.bottom-1e-6),`${cutCorner} 未允许凹口悬挑`);
    const {main,wing}=roofRects(settings,roof);
    for(const slot of layout.slots) {
      const mainSupported=cutCorner.endsWith('w')?slot.x>=main.left+settings.minRoofInsetWest-settings.maxEdgeX-1e-6:slot.x+spec.width<=main.right-settings.minRoofInsetEast+settings.maxEdgeX+1e-6;
      const wingSupported=cutCorner.startsWith('n')?slot.y>=wing.top+settings.minRoofInsetNorth-settings.maxEdgeY-1e-6:slot.y+layout.panelHeight<=wing.bottom-settings.minRoofInsetSouth+settings.maxEdgeY+1e-6;
      assert.ok(mainSupported||wingSupported,`${cutCorner} 悬挑超出柱中心上限`);
    }
    for(const post of layout.posts) {
      assert.ok(post.x-POST_SIZE/2>=-settings.length*500-1e-6 && post.x+POST_SIZE/2<=settings.length*500+1e-6);
      assert.ok(post.y-POST_SIZE/2>=-settings.width*500-1e-6 && post.y+POST_SIZE/2<=settings.width*500+1e-6);
      assert.ok(!(post.x+POST_SIZE/2>cut.left+1e-6 && post.x-POST_SIZE/2<cut.right-1e-6 && post.y+POST_SIZE/2>cut.top+1e-6 && post.y-POST_SIZE/2<cut.bottom-1e-6));
    }
    assert.equal(new Set(layout.posts.map(p=>`${p.x.toFixed(5)},${p.y.toFixed(5)}`)).size,layout.posts.length);
    assert.ok(layout.postGroups.reduce((sum,g)=>sum+g.xs.length*g.ys.length,0)>layout.posts.length);
    for(const group of layout.postGroups) for(const [values,limit] of [[group.xs,settings.maxSpacingX],[group.ys,settings.maxSpacingY]] as const) for(let i=1;i<values.length;i++) {
      assert.ok(Number.isInteger(values[i]-values[i-1]));
      assert.ok(values[i]-values[i-1]>=POST_SIZE && values[i]-values[i-1]<=limit);
    }
    for(let i=0;i<layout.posts.length;i++) for(let j=i+1;j<layout.posts.length;j++) assert.ok(Math.abs(layout.posts[i].x-layout.posts[j].x)>=POST_SIZE-1e-6 || Math.abs(layout.posts[i].y-layout.posts[j].y)>=POST_SIZE-1e-6);
  }
});

test('L 形 JSON、分享保留轮廓、朝向、手动屋脊、位置和空置，旧矩形兼容',async()=>{
  const design=designFromDrawing(drawing);
  design.angle=90;
  design.grid={...design.grid,mode:'manual',northRows:2};
  design.settings.arrayLeftInset=-500;
  const layout=createLayout(design.settings,spec,design.grid.cols,design.grid.rows,2,design.roof);
  design.hiddenSlots=[layout.slots[0].id];
  assert.deepEqual(parseDesign(serializeDesign(design)),validateDesign(design));
  assert.deepEqual(await decodeDesign(await encodeDesign(design)),validateDesign(design));
  assert.deepEqual(await decodeDesign(await encodeDesign(defaultDesign())),defaultDesign());
  assert.equal(capacity(layout.slots,new Set(design.hiddenSlots),790).installed,layout.slots.length-1);
  const store=new Map<string,string>();
  const storage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value);}};
  saveLocalDesign(storage,design);
  assert.deepEqual(readSavedDesigns(storage)[0].design,validateDesign(design));
});

test('缺失尺寸、无效凹口和越界房屋不能用于新建，非法隐藏位置不能导入',()=>{
  assert.throws(()=>roofFromDrawing(buildDimensionDrawing(outline,[])),/补齐/);
  assert.throws(()=>validateRoof({kind:'l',cutCorner:'se',cutWidthMm:15300,cutHeightMm:100},15.3,14.6),/凹口/);
  const invalid=structuredClone(drawing);invalid.dimensions[0].value=200000;
  assert.throws(()=>designFromDrawing(invalid),/范围/);
  const design=designFromDrawing(drawing);
  const layout=createLayout(design.settings,spec,design.grid.cols,design.grid.rows,undefined,design.roof);
  const rect=createLayout(design.settings,spec,design.grid.cols,design.grid.rows);
  const eligible=new Set(layout.slots.map(p=>p.id));
  design.hiddenSlots=[rect.slots.find(p=>!eligible.has(p.id))!.id];
  assert.throws(()=>validateDesign(design),/可排布/);
});

test('凹口悬挑以柱中心测量，四向临界值可安装，超出 1 mm 即剔除，独立退距生效',()=>{
  const settings={...defaultDesign().settings,length:15.3,width:14.6,minRoofInsetWest:300,minRoofInsetEast:400,minRoofInsetNorth:500,minRoofInsetSouth:600,maxEdgeX:1500,maxEdgeY:2000};
  const panelHeight=projectedHeight(spec);
  for(const cutCorner of ['nw','ne','sw','se'] as const) {
    const roof:RoofShape={kind:'l',cutCorner,cutWidthMm:4400,cutHeightMm:11600};
    const {main,wing}=roofRects(settings,roof);
    const west=cutCorner.endsWith('w'),north=cutCorner.startsWith('n');
    const xLimit=west?main.left+settings.minRoofInsetWest-settings.maxEdgeX:main.right-settings.minRoofInsetEast+settings.maxEdgeX;
    const yLimit=north?wing.top+settings.minRoofInsetNorth-settings.maxEdgeY:wing.bottom-settings.minRoofInsetSouth+settings.maxEdgeY;
    const slot={id:'test',side:'north' as const,row:0,col:0,x:west?xLimit:xLimit-spec.width,y:north?yLimit-100-panelHeight:yLimit+100};
    assert.equal(slotOnRoof(slot,spec.width,panelHeight,settings,roof),true);
    assert.equal(slotOnRoof({...slot,x:slot.x+(west?-1:1)},spec.width,panelHeight,settings,roof),false);
    const vertical={...slot,x:west?xLimit-100-spec.width:xLimit+100,y:north?yLimit:yLimit-panelHeight};
    assert.equal(slotOnRoof(vertical,spec.width,panelHeight,settings,roof),true);
    assert.equal(slotOnRoof({...vertical,y:vertical.y+(north?-1:1)},spec.width,panelHeight,settings,roof),false);
  }
});

test('旧 L 形自动行列与修正规则不匹配时保留原行列并转为手动，仍可导入',()=>{
  const design=designFromDrawing(drawing);
  design.grid.rows=6;
  const restored=validateDesign(design);
  assert.equal(restored.grid.rows,6);
  assert.equal(restored.grid.mode,'manual');
});

test('手动偏移超限保留参考分区柱网，狭小分区不伪造柱位',()=>{
  const design=designFromDrawing(drawing);
  const original=createLayout(design.settings,spec,design.grid.cols,design.grid.rows,undefined,design.roof);
  const shifted=createLayout({...design.settings,arrayLeftInset:4000},spec,design.grid.cols,design.grid.rows,undefined,design.roof);
  assert.ok(shifted.geometryErrors.length>0);
  assert.ok(shifted.posts.length>0);
  assert.deepEqual(shifted.posts,original.posts);
  for(const arrayLeftInset of [-10000,10000]) assert.deepEqual(createLayout({...design.settings,arrayLeftInset},spec,design.grid.cols,design.grid.rows,undefined,design.roof).posts,original.posts);
  const tight=createLayout({...design.settings,minRoofInsetWest:10900},spec,design.grid.cols,design.grid.rows,undefined,design.roof);
  assert.ok(tight.geometryErrors.length>0);
  assert.equal(tight.posts.length,0);
  assert.equal(roofPoints(design.settings,design.roof!).length,6);
});

test('当前旋转方案的东侧凹口南柱可退距 100，主体南退距保留 500，阵列北边距 103 可排三排',()=>{
  const settings={...defaultDesign().settings,length:14.6,width:15.3,minRoofInsetWest:500,minRoofInsetEast:500,arrayLeftInset:103,arrayBottomInset:-1127};
  const roof:RoofShape={kind:'l',cutCorner:'ne',cutWidthMm:11600,cutHeightMm:4400};
  const before=createLayout(settings,spec,11,7,3,roof);
  assert.equal(before.slots.filter(slot=>slot.row===0).length,2);
  const after=createLayout(settings,spec,11,7,3,{...roof,notchInsetX:100});
  assert.equal(after.slots.filter(slot=>slot.row===0).length,3);
  assert.deepEqual(after.geometryErrors,[]);
  assert.equal(after.postGroups[0].xs.at(-1),-4400);
  assert.equal(after.postGroups[0].xs[0],-6800);
  assert.equal(after.postGroups[1].xs.at(-1),6800);
  assert.equal(settings.minRoofInsetEast,500);
  assert.equal(after.arrayLeftInset,103);
  assert.equal(after.posts.length,before.posts.length);
});

test('四种凹口内侧边距独立覆盖并参与布柱，外侧退距和柱体范围保持',()=>{
  const settings={...defaultDesign().settings,length:15.3,width:14.6,minRoofInsetWest:500,minRoofInsetEast:500,minRoofInsetNorth:500,minRoofInsetSouth:500};
  for(const cutCorner of ['nw','ne','sw','se'] as const) {
    const roof:RoofShape={kind:'l',cutCorner,cutWidthMm:4400,cutHeightMm:11600,notchInsetX:100,notchInsetY:200};
    const counts=initialCounts(settings,spec,roof);
    const layout=createLayout(settings,spec,counts.cols,counts.rows,undefined,roof);
    const {main,wing,cut}=roofRects(settings,roof);
    const west=cutCorner.endsWith('w'),north=cutCorner.startsWith('n');
    const mainXs=layout.postGroups[0].xs,wingYs=layout.postGroups[1].ys;
    assert.equal(west?mainXs[0]-main.left:main.right-mainXs.at(-1)!,100);
    assert.equal(north?wingYs[0]-wing.top:wing.bottom-wingYs.at(-1)!,200);
    assert.equal(west?main.right-mainXs.at(-1)!:mainXs[0]-main.left,500);
    for(const post of layout.posts) assert.ok(!(post.x+100>cut.left+1e-6 && post.x-100<cut.right-1e-6 && post.y+100>cut.top+1e-6 && post.y-100<cut.bottom-1e-6));
  }
});

test('凹口边距随旋转显示正确方位，旧方案继承原有边距，非法独立值被拒绝',()=>{
  const settings={...defaultDesign().settings,minRoofInsetEast:500,minRoofInsetNorth:600};
  const roof:RoofShape={kind:'l',cutCorner:'ne',cutWidthMm:3000,cutHeightMm:2000};
  assert.deepEqual(notchInsets(settings,roof),{x:500,y:600});
  assert.deepEqual([0,1,2,3].map(quarter=>notchInsetDirections(roof,quarter)),[{x:'东',y:'北'},{x:'南',y:'东'},{x:'西',y:'南'},{x:'北',y:'西'}]);
  for(const value of [99,10001,NaN,Infinity,null]) assert.throws(()=>validateRoof({...roof,notchInsetX:value},12,8),/凹口柱边距/);
  assert.deepEqual(validateRoof(roof,12,8),roof);
});

test('独立凹口边距随 JSON、分享和本地方案完整还原',async()=>{
  const design=designFromDrawing(drawing);
  design.roof={...design.roof!,notchInsetX:100,notchInsetY:350};
  design.grid={...initialCounts(design.settings,spec,design.roof),mode:'auto'};
  assert.deepEqual(parseDesign(serializeDesign(design)),design);
  assert.deepEqual(await decodeDesign(await encodeDesign(design)),design);
  const store=new Map<string,string>();
  const storage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value);}};
  saveLocalDesign(storage,design);
  assert.deepEqual(readSavedDesigns(storage)[0].design,design);
});

test('由四向 L 形尺寸轮廓生成凹口控件方位，四种旋转共 16 种组合均不固定方向',()=>{
  const fixtures=[
    {corner:'nw',points:[[4400,0],[15300,0],[15300,14600],[0,14600],[0,11600],[4400,11600]],directions:['西北','北东','东南','南西']},
    {corner:'ne',points:[[0,0],[10900,0],[10900,11600],[15300,11600],[15300,14600],[0,14600]],directions:['东北','南东','西南','北西']},
    {corner:'sw',points:[[0,0],[15300,0],[15300,14600],[4400,14600],[4400,3000],[0,3000]],directions:['西南','北西','东北','南东']},
    {corner:'se',points:[[0,0],[15300,0],[15300,3000],[10900,3000],[10900,14600],[0,14600]],directions:['东南','南西','西北','北东']},
  ];
  for(const fixture of fixtures) {
    const points=fixture.points.map(([x,y])=>({x,y}));
    const xLevels=[...new Set(points.map(p=>p.x))].sort((a,b)=>a-b);
    const yLevels=[...new Set(points.map(p=>p.y))].sort((a,b)=>a-b);
    const input:DimensionDrawing={points,xLevels,yLevels,dimensions:[]};
    for(const axis of ['x','y'] as const) for(const [to,value] of (axis==='x'?xLevels:yLevels).entries()) if(to>0) input.dimensions.push({id:`${axis}-${to}`,axis,from:0,to,value,side:'start'});
    const result=roofFromDrawing(input);
    assert.equal(result.roof?.cutCorner,fixture.corner);
    assert.equal(result.roof?.cutWidthMm,4400);
    assert.equal(result.roof?.cutHeightMm,11600);
    for(const [index,angle] of [0,90,180,270].entries()) {
      const actual=notchInsetDirections(result.roof!,orientationControls(angle).quarter);
      assert.equal(actual.x+actual.y,fixture.directions[index],`${fixture.corner} / ${angle}°`);
    }
  }
});

test('矩形尺寸识别结果不生成凹口参数，恢复默认方案也没有凹口',()=>{
  const rectangle:DimensionDrawing={points:[{x:0,y:0},{x:1200,y:0},{x:1200,y:800},{x:0,y:800}],xLevels:[0,1200],yLevels:[0,800],dimensions:[
    {id:'x',axis:'x',from:0,to:1,value:12000,side:'start'},
    {id:'y',axis:'y',from:0,to:1,value:8000,side:'start'},
  ]};
  assert.equal(roofFromDrawing(rectangle).roof,undefined);
  assert.equal(designFromDrawing(rectangle).roof,undefined);
  assert.equal(defaultDesign().roof,undefined);
});
