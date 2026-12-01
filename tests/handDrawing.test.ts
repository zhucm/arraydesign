import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardinalHouseGaps, changeSegmentLength, moveOutline, moveOutlineVertex, nextPoint, normalizeOutline, snapPoint, straightenSegment, visibleGridStep } from '../src/domain/handDrawing.ts';
import { designFromHandOutlines, evaluateHouse, housesOf } from '../src/domain/site.ts';
import { polygonRoofRects, polygonSlotOnRoof } from '../src/domain/roof.ts';
import { decodeDesign, encodeDesign, parseDesign, serializeDesign } from '../src/domain/design.ts';

const rectangle=(x:number,y:number,w:number,h:number)=>[
  {x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h},
];
const uShape=[{x:0,y:0},{x:12000,y:0},{x:12000,y:8000},{x:9000,y:8000},
  {x:9000,y:3000},{x:3000,y:3000},{x:3000,y:8000},{x:0,y:8000}];

test('端点吸附与默认正交约束使用毫米坐标',()=>{
  assert.deepEqual(snapPoint({x:1004,y:1998},[{x:1000,y:2000}],20),{x:1000,y:2000});
  assert.deepEqual(snapPoint({x:1989,y:3012},[],20,1000),{x:2000,y:3000});
  assert.deepEqual(snapPoint({x:1980,y:3040},[],20,1000),{x:1980,y:3040});
  assert.equal(visibleGridStep(100,40000,800),1000);
  assert.equal(visibleGridStep(100,40000,340),2000);
  assert.deepEqual(nextPoint({x:1000,y:2000},{x:4200,y:2100},true),{x:4200,y:2000});
  assert.deepEqual(nextPoint({x:1000,y:2000},{x:4200,y:2100},false),{x:4200,y:2100});
});

test('选择模式移动房屋或顶点后保持正交轮廓',()=>{
  assert.deepEqual(moveOutline(rectangle(0,0,12000,8000),1500,-500),rectangle(1500,-500,12000,8000));
  assert.deepEqual(moveOutlineVertex(rectangle(0,0,12000,8000),2,{x:15000,y:9000}),rectangle(0,0,15000,9000));
  assert.equal(normalizeOutline(moveOutlineVertex(uShape,3,{x:10000,y:9000})).length,8);
});

test('选中房屋分别取得四个正交方向的最近边距',()=>{
  const houses=[rectangle(0,0,12000,8000),rectangle(15000,2000,6000,5000),rectangle(30000,0,5000,5000),rectangle(-9000,1000,6000,5000),rectangle(2000,-6000,5000,3000),rectangle(2000,11000,5000,4000)];
  const gaps=cardinalHouseGaps(houses,0);
  assert.deepEqual(Object.fromEntries(gaps.map(gap=>[gap.direction,gap.distance])),{east:3000,west:3000,north:3000,south:3000});
  assert.ok(gaps.every(gap=>gap.from.x===gap.to.x || gap.from.y===gap.to.y));
  assert.deepEqual(cardinalHouseGaps([houses[0]],0),[]);
  assert.deepEqual(cardinalHouseGaps([rectangle(0,0,1000,1000),rectangle(2000,2000,1000,1000)],0),[]);
  assert.equal(cardinalHouseGaps([moveOutline(houses[0],-1000,0),houses[3]],0).find(gap=>gap.direction==='west')?.distance,2000);
});

test('修改线段长度会移动对应坐标层并保持矩形闭合',()=>{
  const changed=changeSegmentLength(rectangle(0,0,12000,8000),0,15000);
  assert.deepEqual(changed,rectangle(0,0,15000,8000));
  assert.equal(normalizeOutline(changed).length,4);
  assert.throws(()=>changeSegmentLength(changed,0,0),/线段长度/);
});

test('斜边、自交和尺寸不足的轮廓不能导入',()=>{
  const trapezoid=[{x:0,y:0},{x:12000,y:0},{x:10000,y:8000},{x:0,y:8000}];
  assert.deepEqual(normalizeOutline(trapezoid,true),trapezoid);
  assert.throws(()=>normalizeOutline(trapezoid),/斜边/);
  assert.throws(()=>designFromHandOutlines([rectangle(0,0,12000,8000),trapezoid]),/斜边/);
  assert.deepEqual(straightenSegment(trapezoid,1,'x'),rectangle(0,0,12000,8000));
  assert.equal(normalizeOutline(changeSegmentLength(trapezoid,1,10000),true).length,4);
  assert.throws(()=>normalizeOutline([{x:0,y:0},{x:10000,y:0},{x:10000,y:8000},{x:2000,y:8000},{x:2000,y:2000},{x:8000,y:2000},{x:8000,y:6000},{x:0,y:6000}]),/自交/);
  assert.throws(()=>normalizeOutline(rectangle(0,0,300,8000)),/0.4–100 m/);
});

test('多个独立闭合轮廓分别成为房屋，正交 U 形保留真实凹口并生成排布',()=>{
  const design=designFromHandOutlines([rectangle(1000,1000,12000,8000),uShape.map(point=>({x:point.x+17000,y:point.y+1000}))]);
  const houses=housesOf(design);
  assert.equal(houses.length,2);
  assert.deepEqual(houses.map(house=>house.name),['房屋 A','房屋 B']);
  assert.equal(houses[0].roof,undefined);
  assert.equal(houses[1].roof?.kind,'polygon');
  assert.equal(houses[1].x-houses[0].x,16000);
  if(houses[1].roof?.kind!=='polygon') throw new Error('预期多边形屋面');
  assert.deepEqual(polygonRoofRects(houses[1].settings,houses[1].roof).map(rect=>rect.right-rect.left),[12000,3000,3000]);
  const evaluated=evaluateHouse(houses[1],design.modulePower);
  assert.ok(evaluated.layout);
  assert.ok(evaluated.layout.slots.length>0);
  assert.deepEqual(evaluated.errors,[]);
  const regions=polygonRoofRects(houses[1].settings,houses[1].roof);
  assert.ok(evaluated.layout.posts.every(post=>regions.some(rect=>post.x-100>=rect.left && post.x+100<=rect.right && post.y-100>=rect.top && post.y+100<=rect.bottom)));
  for(const group of evaluated.layout.postGroups) {
    assert.ok(group.xs.every(Number.isInteger) && group.ys.every(Number.isInteger));
    assert.ok(group.xs.every((x,i)=>i===0 || x-group.xs[i-1]<=houses[1].settings.maxSpacingX));
    assert.ok(group.ys.every((y,i)=>i===0 || y-group.ys[i-1]<=houses[1].settings.maxSpacingY));
  }
  assert.equal(polygonSlotOnRoof({id:'test',row:0,col:0,side:'north',x:-500,y:2000},1000,1000,houses[1].settings,houses[1].roof),false);
});

test('手绘多边形方案可经 JSON 与分享链接还原',async()=>{
  const design=designFromHandOutlines([rectangle(0,0,12000,8000),uShape.map(point=>({x:point.x+17000,y:point.y}))]);
  assert.deepEqual(parseDesign(serializeDesign(design)).houses,design.houses);
  assert.deepEqual((await decodeDesign(await encodeDesign(design))).houses,design.houses);
});
