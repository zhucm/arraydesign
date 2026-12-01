import type { DrawingOutline, PixelLine, Point } from './dimensionDrawing';
import { shapeOutline, type SketchBounds, type SketchShape } from './sketch';

export type SketchUnit='m'|'mm';

export function dimensionNumber(raw:string,unit:SketchUnit):number|null {
  const compact=raw.trim().replace(/\s/g,'');
  const text=unit==='mm' && /^\d{1,3}(?:,\d{3})+$/.test(compact)?compact.replace(/,/g,''):compact.replace(/[，,。]/g,'.');
  if(!/^\d{1,6}(?:\.\d{1,3})?$/.test(text)) return null;
  const value=Number(text)*(unit==='m'?1000:1);
  return value>=1 && value<=1000000?Math.round(value):null;
}

export function pencilForeground(image:Pick<ImageData,'data'|'width'|'height'>):Uint8Array {
  const {width,height,data}=image,gray=new Float32Array(width*height),histogram=new Uint32Array(256);
  for(let i=0;i<gray.length;i++) {gray[i]=(data[i*4]+data[i*4+1]+data[i*4+2])/3;histogram[Math.round(gray[i])]++;}
  let total=0,median=0;
  for(;median<255;median++) {total+=histogram[median];if(total>=gray.length/2) break;}
  const sign=median<90?-1:1,mask=new Uint8Array(width*height);
  for(let y=5;y<height-5;y++) for(let x=5;x<width-5;x++) {
    const i=y*width+x,value=gray[i];
    const left=(gray[i-4-width]+gray[i-4]+gray[i-4+width])/3,right=(gray[i+4-width]+gray[i+4]+gray[i+4+width])/3;
    const top=(gray[i-4*width-1]+gray[i-4*width]+gray[i-4*width+1])/3,bottom=(gray[i+4*width-1]+gray[i+4*width]+gray[i+4*width+1])/3;
    // 笔画两侧都比笔画亮；单侧光照阴影不能充当轮廓。
    if(Math.min(sign*(left-value),sign*(right-value))>6 || Math.min(sign*(top-value),sign*(bottom-value))>6) mask[i]=1;
  }
  return mask;
}

function edgeBandOutline(rowLeft:Int32Array,rowRight:Int32Array,width:number,bounds:SketchBounds):DrawingOutline|undefined {
  const {left,right,top,bottom}=bounds,spanX=right-left,spanY=bottom-top;
  const valid=(y:number)=>rowRight[y]-rowLeft[y]>=spanX*.28;
  const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  const edge=(start:number,end:number,side:'left'|'right')=>{
    const values:number[]=[];
    for(let y=Math.ceil(start);y<=Math.floor(end);y++) if(valid(y)) values.push(side==='left'?rowLeft[y]:rowRight[y]);
    return values.length?median(values):null;
  };
  const topLeft=edge(top+spanY*.2,top+spanY*.35,'left'),bottomLeft=edge(top+spanY*.65,top+spanY*.8,'left');
  const topRight=edge(top+spanY*.2,top+spanY*.35,'right'),bottomRight=edge(top+spanY*.65,top+spanY*.8,'right');
  if(topLeft===null || bottomLeft===null || topRight===null || bottomRight===null) return;
  const leftChange=bottomLeft-topLeft,rightChange=bottomRight-topRight;
  if(Math.max(Math.abs(leftChange),Math.abs(rightChange))<spanX*.18) return;
  const leftNotch=Math.abs(leftChange)>Math.abs(rightChange);
  const shape:SketchShape=leftNotch?(leftChange<0?'nw':'sw'):(rightChange>0?'ne':'se');
  const upper=shape==='nw' || shape==='ne';
  const notchX=leftNotch?(upper?topLeft:bottomLeft):(upper?topRight:bottomRight);
  const outerX=leftNotch?(upper?bottomLeft:topLeft):(upper?bottomRight:topRight);
  const threshold=(notchX+outerX)/2;
  let notchY:number|null=null;
  for(let y=Math.ceil(top+spanY*.35);y<bottom-spanY*.12;y++) {
    let crossed=0;
    for(let step=0;step<4;step++) {
      const value=leftNotch?rowLeft[y+step]:rowRight[y+step];
      if(!valid(y+step)) continue;
      if((value<threshold)===(leftNotch?upper:!upper)) crossed++;
    }
    if(crossed>=3) {notchY=y;break;}
  }
  if(notchY===null || notchX-left<spanX*.12 || right-notchX<spanX*.12 || notchY-top<spanY*.12 || bottom-notchY<spanY*.12) return;
  return shapeOutline(shape,[left,notchX,right],[top,notchY,bottom]);
}

