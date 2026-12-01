import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingCoordinates, detectDrawingOutlines, type DimensionText, type PixelLine } from '../src/domain/dimensionDrawing.ts';
import { reconstructSketch, reconstructSketchRegions, reshapeSketch, shapeOutline, dimensionDescription, positionDimensions } from '../src/domain/sketch.ts';
import { separateSketchBounds } from '../src/domain/dimensionRecognition.ts';
import { roofFromDrawing } from '../src/domain/roof.ts';

const texts:DimensionText[]=[
  {axis:'x',x:531,y:98,value:10900,confidence:96},
  {axis:'x',x:1034,y:105,value:4400,confidence:95},
  {axis:'y',x:91,y:632,value:14600,confidence:94},
  {axis:'y',x:1223,y:255,value:3000,confidence:93},
];

test('右侧手写数字略向屋内偏移时仍归入南北尺寸',()=>{
  const [text]=positionDimensions([{axis:'x',x:639,y:882,value:10500,confidence:94}],{left:152,right:696,top:739,bottom:1130});
  assert.equal(text.axis,'y');
});

test('两栋前后房屋分别识别轮廓与尺寸，不合成为 L 形或相加总长',()=>{
  const rectangles=[shapeOutline('rectangle',[200,400],[100,260]),shapeOutline('rectangle',[200,400],[450,610])];
  const lines:PixelLine[]=rectangles.flatMap(outline=>outline.points.map((a,index)=>{
    const b=outline.points[(index+1)%4];
    return a.y===b.y?{axis:'x' as const,at:a.y,from:Math.min(a.x,b.x),to:Math.max(a.x,b.x)}:{axis:'y' as const,at:a.x,from:Math.min(a.y,b.y),to:Math.max(a.y,b.y)};
  }));
  const outlines=detectDrawingOutlines(lines);
  assert.equal(outlines.length,2);
  const numbers:DimensionText[]=[
    {axis:'x',x:300,y:70,value:12000,confidence:95},{axis:'x',x:160,y:180,value:8000,confidence:95},
    {axis:'x',x:300,y:420,value:10000,confidence:95},{axis:'x',x:160,y:530,value:6000,confidence:95},
  ];
  const result=reconstructSketchRegions(numbers,600,700,outlines.map(hint=>({hint,bounds:{left:hint.xLevels[0],right:hint.xLevels.at(-1)!,top:hint.yLevels[0],bottom:hint.yLevels.at(-1)!}})));
  assert.equal(result.regions?.length,2);
  assert.deepEqual(result.regions?.map(region=>region.shape),['rectangle','rectangle']);
  assert.deepEqual(result.regions?.map(region=>roofFromDrawing(region.drawing)),[{length:12,width:8,roof:undefined},{length:10,width:6,roof:undefined}]);
  assert.deepEqual(result.regions?.map(region=>region.texts.length),[2,2]);
});

test('独立矩形的短断线不影响区域分离，缺失数字不借用另一栋尺寸',()=>{
  const width=600,height=700,mask=new Uint8Array(width*height);
  for(const [top,bottom] of [[100,260],[450,610]]) {
    for(let x=200;x<=400;x++) {mask[top*width+x]=1;mask[bottom*width+x]=1;}
    for(let y=top+5;y<=bottom;y++) {mask[y*width+200]=1;mask[y*width+400]=1;}
  }
  const regions=separateSketchBounds(mask,width,height,[]);
  assert.equal(regions.length,2);
  const result=reconstructSketchRegions([
    {axis:'x',x:300,y:70,value:12000,confidence:95},{axis:'x',x:160,y:180,value:8000,confidence:95},
    {axis:'x',x:300,y:420,value:12000,confidence:95},
  ],width,height,regions.map(bounds=>({bounds})));
  assert.equal(drawingCoordinates(result.regions![0].drawing).complete,true);
  assert.equal(drawingCoordinates(result.regions![1].drawing).complete,false);
  assert.equal(result.regions![1].texts.length,1);
});

test('左右独立房屋的相同数字分别保留，矩形与 L 形不会互相改变',()=>{
  const hints=[shapeOutline('rectangle',[100,350],[150,550]),shapeOutline('se',[600,800,1000],[150,300,550])];
  const numbers:DimensionText[]=[
    {axis:'x',x:225,y:110,value:8000,confidence:95},{axis:'y',x:60,y:350,value:10000,confidence:95},
    {axis:'x',x:700,y:110,value:8000,confidence:95},{axis:'x',x:900,y:110,value:4000,confidence:95},
    {axis:'y',x:560,y:350,value:10000,confidence:95},{axis:'y',x:1040,y:225,value:3000,confidence:95},
  ];
  const result=reconstructSketchRegions(numbers,1100,700,hints.map(hint=>({hint,bounds:{left:hint.xLevels[0],right:hint.xLevels.at(-1)!,top:hint.yLevels[0],bottom:hint.yLevels.at(-1)!}})));
  assert.deepEqual(result.regions?.map(region=>region.shape),['rectangle','se']);
  assert.deepEqual(result.regions?.map(region=>drawingCoordinates(region.drawing).x.at(-1)),[8000,12000]);
  assert.deepEqual(result.regions?.map(region=>region.texts.filter(text=>text.value===8000).length),[1,1]);
});

