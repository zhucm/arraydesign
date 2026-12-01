import { detectDrawingOutlines, drawingLines, type DrawingOutline, type DimensionText, type PixelLine } from './dimensionDrawing';
import { reconstructSketch, reconstructSketchRegions, type SketchRecognition, type SketchBounds } from './sketch';
import { bandDrawingOutline, connectedDrawingOutline, dimensionNumber, openDrawingOutline, pencilForeground, roughDrawingOutline, type SketchUnit } from './sketchImage';

export async function imageFromTransfer(transfer: DataTransfer, signal?: AbortSignal): Promise<File> {
  const file=[...transfer.files].find(item=>item.type.startsWith('image/'));
  if(file) return file;
  const html=transfer.getData('text/html');
  const image=html ? new DOMParser().parseFromString(html,'text/html').querySelector('img')?.getAttribute('src') : null;
  const uri=image || transfer.getData('text/uri-list').split(/\r?\n/).find(line=>line.trim() && !line.startsWith('#'));
  if(!uri) throw new Error('请拖入图片，或复制图片后在场景中粘贴。');
  const url=new URL(uri,document.baseURI);
  if(!['http:','https:','blob:','data:'].includes(url.protocol) || (url.protocol==='data:' && !uri.startsWith('data:image/'))) throw new Error('请使用有效的图片链接。');
  let response:Response;
  try {response=await fetch(url,{signal,credentials:'omit'});} catch(error) {
    if(signal?.aborted) throw error;
    throw new Error('浏览器无法读取这张图片，请复制图片后粘贴，或保存图片后拖入。');
  }
  if(!response.ok) throw new Error('图片链接无法访问，请复制图片后粘贴或上传。');
  if(Number(response.headers.get('content-length'))>20*1024*1024) throw new Error('图片不能超过 20 MB。');
  const blob=await response.blob();
  if(!['image/png','image/jpeg','image/webp'].includes(blob.type)) throw new Error('请拖入 PNG、JPG 或 WebP 图片，网页链接不能直接识别。');
  if(blob.size>20*1024*1024) throw new Error('图片不能超过 20 MB。');
  return new File([blob],'browser-image.'+(blob.type==='image/jpeg'?'jpg':blob.type.split('/')[1]),{type:blob.type});
}

function foreground(data: ImageData, neutralOnly=false) {
  const {width,height}=data;
  const corners=[0,width-1,(height-1)*width,width*height-1];
  const background=corners.reduce((sum,index) => sum+(data.data[index*4]+data.data[index*4+1]+data.data[index*4+2])/3,0)/4;
  const mask=new Uint8Array(width*height);
  for (let i=0;i<mask.length;i++) {
    const r=data.data[i*4],g=data.data[i*4+1],b=data.data[i*4+2];
    const brightness=(r+g+b)/3;
    const contrast=background<128 ? brightness>background+45 : brightness<background-55;
    if (contrast && (!neutralOnly || Math.max(r,g,b)-Math.min(r,g,b)<65) && data.data[i*4+3]>128) mask[i]=1;
  }
  return mask;
}

function canvas(width: number, height: number) {
  const element=document.createElement('canvas');
  element.width=width;element.height=height;
  return element;
}

function withoutNumbers(mask:Uint8Array,width:number,height:number,texts:DimensionText[]) {
  const remaining=mask.slice();
  for(const text of texts) {
    const halfWidth=(text.width??40)/2+8,halfHeight=(text.height??18)/2+8;
    for(let y=Math.max(0,Math.floor(text.y-halfHeight));y<Math.min(height,text.y+halfHeight);y++) for(let x=Math.max(0,Math.floor(text.x-halfWidth));x<Math.min(width,text.x+halfWidth);x++) remaining[y*width+x]=0;
  }
  return remaining;
}

export function separateSketchBounds(mask:Uint8Array,width:number,height:number,texts:DimensionText[]):SketchBounds[] {
  const remaining=withoutNumbers(mask,width,height,texts);
  // 小网格允许短缺口和弯曲线段相连，只用于区域归属，不用于推算毫米尺寸。
  const cell=8,columns=Math.ceil(width/cell),rows=Math.ceil(height/cell),grid=new Uint8Array(columns*rows);
  for(let i=0;i<remaining.length;i++) if(remaining[i]) grid[Math.floor(Math.floor(i/width)/cell)*columns+Math.floor(i%width/cell)]=1;
  const regions:SketchBounds[]=[];
  for(let start=0;start<grid.length;start++) {
    if(!grid[start]) continue;
    const queue=[start];grid[start]=0;
    let left=columns,right=0,top=rows,bottom=0;
    for(let head=0;head<queue.length;head++) {
      const index=queue[head],x=index%columns,y=Math.floor(index/columns);
      left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
        const nx=x+dx,ny=y+dy,next=ny*columns+nx;
        if(nx>=0 && nx<columns && ny>=0 && ny<rows && grid[next]) {grid[next]=0;queue.push(next);}
      }
    }
    if(queue.length>=12 && (right-left)*cell>=Math.max(40,width*.08) && (bottom-top)*cell>=Math.max(40,height*.08)) regions.push({left:left*cell,right:Math.min(width,right*cell),top:top*cell,bottom:Math.min(height,bottom*cell)});
  }
  const area=(region:SketchBounds)=>(region.right-region.left)*(region.bottom-region.top);
  const largest=Math.max(...regions.map(area),0);
  return regions.filter(region=>area(region)>=largest*.08 && !regions.some(outer=>outer!==region && outer.left<=region.left && outer.right>=region.right && outer.top<=region.top && outer.bottom>=region.bottom));
}