export function connectedDrawingOutline(mask:Uint8Array,width:number,height:number):DrawingOutline|undefined {
  const seen=new Uint8Array(mask.length);
  let largest:number[]=[];
  let bounds={left:width,right:0,top:height,bottom:0};
  for(let start=0;start<mask.length;start++) {
    if(!mask[start] || seen[start]) continue;
    const pixels=[start];seen[start]=1;
    let left=width,right=0,top=height,bottom=0;
    for(let head=0;head<pixels.length;head++) {
      const index=pixels[head],x=index%width,y=Math.floor(index/width);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
        const nx=x+dx,ny=y+dy,next=ny*width+nx;
        if(nx>=0 && nx<width && ny>=0 && ny<height && mask[next] && !seen[next]) {seen[next]=1;pixels.push(next);}
      }
    }
    if(pixels.length>largest.length) {largest=pixels;bounds={left,right,top,bottom};}
  }
  const {left,right,top,bottom}=bounds,spanX=right-left,spanY=bottom-top;
  if(spanX<width*.2 || spanY<height*.2 || spanX*spanY<width*height*.08 || largest.length<150) return;
  const rowLeft=new Int32Array(height).fill(width),rowRight=new Int32Array(height).fill(-1);
  for(const index of largest) {const x=index%width,y=Math.floor(index/width);rowLeft[y]=Math.min(rowLeft[y],x);rowRight[y]=Math.max(rowRight[y],x);}
  return edgeBandOutline(rowLeft,rowRight,width,bounds);
}

export function bandDrawingOutline(mask:Uint8Array,width:number,height:number,bounds:SketchBounds):DrawingOutline|undefined {
  const rowLeft=new Int32Array(height).fill(width),rowRight=new Int32Array(height).fill(-1);
  for(let y=Math.max(0,Math.floor(bounds.top));y<Math.min(height,Math.ceil(bounds.bottom));y++) for(let x=Math.max(0,Math.floor(bounds.left));x<Math.min(width,Math.ceil(bounds.right));x++) if(mask[y*width+x]) {
    rowLeft[y]=Math.min(rowLeft[y],x);rowRight[y]=Math.max(rowRight[y],x);
  }
  const minimum=(bounds.right-bounds.left)*.28;
  const rows=Array.from({length:height},(_,y)=>y).filter(y=>rowRight[y]-rowLeft[y]>=minimum);
  if(!rows.length) return;
  const fitted={left:Math.min(...rows.map(y=>rowLeft[y])),right:Math.max(...rows.map(y=>rowRight[y])),top:rows[0],bottom:rows.at(-1)!};
  return edgeBandOutline(rowLeft,rowRight,width,fitted);
}

function simplify(points:Point[],epsilon:number):Point[] {
  if(points.length<3) return points;
  const a=points[0],b=points.at(-1)!,dx=b.x-a.x,dy=b.y-a.y;
  let maximum=0,split=0;
  for(let i=1;i<points.length-1;i++) {
    const p=points[i],t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
    const distance=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
    if(distance>maximum) {maximum=distance;split=i;}
  }
  if(maximum<=epsilon) return [a,b];
  return [...simplify(points.slice(0,split+1),epsilon).slice(0,-1),...simplify(points.slice(split),epsilon)];
}