test('L 形凹口内的另一栋独立矩形不因外接范围重叠而丢失',()=>{
  const shapes=[shapeOutline('se',[100,300,600],[100,250,600]),shapeOutline('rectangle',[400,550],[350,500])];
  const lines:PixelLine[]=shapes.flatMap(shape=>shape.points.map((a,index)=>{
    const b=shape.points[(index+1)%shape.points.length];
    return a.y===b.y?{axis:'x' as const,at:a.y,from:Math.min(a.x,b.x),to:Math.max(a.x,b.x)}:{axis:'y' as const,at:a.x,from:Math.min(a.y,b.y),to:Math.max(a.y,b.y)};
  }));
  assert.deepEqual(detectDrawingOutlines(lines).map(outline=>outline.points.length),[6,4]);
  const result=reconstructSketchRegions([
    {axis:'x',x:475,y:325,value:5000,confidence:95},{axis:'y',x:575,y:425,value:4000,confidence:95},
  ],700,700,shapes.map(hint=>({hint,bounds:{left:hint.xLevels[0],right:hint.xLevels.at(-1)!,top:hint.yLevels[0],bottom:hint.yLevels.at(-1)!}})));
  assert.equal(result.regions![0].texts.length,0);
  assert.deepEqual(roofFromDrawing(result.regions![1].drawing),{length:5,width:4,roof:undefined});
});

test('不提供任何线段或闭合轮廓，仅按数字和位置恢复 L 形及真实尺寸',()=>{
  const result=reconstructSketch(texts,1276,1183);
  assert.equal(result.shape,'se');
  assert.equal(result.needsConfirmation,true);
  assert.deepEqual(drawingCoordinates(result.drawing).x,[0,10900,15300]);
  assert.deepEqual(drawingCoordinates(result.drawing).y,[0,3000,14600]);
  assert.deepEqual(roofFromDrawing(result.drawing).roof,{kind:'l',cutCorner:'se',cutWidthMm:4400,cutHeightMm:11600});
});

test('标注位置轻微歪斜仍按同一尺寸链关联，真实长度只取数字',()=>{
  const result=reconstructSketch(texts.map((text,index)=>({...text,x:text.x+[30,-25,5,0][index],y:text.y+[5,25,-20,12][index]})),1276,1183);
  assert.equal(result.shape,'se');
  assert.equal(drawingCoordinates(result.drawing).x.at(-1),15300);
  assert.equal(drawingCoordinates(result.drawing).y.at(-1),14600);
});

test('左右侧横写的尺寸按标注位置归为南北尺寸，无需竖排文字',()=>{
  const result=reconstructSketch([
    {axis:'x',x:450,y:60,value:12000,confidence:95},
    {axis:'x',x:65,y:350,value:8000,confidence:94},
  ],900,700,undefined,{left:200,right:750,top:170,bottom:600});
  assert.equal(result.shape,'rectangle');
  assert.deepEqual(roofFromDrawing(result.drawing),{length:12,width:8,roof:undefined});
});

test('无法确定缺口方向时不默认确认，缺失数字保留空值而非按比例估算',()=>{
  const result=reconstructSketch(texts.slice(0,2),1276,1183);
  assert.equal(result.shape,null);
  assert.equal(result.needsConfirmation,true);
  assert.equal(drawingCoordinates(result.drawing).complete,false);
  assert.ok(result.drawing.dimensions.some(dimension=>dimension.value===null));
  assert.equal(result.texts.length,2);
});

test('数字完整但无法区分缺口方向时仍要求选择形状，不把示意图当成确认结果',()=>{
  const raw:DimensionText[]=[
    {axis:'x',x:280,y:60,value:6000,confidence:95},{axis:'x',x:640,y:70,value:4000,confidence:95},
    {axis:'y',x:70,y:270,value:3000,confidence:95},{axis:'y',x:65,y:600,value:5000,confidence:95},
  ];
  const result=reconstructSketch(raw,900,800);
  assert.equal(result.shape,null);
  assert.equal(result.needsConfirmation,true);
  assert.equal(drawingCoordinates(result.drawing).complete,true);
  const confirmedShape=reshapeSketch(result.drawing,'ne',result.texts,900,800);
  assert.equal(roofFromDrawing(confirmedShape).roof?.cutCorner,'ne');
});

test('所有四向缺口可修正，修改方向保留已知数字，切换矩形保留总长宽',()=>{
  const original=reconstructSketch(texts,1276,1183);
  for(const shape of ['nw','ne','sw','se'] as const) {
    const result=reshapeSketch(original.drawing,shape,texts,1276,1183);
    assert.equal(roofFromDrawing(result).roof?.cutCorner,shape);
    assert.deepEqual(result.dimensions,original.drawing.dimensions);
  }
  const rectangle=reshapeSketch(original.drawing,'rectangle',texts,1276,1183);
  assert.equal(rectangle.points.length,4);
  assert.equal(roofFromDrawing(rectangle).length,15.3);
  assert.equal(roofFromDrawing(rectangle).width,14.6);
  const restored=reshapeSketch(rectangle,'se',texts,1276,1183);
  assert.equal(roofFromDrawing(restored).roof?.cutWidthMm,4400);
});

test('低置信度数字仍保留供手动分配，不能自动补成完整尺寸',()=>{
  const raw=texts.map(text=>({...text,confidence:10}));
  const result=reconstructSketch(raw,1276,1183);
  assert.equal(result.texts.length,4);
  assert.equal(result.needsConfirmation,true);
  assert.equal(drawingCoordinates(result.drawing).complete,false);
});

test('清晰轮廓仍可辅助精确关联，字段说明明确区分总长和分段',()=>{
  const outline=shapeOutline('se',[173,889,1179],[151,349,1112]);
  const result=reconstructSketch(texts,1276,1183,outline);
  assert.equal(result.shape,'se');
  assert.equal(drawingCoordinates(result.drawing).x.at(-1),15300);
  assert.deepEqual(Object.fromEntries(result.drawing.dimensions.map(dimension=>[dimension.id,dimensionDescription(result.drawing,dimension)])),{'x-0-1':'西侧段长','x-1-2':'东侧段长','y-0-2':'南北总宽','y-0-1':'北侧段长'});
});
