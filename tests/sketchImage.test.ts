import test from 'node:test';
import assert from 'node:assert/strict';
import { bandDrawingOutline, connectedDrawingOutline, openDrawingOutline, pencilForeground, roughDrawingOutline, dimensionNumber } from '../src/domain/sketchImage.ts';
import { longStrokeRegions, separateSketchBounds, supportedSketchRegions } from '../src/domain/dimensionRecognition.ts';
import { outlineShape, reconstructSketchRegions, reconstructSketch, shapeOutline } from '../src/domain/sketch.ts';
import { drawingCoordinates, drawingLines } from '../src/domain/dimensionDrawing.ts';

test('方格纸上的内部交叉线不把上下两个矩形拆成三栋房屋',()=>{
  const width=530,height=452,mask=new Uint8Array(width*height);
  const line=(x1:number,y1:number,x2:number,y2:number)=>{
    const steps=Math.max(Math.abs(x2-x1),Math.abs(y2-y1));
    for(let step=0;step<=steps;step++) {
      const x=Math.round(x1+(x2-x1)*step/steps),y=Math.round(y1+(y2-y1)*step/steps);
      mask[y*width+x]=1;
    }
  };
  for(let x=20;x<width;x+=30) for(let y=0;y<height;y+=10) line(x,y,x,Math.min(y+3,height-1));
  for(let y=20;y<height;y+=30) for(let x=0;x<width;x+=10) line(x,y,Math.min(x+3,width-1),y);
  for(const [left,top,right,bottom] of [[165,75,418,200],[170,285,405,408]]) {
    line(left,top,right,top);line(right,top,right,bottom);line(right,bottom,left,bottom);line(left,bottom,left,top);
  }
  line(165,75,418,200);line(418,75,165,200);
  const regions=longStrokeRegions(drawingLines(mask,width,height),width,height);
  assert.equal(regions.length,2);
  assert.deepEqual(regions.map(region=>region.hint?.points.length),[4,4]);
  assert.ok(regions[0].bounds.bottom<regions[1].bounds.top);
});

test('草图的米制整数及小数统一换算毫米，毫米模式保持原标注值',()=>{
  assert.equal(dimensionNumber('12','m'),12000);
  assert.equal(dimensionNumber('7.8','m'),7800);
  assert.equal(dimensionNumber('10.5','m'),10500);
  assert.equal(dimensionNumber('7,8','m'),7800);
  assert.equal(dimensionNumber('0.4','m'),400);
  assert.equal(dimensionNumber('10900','mm'),10900);
  assert.equal(dimensionNumber('12,000','mm'),12000);
  for(const raw of ['','abc','0','12..3','-4']) assert.equal(dimensionNumber(raw,'m'),null);
});

test('有渐变阴影、倾斜边和未闭合拐角的两个矩形仍分别恢复，不伪造 L 形',()=>{
  const width=480,height=900,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=(y*width+x)*4,gray=90+x*.12+y*.04+16*Math.tanh((x-120-15*Math.sin(y/110))/20);
    data[i]=data[i+1]=data[i+2]=gray;data[i+3]=255;
  }
  const line=(x1:number,y1:number,x2:number,y2:number)=>{
    const steps=Math.max(Math.abs(x2-x1),Math.abs(y2-y1));
    for(let step=0;step<=steps;step++) {
      const x=Math.round(x1+(x2-x1)*step/steps),y=Math.round(y1+(y2-y1)*step/steps);
      for(let dy=0;dy<2;dy++) for(let dx=0;dx<2;dx++) {const i=((y+dy)*width+x+dx)*4;data[i]=data[i+1]=data[i+2]=data[i]-35;}
    }
  };
  line(110,245,340,225);line(340,225,340,390);line(340,390,100,400);line(100,400,100,255);
  line(110,540,355,515);line(355,525,350,705);line(350,705,100,715);line(100,703,100,545);
  const mask=pencilForeground({data,width,height}),bounds=separateSketchBounds(mask,width,height,[]);
  assert.equal(bounds.length,2);
  const regions=bounds.map(bounds=>({bounds,hint:roughDrawingOutline(mask,width,height,bounds)}));
  assert.ok(regions.every(region=>region.hint?.points.length===4));
  const result=reconstructSketchRegions([
    {axis:'x',x:220,y:430,value:dimensionNumber('12','m')!,confidence:95},{axis:'x',x:380,y:310,value:dimensionNumber('7.8','m')!,confidence:95},
    {axis:'x',x:220,y:740,value:dimensionNumber('12','m')!,confidence:95},{axis:'x',x:390,y:610,value:dimensionNumber('10.5','m')!,confidence:95},
  ],width,height,regions);
  assert.deepEqual(result.regions!.map(region=>region.shape),['rectangle','rectangle']);
  assert.deepEqual(result.regions!.map(region=>drawingCoordinates(region.drawing).x.at(-1)),[12000,12000]);
  assert.deepEqual(result.regions!.map(region=>drawingCoordinates(region.drawing).y.at(-1)),[7800,10500]);
});

test('照片无笔画时不从光照阴影产生房屋，未知形状保持未确认',()=>{
  const width=180,height=220,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {const i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=90+x*.4+y*.1;data[i+3]=255;}
  const mask=pencilForeground({data,width,height});
  assert.equal(mask.reduce((a,b)=>a+b,0),0);
  assert.deepEqual(separateSketchBounds(mask,width,height,[]),[]);
  assert.equal(reconstructSketch([],width,height).shape,null);
});