export function openDrawingOutline(lines:PixelLine[],bounds:SketchBounds):DrawingOutline|undefined {
  const spanX=bounds.right-bounds.left,spanY=bounds.bottom-bounds.top;
  const levels=(axis:'x'|'y',minimum:number)=>{
    const candidates=lines.filter(line=>line.axis===axis && line.to-line.from>=minimum && line.at>=(axis==='x'?bounds.top:bounds.left)-8 && line.at<=(axis==='x'?bounds.bottom:bounds.right)+8).sort((a,b)=>a.at-b.at);
    const groups:PixelLine[][]=[];
    for(const line of candidates) {const group=groups.at(-1);if(group && line.at-group[0].at<=7) group.push(line);else groups.push([line]);}
    return groups.map(group=>({at:Math.round(group.reduce((sum,line)=>sum+line.at*(line.to-line.from),0)/group.reduce((sum,line)=>sum+line.to-line.from,0)),length:Math.max(...group.map(line=>line.to))-Math.min(...group.map(line=>line.from))}));
  };
  const horizontal=levels('x',spanX*.12),vertical=levels('y',spanY*.12);
  if(horizontal.length!==3 || vertical.length!==3) return;
  const xs=vertical.map(group=>group.at),ys=horizontal.map(group=>group.at);
  if(xs[1]-xs[0]<spanX*.15 || xs[2]-xs[1]<spanX*.15 || ys[1]-ys[0]<spanY*.15 || ys[2]-ys[1]<spanY*.15) return;
  const score=(shape:SketchShape)=>{
    const points=shapeOutline(shape,xs,ys).points;
    return points.reduce((sum,a,index)=>{
      const b=points[(index+1)%points.length],axis=a.y===b.y?'x':'y',at=axis==='x'?a.y:a.x,from=axis==='x'?Math.min(a.x,b.x):Math.min(a.y,b.y),to=axis==='x'?Math.max(a.x,b.x):Math.max(a.y,b.y);
      const coverage=lines.filter(line=>line.axis===axis && Math.abs(line.at-at)<=8).reduce((length,line)=>length+Math.max(0,Math.min(to,line.to)-Math.max(from,line.from)),0);
      return sum+Math.min(1,coverage/Math.max(1,to-from));
    },0);
  };
  const ranked=(['nw','ne','sw','se'] as const).map(shape=>({shape,score:score(shape)})).sort((a,b)=>b.score-a.score);
  if(ranked[0].score<2.5 || ranked[0].score-ranked[1].score<.35) return;
  return shapeOutline(ranked[0].shape,xs,ys);
}

