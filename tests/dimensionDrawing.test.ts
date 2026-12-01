import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDimensionDrawing, detectDrawingOutline, drawingCoordinates, drawingLines, type PixelLine } from '../src/domain/dimensionDrawing.ts';
import { shapeOutline } from '../src/domain/sketch.ts';

const lines: PixelLine[] = [
  {axis:'x',at:151,from:173,to:1179},
  {axis:'x',at:349,from:889,to:1179},
  {axis:'x',at:1112,from:173,to:889},
  {axis:'y',at:173,from:151,to:1112},
  {axis:'y',at:889,from:151,to:1112},
  {axis:'y',at:1179,from:151,to:349},
];

test('L 形外轮廓合并内部共边，忽略未闭合的十字光标', () => {
  const outline=detectDrawingOutline([...lines,
    {axis:'x',at:325,from:506,to:698}, {axis:'y',at:602,from:229,to:421},
  ]);
  assert.equal(outline.points.length,6);
  assert.deepEqual(outline.xLevels,[173,889,1179]);
  assert.deepEqual(outline.yLevels,[151,349,1112]);
});

test('按标注值还原样图尺寸，不使用像素比例估算', () => {
  const drawing=buildDimensionDrawing(detectDrawingOutline(lines),[
    {axis:'x',x:531,y:98,value:10900,confidence:96},
    {axis:'x',x:1034,y:98,value:4400,confidence:95},
    {axis:'y',x:91,y:632,value:14600,confidence:94},
    {axis:'y',x:1223,y:255,value:3000,confidence:93},
  ]);
  const coordinates=drawingCoordinates(drawing);
  assert.equal(coordinates.complete,true);
  assert.deepEqual(coordinates.x,[0,10900,15300]);
  assert.deepEqual(coordinates.y,[0,3000,14600]);
});

test('L 形手写分段 5.5＋4.5 与 3＋8 得到总长 10 米、总宽 11 米', () => {
  const drawing=buildDimensionDrawing(shapeOutline('ne',[75,158,250],[187,245,347]),[
    {axis:'x',x:116,y:170,value:5500,confidence:98},
    {axis:'x',x:204,y:230,value:4500,confidence:98},
    {axis:'y',x:160,y:216,value:3000,confidence:98},
    {axis:'y',x:265,y:296,value:8000,confidence:98},
  ]);
  assert.deepEqual(drawingCoordinates(drawing).x,[0,5500,10000]);
  assert.deepEqual(drawingCoordinates(drawing).y,[0,3000,11000]);
});

test('总宽 13 误读为 3 时采用高置信度的 7＋6 分段',()=>{
  const drawing=buildDimensionDrawing(shapeOutline('nw',[96,257,415],[70,177,321]),[
    {axis:'x',x:336,y:55,value:8000,confidence:99},
    {axis:'x',x:255,y:350,value:15000,confidence:96},
    {axis:'y',x:245,y:125,value:7000,confidence:99},
    {axis:'y',x:75,y:250,value:6000,confidence:99},
    {axis:'y',x:450,y:195,value:3000,confidence:83},
  ]);
  assert.deepEqual(drawingCoordinates(drawing).x,[0,7000,15000]);
  assert.deepEqual(drawingCoordinates(drawing).y,[0,7000,13000]);
});

test('缺失尺寸留空，补齐后可生成尺寸图，不一致的分段被拒绝', () => {
  const drawing=buildDimensionDrawing(detectDrawingOutline(lines),[]);
  assert.ok(drawing.dimensions.every(dimension=>dimension.value===null));
  assert.equal(drawingCoordinates(drawing).complete,false);
  for (const dimension of drawing.dimensions) dimension.value=dimension.axis==='x' ? (dimension.to===1?10900:15300) : (dimension.to===1?3000:14600);
  assert.equal(drawingCoordinates(drawing).complete,true);
  drawing.dimensions.find(dimension=>dimension.axis==='x' && dimension.to===2)!.value=1000;
  assert.match(drawingCoordinates(drawing).errors.join(' '),/尺寸不一致/);
});

test('矩形二值轮廓提取尺寸线，开放轮廓不伪造屋面', () => {
  const mask=new Uint8Array(120*100);
  for(let x=10;x<=110;x++) {mask[10*120+x]=1;mask[90*120+x]=1;}
  for(let y=10;y<=90;y++) {mask[y*120+10]=1;mask[y*120+110]=1;}
  const detected=drawingLines(mask,120,100);
  assert.equal(detectDrawingOutline(detected).points.length,4);
  assert.throws(()=>detectDrawingOutline(detected.filter(line=>!(line.axis==='x' && line.at===10))),/闭合/);
});