export function longStrokeRegions(lines:PixelLine[],width:number,height:number) {
  const mask=new Uint8Array(width*height);
  for(const line of lines) for(let along=line.from;along<=line.to;along++) {
    const x=line.axis==='x'?along:line.at,y=line.axis==='x'?line.at:along;
    mask[y*width+x]=1;
  }
  return separateSketchBounds(mask,width,height,[]).map(bounds=>({bounds,hint:openDrawingOutline(lines,bounds)??roughDrawingOutline(mask,width,height,bounds)}));
}

function hasDrawingStrokes(mask:Uint8Array,width:number,height:number,bounds:SketchBounds) {
  const left=Math.max(0,Math.floor(bounds.left)),right=Math.min(width,Math.ceil(bounds.right));
  const top=Math.max(0,Math.floor(bounds.top)),bottom=Math.min(height,Math.ceil(bounds.bottom));
  const columns=new Uint32Array(right-left),rows=new Uint32Array(bottom-top);
  for(let y=top;y<bottom;y++) for(let x=left;x<right;x++) if(mask[y*width+x]) {columns[x-left]++;rows[y-top]++;}
  const vertical=Array.from(columns,(count,index)=>count>=(bottom-top)*.18?index:-1).filter(index=>index>=0);
  const horizontal=Array.from(rows,(count,index)=>count>=(right-left)*.18?index:-1).filter(index=>index>=0);
  return vertical.length>1 && horizontal.length>1 && vertical.at(-1)!-vertical[0]>(right-left)*.25 && horizontal.at(-1)!-horizontal[0]>(bottom-top)*.25;
}

export function supportedSketchRegions(regions:{bounds:SketchBounds;hint?:DrawingOutline}[],texts:DimensionText[],mask?:Uint8Array,width?:number,height?:number) {
  return regions.filter(({bounds,hint})=>{
    if(hint) return true;
    if(!mask || width===undefined || height===undefined || !hasDrawingStrokes(mask,width,height,bounds)) return false;
    const spanX=bounds.right-bounds.left,spanY=bounds.bottom-bounds.top;
    const nearby=texts.filter(text=>text.confidence>=25 && text.x>=bounds.left-spanX*.2 && text.x<=bounds.right+spanX*.2 && text.y>=bounds.top-spanY*.2 && text.y<=bounds.bottom+spanY*.2);
    return nearby.length>=2;
  });
}

function sketchBounds(mask:Uint8Array,width:number,height:number,texts:DimensionText[]):SketchBounds|undefined {
  const remaining=withoutNumbers(mask,width,height,texts);
  let left=width,right=0,top=height,bottom=0,count=0;
  for(let index=0;index<remaining.length;index++) if(remaining[index]) {
    const x=index%width,y=Math.floor(index/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++;
  }
  return count>=50 && right-left>width*.15 && bottom-top>height*.15?{left,right,top,bottom}:undefined;
}

export function createModelDownloadFetch(base:string,progress:(message:string,percent?:number)=>void,signal:AbortSignal,fetchImpl:typeof fetch=fetch):typeof fetch {
  const sizes=new Map([
    [base+'PP-OCRv5_mobile_det_onnx_infer.tar',4843520],
    [base+'PP-OCRv5_mobile_rec_onnx_infer.tar',16701440],
  ]);
  const loaded=new Map([...sizes.keys()].map(url=>[url,0]));
  const completed=new Set<string>();
  let lastPercent=-1;
  const report=()=>{
    const downloaded=[...loaded.values()].reduce((sum,value)=>sum+value,0);
    const total=[...sizes.values()].reduce((sum,value)=>sum+value,0);
    const percent=Math.min(100,Math.floor(downloaded/total*100));
    if(percent===lastPercent) return;
    lastPercent=percent;
    progress(`下载识别模型 ${(downloaded/1e6).toFixed(1)} / ${(total/1e6).toFixed(1)} MB`,percent);
  };
  const finish=(url:string)=>{
    sizes.set(url,loaded.get(url)??0);
    completed.add(url);
    report();
    if(completed.size===sizes.size) progress('识别模型下载完成，正在初始化…');
  };
  return async (input,init)=>{
    const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const response=await fetchImpl(input,{...init,signal});
    if(!response.ok || !sizes.has(url)) return response;
    const length=Number(response.headers.get('content-length'));
    if(length>0 && !response.headers.has('content-encoding')) sizes.set(url,length);
    report();
    if(!response.body) {
      const bytes=await response.arrayBuffer();
      loaded.set(url,bytes.byteLength);finish(url);
      return new Response(bytes,{status:response.status,statusText:response.statusText,headers:response.headers});
    }
    const stream=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
      transform(chunk,controller) {loaded.set(url,(loaded.get(url)??0)+chunk.byteLength);report();controller.enqueue(chunk);},
      flush() {finish(url);},
    }));
    return new Response(stream,{status:response.status,statusText:response.statusText,headers:response.headers});
  };
}

