import { createLayout, initialCounts, type Settings } from './layout';
import { GAP, MODULES, POST_SIZE, SLOPE } from './modules';
import { roofFromDrawing, validateRoof, type RoofShape } from './roof';
import type { DimensionDrawing } from './dimensionDrawing';

export type Supplier = 'ja' | 'trina';
export const SUPPLIER_SPACING_X = { ja: 3700, trina: 4000 } as const;
export const SUPPLIER_EDGE_X = { ja: 1500, trina: 800 } as const;
export const SUPPLIER_SPACING_Y = { ja: 4000, trina: 3600 } as const;
export const SUPPLIER_EDGE_Y = { ja: 2000, trina: 1500 } as const;
export const DEFAULT_SETTINGS: Settings = {
  length: 12, width: 8, maxSpacingX: SUPPLIER_SPACING_X.ja, maxSpacingY: SUPPLIER_SPACING_Y.ja,
  maxEdgeX: SUPPLIER_EDGE_X.ja, maxEdgeY: SUPPLIER_EDGE_Y.ja,
  minRoofInsetEast: 100, minRoofInsetWest: 100, minRoofInsetSouth: 100, minRoofInsetNorth: 100,
  arrayShiftX: 0, arrayShiftY: 0,
};
export const MAX_JSON_BYTES = 512 * 1024;
const MAX_TOKEN_LENGTH = 16000;
const MAX_PACKED_BYTES = 16000;
const RULES = { gapMm: GAP, tiltDeg: SLOPE, postSizeMm: POST_SIZE, roofInsetMode: 'distributed' as const };
const keys = [...Object.keys(DEFAULT_SETTINGS), 'arrayLeftInset', 'arrayBottomInset'] as (keyof Settings)[];

export interface DesignDocument {
  format: 'solar-canopy-design';
  version: 1 | 2;
  settings: Settings;
  supplier: Supplier;
  ownerName: string;
  modulePower: number;
  angle: number;
  grid: { cols: number; rows: number; mode: 'auto' | 'manual'; northRows?: number };
  hiddenSlots: string[];
  rules: typeof RULES;
  roof?: RoofShape;
  houses?: HouseDesign[];
}

export interface HouseDesign {
  id: string;
  name: string;
  x: number;
  y: number;
  settings: Settings;
  angle: number;
  grid: DesignDocument['grid'];
  hiddenSlots: string[];
  roof?: RoofShape;
}

export function defaultDesign(): DesignDocument {
  const settings = { ...DEFAULT_SETTINGS };
  return { format: 'solar-canopy-design', version: 1, settings, supplier: 'ja', ownerName: '业主', modulePower: 790, angle: 0,
    grid: { ...initialCounts(settings, MODULES[3]), mode: 'auto' }, hiddenSlots: [], rules: { ...RULES } };
}

export function designFromDrawing(drawing: DimensionDrawing): DesignDocument {
  const dimensions=roofFromDrawing(drawing);
  const document=defaultDesign();
  document.settings={...document.settings,length:dimensions.length,width:dimensions.width};
  if(dimensions.roof) document.roof=dimensions.roof;
  document.grid={...initialCounts(document.settings,MODULES.find(spec=>spec.power===document.modulePower)!,document.roof),mode:'auto'};
  return validateDesign(document);
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('方案结构无效。');
  return value as Record<string, unknown>;
}
function number(value: unknown, name: string, min: number, max: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`方案参数 ${name} 无效。`);
  }
  return value;
}
function slotIndex(id: string, cols: number, rows: number, north = Math.floor(rows/2)): number {
  const match = /^(north|south):(\d+):(\d+)$/.exec(id);
  if (!match) throw new Error('方案包含无效的隐藏组件位置。');
  const depth = Number(match[2]);
  const col = Number(match[3]);
  const count = match[1] === 'north' ? north : rows - north;
  if (!Number.isSafeInteger(depth) || !Number.isSafeInteger(col) || depth >= count || col >= cols) throw new Error('隐藏组件位置超出阵列范围。');
  const row = match[1] === 'north' ? north - depth - 1 : north + depth;
  return row * cols + col;
}
function slotId(index: number, cols: number, rows: number, north = Math.floor(rows/2)): string {
  const row = Math.floor(index / cols);
  return row < north ? `north:${north-row-1}:${index%cols}` : `south:${row-north}:${index%cols}`;
}

