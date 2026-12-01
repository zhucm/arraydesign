import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelDownloadFetch } from '../src/domain/dimensionRecognition.ts';

test('识别模型下载进度按实际接收字节更新，且不改变模型内容',async()=>{
  const base='https://example.com/arraydesign/ocr/';
  const assets=[
    ['PP-OCRv5_mobile_det_onnx_infer.tar',2_000_000],
    ['PP-OCRv5_mobile_rec_onnx_infer.tar',3_000_000],
  ] as const;
  const updates:{message:string;percent?:number}[]=[];
  const mockFetch=async (input:RequestInfo|URL)=>{
    const url=String(input);
    const asset=assets.find(([name])=>url.endsWith(name));
    assert.ok(asset);
    const size=asset[1];
    const bytes=new Uint8Array(size).fill(url.includes('_det_')?17:29);
    const body=new ReadableStream<Uint8Array>({start(controller){
      controller.enqueue(bytes.subarray(0,size/2));
      controller.enqueue(bytes.subarray(size/2));
      controller.close();
    }});
    return new Response(body,{headers:{'Content-Length':String(size)}});
  };
  const fetchModel=createModelDownloadFetch(base,(message,percent)=>updates.push({message,percent}),new AbortController().signal,mockFetch as typeof fetch);
  const downloaded=await Promise.all(assets.map(async ([name,size])=>{
    const response=await fetchModel(base+name);
    const bytes=new Uint8Array(await response.arrayBuffer());
    assert.equal(bytes.byteLength,size);
    assert.equal(bytes[0],name.includes('_det_')?17:29);
    assert.equal(bytes.at(-1),bytes[0]);
    return bytes.byteLength;
  }));
  assert.deepEqual(downloaded,[2_000_000,3_000_000]);
  assert.ok(updates.some(update=>update.percent!==undefined && update.percent>0 && update.percent<100));
  assert.ok(updates.some(update=>update.percent===100 && update.message.includes('5.0 / 5.0 MB')));
  assert.equal(updates.at(-1)?.message,'识别模型下载完成，正在初始化…');
  assert.equal(updates.at(-1)?.percent,undefined);
});