export async function recognizeDimensionImage(file: File, progress: (message: string, percent?: number) => void, signal: AbortSignal,unit:SketchUnit='m'): Promise<SketchRecognition> {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
  if (file.size>20*1024*1024) throw new Error('图片不能超过 20 MB。');
  progress('查找尺寸数字…');
  const bitmap=await createImageBitmap(file);
  const ratio=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  const source=canvas(Math.round(bitmap.width*ratio),Math.round(bitmap.height*ratio));
  const context=source.getContext('2d',{willReadFrequently:true})!;
  context.drawImage(bitmap,0,0,source.width,source.height);
  bitmap.close();
  // 轮廓检测固定在接近手绘笔画的尺度，OCR 仍使用较清晰的原图。
  const shapeRatio=Math.min(1,530/Math.max(source.width,source.height));
  const shapeSource=shapeRatio===1?source:canvas(Math.round(source.width*shapeRatio),Math.round(source.height*shapeRatio));
  if(shapeSource!==source) shapeSource.getContext('2d')!.drawImage(source,0,0,shapeSource.width,shapeSource.height);
  const image=shapeSource.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,shapeSource.width,shapeSource.height);
  const scaleX=source.width/image.width,scaleY=source.height/image.height;
  const mapBounds=(bounds:SketchBounds):SketchBounds=>({left:bounds.left*scaleX,right:bounds.right*scaleX,top:bounds.top*scaleY,bottom:bounds.bottom*scaleY});
  const mapOutline=(hint:DrawingOutline):DrawingOutline=>({points:hint.points.map(point=>({x:point.x*scaleX,y:point.y*scaleY})),xLevels:hint.xLevels.map(x=>x*scaleX),yLevels:hint.yLevels.map(y=>y*scaleY)});
  let mask:Uint8Array=foreground(image);
  let outlines:DrawingOutline[]=[];
  try {outlines=detectDrawingOutlines(drawingLines(foreground(image,true),image.width,image.height));} catch { /* 轮廓只作为辅助，不能阻止尺寸识别。 */ }
  const corners=[0,image.width-1,(image.height-1)*image.width,image.width*image.height-1].map(i=>(image.data[i*4]+image.data[i*4+1]+image.data[i*4+2])/3);
  if(!outlines.length || Math.max(...corners)-Math.min(...corners)>30) {
    mask=pencilForeground(image);
    try {outlines=detectDrawingOutlines(drawingLines(mask,image.width,image.height));} catch {outlines=[];}
  }
  const lines=drawingLines(mask,image.width,image.height);
  const strokeRegions=longStrokeRegions(lines,image.width,image.height);
  const rough=separateSketchBounds(mask,image.width,image.height,[]).map(bounds=>({bounds,hint:openDrawingOutline(lines,bounds)??roughDrawingOutline(mask,image.width,image.height,bounds)??bandDrawingOutline(mask,image.width,image.height,bounds)}));
  const outline=connectedDrawingOutline(mask,image.width,image.height)??outlines[0];
  progress('初始化识别引擎…');
  const {PaddleOCR}=await import('@paddleocr/paddleocr-js');
  const base=new URL('/arraydesign/ocr/',window.location.origin).href;
  const ocr=await PaddleOCR.create({
    fetch:createModelDownloadFetch(base,progress,signal),
    textDetectionModelName:'PP-OCRv5_mobile_det',textDetectionModelAsset:{url:base+'PP-OCRv5_mobile_det_onnx_infer.tar'},
    textRecognitionModelName:'PP-OCRv5_mobile_rec',textRecognitionModelAsset:{url:base+'PP-OCRv5_mobile_rec_onnx_infer.tar'},
    ortOptions:{backend:'wasm',numThreads:1,wasmPaths:base},
  });
  progress('识别资源已就绪…');
  const texts: DimensionText[]=[];
  const add=(text:DimensionText)=>{
    const existing=texts.findIndex(previous=>previous.value===text.value && Math.hypot(previous.x-text.x,previous.y-text.y)<18);
    if(existing<0) texts.push(text);else if(text.confidence>texts[existing].confidence) texts[existing]=text;
  };
  try {
    if (signal.aborted) throw new DOMException('已取消识别','AbortError');
    progress('识别手写尺寸…');
    const [result]=await ocr.predict(source,{textRecScoreThresh:0});
    if(signal.aborted) throw new DOMException('已取消识别','AbortError');
    for(const item of result.items) {
      const value=dimensionNumber(item.text,unit);
      if(value===null) continue;
      const xs=item.poly.map((point:[number,number])=>point[0]),ys=item.poly.map((point:[number,number])=>point[1]);
      const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
      add({value,confidence:item.score*100,axis:x1-x0>=y1-y0?'x':'y',x:(x0+x1)/2,y:(y0+y1)/2,width:x1-x0,height:y1-y0});
    }
    progress('关联尺寸与屋面…');
    const boundsOf=(hint:DrawingOutline):SketchBounds=>({left:hint.xLevels[0],right:hint.xLevels.at(-1)!,top:hint.yLevels[0],bottom:hint.yLevels.at(-1)!});
    const shapeTexts=texts.map(text=>({...text,x:text.x/scaleX,y:text.y/scaleY}));
    if(strokeRegions.length>1 && strokeRegions.every(region=>region.hint)) return reconstructSketchRegions(texts,source.width,source.height,strokeRegions.map(region=>({bounds:mapBounds(region.bounds),hint:mapOutline(region.hint!)})));
    if(rough.length>1 && rough.every((region,index)=>rough.every((other,otherIndex)=>index===otherIndex || region.bounds.right<=other.bounds.left || other.bounds.right<=region.bounds.left || region.bounds.bottom<=other.bounds.top || other.bounds.bottom<=region.bounds.top))) {
      const counts=rough.map(()=>0);
      for(const text of shapeTexts.filter(text=>text.confidence>=50)) {
        const distances=rough.map(({bounds})=>Math.hypot(Math.max(bounds.left-text.x,0,text.x-bounds.right),Math.max(bounds.top-text.y,0,text.y-bounds.bottom)));
        const nearest=distances.indexOf(Math.min(...distances));
        if(distances[nearest]<Math.max(rough[nearest].bounds.right-rough[nearest].bounds.left,rough[nearest].bounds.bottom-rough[nearest].bounds.top)*.35) counts[nearest]++;
      }
      if(counts.every(count=>count>=2)) return reconstructSketchRegions(texts,source.width,source.height,rough.map(region=>({bounds:mapBounds(region.bounds),hint:region.hint && mapOutline(region.hint)})));
    }
    const supportedRough=supportedSketchRegions(rough,shapeTexts,mask,image.width,image.height);
    const supportedMapped=supportedRough.map(region=>({bounds:mapBounds(region.bounds),hint:region.hint && mapOutline(region.hint)}));
    if(supportedMapped.length===1 && supportedMapped[0].hint?.points.length===6) return reconstructSketchRegions(texts,source.width,source.height,supportedMapped);
    if(outlines.length>1) return reconstructSketchRegions(texts,source.width,source.height,outlines.map(hint=>{const mapped=mapOutline(hint);return {hint:mapped,bounds:boundsOf(mapped)};}));
    if(supportedMapped.length>1 || supportedMapped.length===1 && supportedMapped[0].hint && !outline) return reconstructSketchRegions(texts,source.width,source.height,supportedMapped);
    const separate=separateSketchBounds(mask,image.width,image.height,shapeTexts);
    if(separate.length>1) {
      const supported=supportedSketchRegions(separate.map(bounds=>({bounds,hint:outline && outline.points.every(point=>point.x>=bounds.left && point.x<=bounds.right && point.y>=bounds.top && point.y<=bounds.bottom)?outline:undefined})),shapeTexts,mask,image.width,image.height);
      if(supported.length>1) return reconstructSketchRegions(texts,source.width,source.height,supported.map(region=>({bounds:mapBounds(region.bounds),hint:region.hint && mapOutline(region.hint)})));
    }
    const bounds=sketchBounds(mask,image.width,image.height,shapeTexts);
    return reconstructSketch(texts,source.width,source.height,outline && mapOutline(outline),outline?undefined:bounds && mapBounds(bounds));
  } finally {
    await ocr.dispose();
  }
}