export function validateDesign(raw: unknown): DesignDocument {
  const data = object(raw);
  if (data.format !== 'solar-canopy-design' || ![1,2].includes(data.version as number)) throw new Error('不支持的方案文件类型或版本。');
  const rules = object(data.rules);
  if (rules.roofInsetMode !== undefined && rules.roofInsetMode !== 'fixed' && rules.roofInsetMode !== 'distributed') throw new Error('不支持的立柱定位规则。');
  if (rules.gapMm !== GAP || rules.tiltDeg !== SLOPE || rules.postSizeMm !== POST_SIZE) throw new Error('方案安装规则与当前版本不一致。');
  const input = object(data.settings);
  const settings = {} as Settings;
  for (const key of keys) {
    const arrayInset = key === 'arrayLeftInset' || key === 'arrayBottomInset';
    if (arrayInset && (input[key] === undefined || input[key] === null)) continue;
    const roof = key === 'length' || key === 'width';
    const shift = key === 'arrayShiftX' || key === 'arrayShiftY' || arrayInset;
    const min = shift ? -10000 : roof ? 0.4 : key.startsWith('maxSpacing') ? 200 : key.startsWith('minRoofInset') ? 100 : 0;
    settings[key] = number(shift && input[key] === undefined ? 0 : input[key], key, min, roof ? 100 : 10000);
  }
  if (data.supplier !== 'ja' && data.supplier !== 'trina') throw new Error('方案商无效。');
  const roof=validateRoof(data.roof,settings.length,settings.width);
  const spec = MODULES.find(item => item.power === data.modulePower);
  if (!spec) throw new Error('不支持的组件功率。');
  const angle = number(data.angle, 'angle', -180, 180);
  if (typeof data.ownerName !== 'string' || data.ownerName.length > 80) throw new Error('业主名称无效（最多 80 个字符）。');
  const ownerName = data.ownerName.trim() || '业主';
  const inputGrid = object(data.grid);
  if (inputGrid.mode !== 'auto' && inputGrid.mode !== 'manual') throw new Error('行列模式无效。');
  let gridMode: 'auto' | 'manual' = inputGrid.mode;
  const cols = number(inputGrid.cols, 'cols', inputGrid.mode === 'manual' ? 1 : 0, 120, true);
  const rows = number(inputGrid.rows, 'rows', inputGrid.mode === 'manual' ? 2 : 0, 120, true);
  const northRows = inputGrid.northRows === undefined ? undefined : number(inputGrid.northRows, 'northRows', 1, rows-1, true);
  if (inputGrid.mode === 'auto') {
    const counts = initialCounts(settings, spec, roof);
    if (counts.cols !== cols || counts.rows !== rows) {
      if ((rules.roofInsetMode !== 'distributed' || roof) && cols >= 1 && rows >= 2) gridMode = 'manual';
      else throw new Error('自动排布行列与方案参数不一致。');
    }
    if (rules.roofInsetMode !== 'distributed' && cols >= 1 && rows >= 2) gridMode = 'manual';
  }
  if (!Array.isArray(data.hiddenSlots) || data.hiddenSlots.length > cols * rows) throw new Error('隐藏组件列表无效。');
  const indexes = data.hiddenSlots.map(id => {
    if (typeof id !== 'string') throw new Error('隐藏组件位置无效。');
    return slotIndex(id, cols, rows, northRows);
  });
  if (new Set(indexes).size !== indexes.length) throw new Error('隐藏组件位置重复。');
  if(roof && indexes.length) {
    const eligible=new Set(createLayout(settings,spec,cols,rows,northRows,roof).slots.map(slot=>slot.id));
    if(indexes.some(index=>!eligible.has(slotId(index,cols,rows,northRows)))) throw new Error('隐藏组件超出屋面的可排布范围。');
  }
  indexes.sort((a, b) => a - b);
  const result:DesignDocument={ format: 'solar-canopy-design', version: 1, settings, supplier: data.supplier, ownerName, modulePower: spec.power, angle,
    grid: { cols, rows, mode: gridMode, ...(northRows === undefined ? {} : { northRows }) }, hiddenSlots: indexes.map(i => slotId(i, cols, rows, northRows)), rules: { ...RULES }, ...(roof?{roof}:{}) };
  if(data.version===2) {
    if(!Array.isArray(data.houses) || data.houses.length<2 || data.houses.length>20) throw new Error('多房屋方案需要 2–20 栋房屋。');
    const houses:HouseDesign[]=data.houses.map(raw=>{
      const house=object(raw);
      if(typeof house.id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(house.id) || typeof house.name!=='string' || !house.name.trim() || house.name.length>40) throw new Error('房屋标识或名称无效。');
      const x=number(house.x,'房屋东西位置',-1000000,1000000),y=number(house.y,'房屋南北位置',-1000000,1000000);
      const item=validateDesign({...result,settings:house.settings,angle:house.angle,grid:house.grid,hiddenSlots:house.hiddenSlots,roof:house.roof});
      return {id:house.id,name:house.name.trim(),x,y,settings:item.settings,angle:item.angle,grid:item.grid,hiddenSlots:item.hiddenSlots,...(item.roof?{roof:item.roof}:{})};
    });
    if(new Set(houses.map(house=>house.id)).size!==houses.length) throw new Error('房屋标识重复。');
    const first=houses[0];
    return {...result,version:2,settings:first.settings,angle:first.angle,grid:first.grid,hiddenSlots:first.hiddenSlots,roof:first.roof,houses};
  }
  if(data.houses!==undefined) throw new Error('多房屋方案请使用版本 2。');
  return result;
}