test('房屋之外的页眉数字不作为尺寸，低置信手写数字留空但保留候选',()=>{
  const hint=shapeOutline('rectangle',[160,536],[432,648]);
  const result=reconstructSketchRegions([
    {axis:'x',x:78,y:9,value:1000,confidence:90},
    {axis:'x',x:390,y:682,value:2000,confidence:41},
  ],810,1440,[{hint,bounds:{left:160,right:536,top:432,bottom:648}}]);
  assert.equal(result.shape,'rectangle');
  assert.equal(result.texts.length,2);
  assert.ok(result.drawing.dimensions.every(dimension=>dimension.value===null));
});

test('断线恢复仍保留真实 L 形凹口，不统一改成矩形',()=>{
  const width=400,height=440,mask=new Uint8Array(width*height);
  const points=[[60,60],[330,60],[330,170],[210,170],[210,340],[60,340]];
  for(let i=0;i<points.length;i++) {
    const [x1,y1]=points[i],[x2,y2]=points[(i+1)%points.length],steps=Math.max(Math.abs(x2-x1),Math.abs(y2-y1));
    for(let step=4;step<steps;step++) mask[Math.round(y1+(y2-y1)*step/steps)*width+Math.round(x1+(x2-x1)*step/steps)]=1;
  }
  const outline=roughDrawingOutline(mask,width,height,{left:56,right:336,top:56,bottom:348});
  assert.equal(outline?.points.length,6);
  assert.equal(outline?.xLevels.length,3);
  assert.equal(outline?.yLevels.length,3);
});

test('开放的弯曲 L 形笔画可由三组横竖线识别出东北缺口',()=>{
  const lines=[
    {axis:'x' as const,at:187,from:122,to:160},{axis:'x' as const,at:245,from:186,to:230},{axis:'x' as const,at:347,from:77,to:240},
    {axis:'y' as const,at:75,from:199,to:338},{axis:'y' as const,at:158,from:195,to:232},{axis:'y' as const,at:249,from:247,to:349},
  ];
  const result=openDrawingOutline(lines,{left:64,right:272,top:160,bottom:352});
  assert.deepEqual(result?.xLevels,[75,158,249]);
  assert.deepEqual(result?.yLevels,[187,245,347]);
  assert.deepEqual(result?.points[2],{x:158,y:245});
});

test('粗笔画倾斜的 L 形仍识别出西北缺口',()=>{
  const width=530,height=421,mask=new Uint8Array(width*height);
  const points=[[258,70],[414,88],[414,320],[98,318],[104,182],[256,185]];
  for(let i=0;i<points.length;i++) {
    const [x1,y1]=points[i],[x2,y2]=points[(i+1)%points.length],steps=Math.max(Math.abs(x2-x1),Math.abs(y2-y1));
    for(let step=0;step<=steps;step++) {
      const x=Math.round(x1+(x2-x1)*step/steps),y=Math.round(y1+(y2-y1)*step/steps);
      for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) mask[(y+dy)*width+x+dx]=1;
    }
  }
  const outline=connectedDrawingOutline(mask,width,height);
  assert.deepEqual(outline?.points.length,6);
  assert.ok(outline!.points[0].x>outline!.xLevels[0]);
  assert.ok(outline!.points[0].y===outline!.yLevels[0]);
});

test('照片里局部断开的细线仍按屋面上下边界识别西南缺口',()=>{
  const width=296,height=525,mask=new Uint8Array(width*height);
  const segments=[[[72,174],[222,170]],[[72,180],[73,260]],[[76,267],[148,270]],[[152,273],[154,337]],[[157,342],[230,340]],[[224,176],[232,333]]];
  for(const [[x1,y1],[x2,y2]] of segments) {
    const steps=Math.max(Math.abs(x2-x1),Math.abs(y2-y1));
    for(let step=0;step<=steps;step++) {
      const x=Math.round(x1+(x2-x1)*step/steps),y=Math.round(y1+(y2-y1)*step/steps);
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) mask[(y+dy)*width+x+dx]=1;
    }
  }
  for(let y=145;y<160;y++) for(let x=130;x<140;x++) mask[y*width+x]=1;
  const outline=bandDrawingOutline(mask,width,height,{left:64,right:240,top:136,bottom:368});
  assert.equal(outline && outlineShape(outline),'sw');
  assert.ok(outline!.yLevels[1]>250);
});

test('照片遮挡物缺少屋面轮廓与多处尺寸标注时不拆成第二栋',()=>{
  const roof={bounds:{left:100,right:300,top:100,bottom:300},hint:shapeOutline('se',[100,190,300],[100,190,300])};
  const obstruction={bounds:{left:50,right:310,top:340,bottom:550}};
  const texts=[{axis:'x' as const,x:200,y:320,value:10000,confidence:85}];
  assert.deepEqual(supportedSketchRegions([roof,obstruction],texts),[roof]);
  const width=650,height=600,mask=new Uint8Array(width*height),openRoof={bounds:{left:360,right:580,top:100,bottom:300}};
  for(let x=370;x<570;x++) {mask[110*width+x]=1;mask[290*width+x]=1;}
  for(let y=112;y<285;y++) {mask[y*width+370]=1;mask[y*width+570]=1;}
  assert.equal(supportedSketchRegions([roof,obstruction,openRoof],[...texts,{axis:'x',x:450,y:90,value:12000,confidence:85},{axis:'y',x:590,y:200,value:8000,confidence:85}],mask,width,height).length,2);
});