export function roughDrawingOutline(mask:Uint8Array,width:number,height:number,bounds:SketchBounds):DrawingOutline|undefined {
  const cell=4,left=Math.floor(bounds.left/cell)-4,top=Math.floor(bounds.top/cell)-4;
  const columns=Math.ceil(bounds.right/cell)-left+5,rows=Math.ceil(bounds.bottom/cell)-top+5;
  const ink=new Uint8Array(columns*rows);
  for(let y=Math.max(0,bounds.top);y<Math.min(height,bounds.bottom);y++) for(let x=Math.max(0,bounds.left);x<Math.min(width,bounds.right);x++) {
    if(!mask[y*width+x]) continue;
    const gx=Math.floor(x/cell)-left,gy=Math.floor(y/cell)-top;
    for(let dy=-3;dy<=3;dy++) for(let dx=-3;dx<=3;dx++) if(gx+dx>=0 && gx+dx<columns && gy+dy>=0 && gy+dy<rows) ink[(gy+dy)*columns+gx+dx]=1;
  }
  const outside=new Uint8Array(ink.length),queue=[0];outside[0]=1;
  for(let head=0;head<queue.length;head++) {
    const index=queue[head],x=index%columns,y=Math.floor(index/columns);
    for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
      const next=ny*columns+nx;
      if(nx>=0 && nx<columns && ny>=0 && ny<rows && !ink[next] && !outside[next]) {outside[next]=1;queue.push(next);}
    }
  }
  const inside=(x:number,y:number)=>x>=0 && x<columns && y>=0 && y<rows && !ink[y*columns+x] && !outside[y*columns+x];
  const edges=new Map<string,Point>(),key=(p:Point)=>`${p.x},${p.y}`;
  for(let y=0;y<rows;y++) for(let x=0;x<columns;x++) if(inside(x,y)) {
    if(!inside(x,y-1)) edges.set(key({x,y}),{x:x+1,y});
    if(!inside(x+1,y)) edges.set(key({x:x+1,y}),{x:x+1,y:y+1});
    if(!inside(x,y+1)) edges.set(key({x:x+1,y:y+1}),{x,y:y+1});
    if(!inside(x-1,y)) edges.set(key({x,y:y+1}),{x,y});
  }
  const rings:Point[][]=[];
  while(edges.size) {
    const start=edges.keys().next().value!,ring:Point[]=[];let current=start;
    do {const [x,y]=current.split(',').map(Number);ring.push({x,y});const next=edges.get(current);edges.delete(current);if(!next) break;current=key(next);} while(current!==start && ring.length<columns*rows);
    if(current===start) rings.push(ring);
  }
  const area=(ring:Point[])=>Math.abs(ring.reduce((sum,p,i)=>{const next=ring[(i+1)%ring.length];return sum+p.x*next.y-next.x*p.y;},0))/2;
  const ring=rings.sort((a,b)=>area(b)-area(a))[0];
  if(!ring || area(ring)*cell*cell<(bounds.right-bounds.left)*(bounds.bottom-bounds.top)*.2) return;
  const farthest=ring.reduce((best,p,i)=>Math.hypot(p.x-ring[0].x,p.y-ring[0].y)>Math.hypot(ring[best].x-ring[0].x,ring[best].y-ring[0].y)?i:best,0);
  const epsilon=Math.min(bounds.right-bounds.left,bounds.bottom-bounds.top)*.065/cell;
  const points=[...simplify(ring.slice(0,farthest+1),epsilon).slice(0,-1),...simplify([...ring.slice(farthest),ring[0]],epsilon).slice(0,-1)].map(p=>({x:(left+p.x)*cell,y:(top+p.y)*cell}));
  // 闭环的起点可能位于一条边中间，需要去掉被线性简化保留的冗余起点。
  while(points.length>4) {
    const distances=points.map((p,i)=>{
      const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length],dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
      return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
    });
    const minimum=Math.min(...distances);
    if(minimum>epsilon*cell) break;
    points.splice(distances.indexOf(minimum),1);
  }
  if(points.length===4) return shapeOutline('rectangle',[bounds.left,bounds.right],[bounds.top,bounds.bottom]);
  if(points.length!==6) return;
  const cluster=(axis:'x'|'y')=>{
    const groups:number[][]=[];
    for(const value of points.map(p=>p[axis]).sort((a,b)=>a-b)) {const group=groups.at(-1);if(group && value-group[0]<epsilon*cell*2) group.push(value);else groups.push([value]);}
    return groups.map(group=>group.reduce((a,b)=>a+b,0)/group.length);
  };
  const xs=cluster('x'),ys=cluster('y');
  if(xs.length!==3 || ys.length!==3) return;
  const nearest=(values:number[],value:number)=>values.reduce((best,current)=>Math.abs(current-value)<Math.abs(best-value)?current:best,values[0]);
  const snapped=points.map(p=>({x:nearest(xs,p.x),y:nearest(ys,p.y)}));
  if(snapped.some((p,i)=>p.x!==snapped[(i+1)%6].x && p.y!==snapped[(i+1)%6].y)) return;
  return {points:snapped,xLevels:xs,yLevels:ys};
}