export function serializeDesign(design: DesignDocument): string {
  return JSON.stringify(validateDesign(design), null, 2);
}
export function parseDesign(text: string): DesignDocument {
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) throw new Error('方案文件不能超过 512 KiB。');
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('文件不是有效的 JSON。'); }
  return validateDesign(data);
}

function base64(bytes: Uint8Array): string {
  let value = '';
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unbase64(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) throw new Error('分享链接编码无效。');
  const decoded = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(decoded, char => char.charCodeAt(0));
}
async function transform(bytes: Uint8Array, compress: boolean): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持压缩分享，请使用 JSON 下载或导入。');
  const stream = new Blob([new Uint8Array(bytes).buffer]).stream().pipeThrough(compress ? new CompressionStream('deflate') : new DecompressionStream('deflate'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > MAX_PACKED_BYTES) { await reader.cancel(); throw new Error('分享数据超出长度限制。'); }
    chunks.push(part.value);
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

export async function encodeDesign(raw: DesignDocument): Promise<string> {
  const data = validateDesign(raw);
  if(data.houses) {
    const houses=await Promise.all(data.houses.map(async house=>[house.id,house.name,house.x,house.y,await encodeDesign({...data,...house,version:1,houses:undefined})]));
    const token=`2.${base64(await transform(new TextEncoder().encode(JSON.stringify(houses)),true))}`;
    if(token.length>MAX_TOKEN_LENGTH) throw new Error('分享数据超出长度限制，请减少方案中的组件数量。');
    return token;
  }
  const bits = new Uint8Array(Math.ceil(data.grid.cols * data.grid.rows / 8));
  for (const id of data.hiddenSlots) { const index = slotIndex(id, data.grid.cols, data.grid.rows, data.grid.northRows); bits[index >> 3] |= 1 << (index % 8); }
  const grid = [data.grid.cols, data.grid.rows, data.grid.mode === 'manual' ? 1 : 0];
  if (data.grid.northRows !== undefined) grid.push(data.grid.northRows);
  const packed: unknown[] = [1, keys.map(key => data.settings[key]), data.modulePower, data.supplier === 'ja' ? 0 : 1, data.angle,
    grid, data.hiddenSlots.length ? base64(bits) : '', [GAP, SLOPE, POST_SIZE, RULES.roofInsetMode], data.ownerName];
  if(data.roof) packed.push(data.roof);
  return `1.${base64(await transform(new TextEncoder().encode(JSON.stringify(packed)), true))}`;
}
export async function decodeDesign(token: string): Promise<DesignDocument> {
  try {
    if (token.length > MAX_TOKEN_LENGTH || !/^[12]\./.test(token)) throw new Error('分享链接版本或长度无效。');
    const decoded = await transform(unbase64(token.slice(2)), false);
    const packed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded));
    if(token.startsWith('2.')) {
      if(!Array.isArray(packed) || packed.length<2 || packed.length>20) throw new Error('多房屋分享数据无效。');
      const entries=await Promise.all(packed.map(async raw=>{
        if(!Array.isArray(raw) || raw.length!==5 || typeof raw[4]!=='string' || !raw[4].startsWith('1.')) throw new Error('房屋分享数据无效。');
        return {raw,design:await decodeDesign(raw[4])};
      }));
      const first=entries[0].design;
      if(entries.some(({design})=>design.supplier!==first.supplier || design.modulePower!==first.modulePower || design.ownerName!==first.ownerName)) throw new Error('多房屋方案的组件或业主信息不一致。');
      return validateDesign({...first,version:2,houses:entries.map(({raw,design})=>({id:raw[0],name:raw[1],x:raw[2],y:raw[3],settings:design.settings,angle:design.angle,grid:design.grid,hiddenSlots:design.hiddenSlots,roof:design.roof}))});
    }
    if (!Array.isArray(packed) || ![9,10].includes(packed.length) || packed[0] !== 1 || !Array.isArray(packed[1]) || ![keys.length, keys.length-2, keys.length-4].includes(packed[1].length) || !Array.isArray(packed[5]) || ![3, 4].includes(packed[5].length) || !Array.isArray(packed[7]) || ![3, 4].includes(packed[7].length) || typeof packed[6] !== 'string') throw new Error('分享数据结构无效。');
    const cols = number(packed[5][0], 'cols', 0, 120, true);
    const rows = number(packed[5][1], 'rows', 0, 120, true);
    const northRows = packed[5][3] === undefined ? undefined : number(packed[5][3], 'northRows', 1, rows-1, true);
    if (![0, 1].includes(packed[3]) || ![0, 1].includes(packed[5][2])) throw new Error('分享数据选项无效。');
    const bits = unbase64(packed[6]);
    if (bits.length !== 0 && bits.length !== Math.ceil(cols * rows / 8)) throw new Error('分享的隐藏组件数据无效。');
    const hiddenSlots: string[] = [];
    for (let index = 0; index < bits.length * 8; index++) if (bits[index >> 3] & (1 << (index % 8))) {
      if (index >= cols * rows) throw new Error('隐藏组件超出分享阵列范围。');
      hiddenSlots.push(slotId(index, cols, rows, northRows));
    }
    return validateDesign({ format: 'solar-canopy-design', version: 1, settings: Object.fromEntries(keys.map((key, i) => [key, packed[1][i]])), ownerName: packed[8],
      modulePower: packed[2], supplier: packed[3] === 0 ? 'ja' : 'trina', angle: packed[4], grid: { cols, rows, mode: packed[5][2] === 1 ? 'manual' : 'auto', northRows },
      hiddenSlots, rules: { gapMm: packed[7][0], tiltDeg: packed[7][1], postSizeMm: packed[7][2], roofInsetMode: packed[7][3] }, roof:packed[9] });
  } catch (error) {
    if (error instanceof Error && /分享|方案|组件|参数|规则|行列/.test(error.message)) throw error;
    throw new Error('分享链接损坏或不完整。');
  }
}
export async function shareLink(design: DesignDocument, currentUrl: string): Promise<string> {
  const url = new URL('https://yotooapp.com/arraydesign/');
  url.searchParams.set('design', await encodeDesign(design));
  return url.href;
}




