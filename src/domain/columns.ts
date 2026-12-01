import { mm, POST_SIZE } from './modules';

export interface AxisPosts {
  arrayOffset: number;
  positions: number[];
  spacing: number;
  edgeStart: number;
  edgeEnd: number;
  roofInsetStart: number;
  roofInsetEnd: number;
  error: string | null;
}

export function solveAxis(roof: number, array: number, maxSpacing: number, maxEdge: number, insetStart = POST_SIZE / 2, insetEnd = insetStart, fixedOffset?: number): AxisPosts {
  const failure = (error: string): AxisPosts => ({ arrayOffset: fixedOffset ?? 0, positions: [], spacing: 0, edgeStart: 0, edgeEnd: 0, roofInsetStart: 0, roofInsetEnd: 0, error });
  if (![roof, array, maxSpacing, maxEdge].every(Number.isFinite) || roof < POST_SIZE * 2 || array <= 0 || maxSpacing < POST_SIZE || maxEdge < 0) {
    return failure('尺寸无效：屋顶至少 400 mm，柱距至少 200 mm，边距不能为负。');
  }
  if (![insetStart, insetEnd].every(n => Number.isFinite(n) && n >= POST_SIZE / 2)) return failure('屋边最小退距至少为 100 mm，按立柱中心测量。');
  if (fixedOffset !== undefined && !Number.isFinite(fixedOffset)) return failure('阵列偏移量无效。');
  const usable = roof-insetStart-insetEnd;
  if (usable < POST_SIZE-1e-7) return failure('两侧屋边退距之和过大，屋内至少需保留 200 mm 布柱跨度。');
  // Try the fewest posts first. The unoccupied length is added equally to both minimum insets.
  let selected: {first:number;last:number;spacing:number;offset:number;edgeStart:number;edgeEnd:number}|null=null;
  for (let intervals=1; intervals<=Math.floor((usable+1e-7)/POST_SIZE); intervals++) {
    const spacing=Math.min(Math.floor(usable/intervals+1e-7),Math.floor(maxSpacing),Math.floor(array/intervals+1e-7));
    const span=spacing*intervals;
    if (spacing<POST_SIZE-1e-7) break;
    const surplus=(usable-span)/2;
    const first=-roof/2+insetStart+surplus;
    const last=roof/2-insetEnd-surplus;
    const lower=Math.max(first+array/2-maxEdge,last-array/2);
    const upper=Math.min(first+array/2,last-array/2+maxEdge);
    const offset=lower<=upper+1e-7 ? Math.max(lower,Math.min(0,upper)) : (first+last)/2;
    const edgeStart=first-offset+array/2;
    const edgeEnd=offset+array/2-last;
    const candidate={first,last,spacing,offset,edgeStart,edgeEnd};
    if (!selected || Math.max(edgeStart-maxEdge,edgeEnd-maxEdge,-edgeStart,-edgeEnd)<Math.max(selected.edgeStart-maxEdge,selected.edgeEnd-maxEdge,-selected.edgeStart,-selected.edgeEnd)) selected=candidate;
    if (Math.min(edgeStart,edgeEnd)>=-1e-7 && Math.max(edgeStart,edgeEnd)<=maxEdge+1e-7) {selected=candidate;break;}
  }
  if (!selected) return failure('无法同时满足最大柱距和柱体不重叠，请调整参数。');
  const {first,last,spacing}=selected;
  const arrayOffset=fixedOffset ?? selected.offset;
  const edgeStart=first-arrayOffset+array/2;
  const edgeEnd=arrayOffset+array/2-last;
  const count=Math.round((last-first)/spacing)+1;
  let error: string | null = null;
  if (Math.min(edgeStart, edgeEnd) < -1e-7) error = `固定立柱超出组件阵列 ${mm(-Math.min(edgeStart, edgeEnd))} mm，请调整阵列位置或行列。`;
  else if (Math.max(edgeStart, edgeEnd) > maxEdge+1e-7) error = `组件边缘悬挑超限 ${mm(Math.max(edgeStart, edgeEnd)-maxEdge)} mm，固定柱位无法满足组件边距，请调整偏移或参数。`;
  return {
    arrayOffset, positions: Array.from({ length: count }, (_, i) => first+i*spacing), spacing,
    edgeStart, edgeEnd, roofInsetStart: first+roof/2, roofInsetEnd: roof/2-last, error,
  };
}
