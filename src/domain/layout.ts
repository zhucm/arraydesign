import { GAP, POST_SIZE, projectedHeight, type ModuleSpec } from './modules';
import { solveAxis } from './columns';
import { lRoofPosts, polygonRoofPosts, polygonRoofRects, polygonSlotOnRoof, roofAxisOffset, roofPoints, roofRects, slotOnRoof, validateRoof, type RoofShape } from './roof';

export interface Settings {
  length: number;
  width: number;
  maxSpacingX: number;
  maxSpacingY: number;
  maxEdgeX: number;
  maxEdgeY: number;
  minRoofInsetEast: number;
  minRoofInsetWest: number;
  minRoofInsetSouth: number;
  minRoofInsetNorth: number;
  arrayShiftX: number;
  arrayShiftY: number;
  arrayLeftInset?: number;
  arrayBottomInset?: number;
}
export interface Slot { id: string; x: number; y: number; row: number; col: number; side: 'north' | 'south' }

export function validateSettings(settings: Settings): string[] {
  const errors: string[] = [];
  for (const [name, value] of [['阵列左边距', settings.arrayLeftInset], ['阵列下边距', settings.arrayBottomInset]] as const) {
    if (value !== undefined && (!Number.isFinite(value) || Math.abs(value) > 10000)) errors.push(`${name}请输入 -10000–10000 mm。`);
  }
  if (![settings.arrayShiftX, settings.arrayShiftY].every(n => Number.isFinite(n) && Math.abs(n) <= 10000)) errors.push('阵列偏移量请输入 -10000–10000 mm。');
  if (![settings.length, settings.width].every(n => Number.isFinite(n) && n >= 0.4 && n <= 100)) errors.push('房屋长宽请输入 0.4–100 m。');
  if (![settings.maxSpacingX, settings.maxSpacingY].every(n => Number.isFinite(n) && n >= 200 && n <= 10000)) errors.push('立柱最大间距请输入 200–10000 mm。');
  if (![settings.maxEdgeX, settings.maxEdgeY].every(n => Number.isFinite(n) && n >= 0 && n <= 10000)) errors.push('立柱最大边距请输入 0–10000 mm。');
  for (const [name, inset] of [['东', settings.minRoofInsetEast], ['西', settings.minRoofInsetWest], ['南', settings.minRoofInsetSouth], ['北', settings.minRoofInsetNorth]] as const) {
    if (!Number.isFinite(inset) || inset < POST_SIZE / 2 || inset > 10000) errors.push(`${name}边距请输入 100–10000 mm，按立柱中心测量。`);
  }
  if (settings.length * 1000 - settings.minRoofInsetEast - settings.minRoofInsetWest < POST_SIZE - 1e-7) errors.push('东西边距之和过大，屋内至少需保留 200 mm 布柱跨度。');
  if (settings.width * 1000 - settings.minRoofInsetSouth - settings.minRoofInsetNorth < POST_SIZE - 1e-7) errors.push('南北边距之和过大，屋内至少需保留 200 mm 布柱跨度。');
  return errors;
}

export function initialCounts(settings: Settings, spec: ModuleSpec, roof?: RoofShape) {
  if (validateSettings(settings).length) return { cols: 0, rows: 0 };
  try { validateRoof(roof,settings.length,settings.width); } catch { return {cols:0,rows:0}; }
  let cols = Math.max(0, Math.floor((settings.length * 1000 - settings.minRoofInsetEast - settings.minRoofInsetWest + 2 * settings.maxEdgeX + GAP + 1e-7) / (spec.width + GAP)));
  let rows = Math.max(0, Math.floor((settings.width * 1000 - settings.minRoofInsetSouth - settings.minRoofInsetNorth + 2 * settings.maxEdgeY + GAP + 1e-7) / (projectedHeight(spec) + GAP)));
  while (cols > 0 && solveAxis(settings.length * 1000, cols * spec.width + (cols-1) * GAP, settings.maxSpacingX, settings.maxEdgeX, settings.minRoofInsetWest, settings.minRoofInsetEast).error) cols--;
  while (rows > 0 && solveAxis(settings.width * 1000, rows * projectedHeight(spec) + (rows-1) * GAP, settings.maxSpacingY, settings.maxEdgeY, settings.minRoofInsetNorth, settings.minRoofInsetSouth).error) rows--;
  if(roof?.kind==='l') {
    let alignedCols=cols,alignedRows=rows;
    while(alignedCols>0 && roofAxisOffset(settings,roof,'x',alignedCols*spec.width+(alignedCols-1)*GAP,spec.width,GAP,alignedCols)===null) alignedCols--;
    while(alignedRows>0 && roofAxisOffset(settings,roof,'y',alignedRows*projectedHeight(spec)+(alignedRows-1)*GAP,projectedHeight(spec),GAP,alignedRows)===null) alignedRows--;
    if(alignedCols>0) cols=alignedCols;
    if(alignedRows>0) rows=alignedRows;
  }
  return { cols, rows };
}

export function createLayout(settings: Settings, spec: ModuleSpec, cols: number, rows: number, ridgeNorthRows?: number, roof?: RoofShape) {
  const panelHeight = projectedHeight(spec);
  const arrayWidth = cols > 0 ? cols * spec.width + (cols - 1) * GAP : 0;
  const arrayHeight = rows > 0 ? rows * panelHeight + (rows - 1) * GAP : 0;
  const northRows = rows < 2 ? Math.floor(rows/2) : Math.max(1, Math.min(rows-1, Math.round(ridgeNorthRows ?? Math.floor(rows/2))));
  const southRows = rows-northRows;
  const automaticX = solveAxis(settings.length * 1000, arrayWidth, settings.maxSpacingX, settings.maxEdgeX, settings.minRoofInsetWest, settings.minRoofInsetEast);
  const automaticY = solveAxis(settings.width * 1000, arrayHeight, settings.maxSpacingY, settings.maxEdgeY, settings.minRoofInsetNorth, settings.minRoofInsetSouth);
  const alignedX=roof?.kind==='l'?(roofAxisOffset(settings,roof,'x',arrayWidth,spec.width,GAP,cols) ?? roofAxisOffset(settings,roof,'x',arrayWidth,spec.width,GAP,cols,true)):null;
  const alignedY=roof?.kind==='l'?(roofAxisOffset(settings,roof,'y',arrayHeight,panelHeight,GAP,rows) ?? roofAxisOffset(settings,roof,'y',arrayHeight,panelHeight,GAP,rows,true)):null;
  const requestedX = settings.arrayLeftInset === undefined ? (alignedX ?? automaticX.arrayOffset)+settings.arrayShiftX : -settings.length*1000/2+settings.arrayLeftInset+arrayWidth/2;
  const requestedY = settings.arrayBottomInset === undefined ? (alignedY ?? automaticY.arrayOffset)+settings.arrayShiftY : settings.width*1000/2-settings.arrayBottomInset-arrayHeight/2;
  const xPosts = solveAxis(settings.length * 1000, arrayWidth, settings.maxSpacingX, settings.maxEdgeX, settings.minRoofInsetWest, settings.minRoofInsetEast, requestedX);
  const yPosts = solveAxis(settings.width * 1000, arrayHeight, settings.maxSpacingY, settings.maxEdgeY, settings.minRoofInsetNorth, settings.minRoofInsetSouth, requestedY);
  const arrayOffsetX = xPosts.arrayOffset;
  const arrayOffsetY = yPosts.arrayOffset;
  const polygonRects=roof?.kind==='polygon'?polygonRoofRects(settings,roof):null;
  const slots: Slot[] = [];
  for (let row = 0; row < rows; row++) {
    const side = row < northRows ? 'north' : 'south';
    const depth = side === 'north' ? northRows - row - 1 : row - northRows;
    for (let col = 0; col < cols; col++) {
      const slot:Slot={
      id: `${side}:${depth}:${col}`, row, col, side,
      x: arrayOffsetX - arrayWidth / 2 + col * (spec.width + GAP),
      y: arrayOffsetY - arrayHeight / 2 + row * (panelHeight + GAP),
      };
      if(!roof || (roof.kind==='l'?slotOnRoof(slot,spec.width,panelHeight,settings,roof):polygonSlotOnRoof(slot,spec.width,panelHeight,settings,roof,polygonRects!))) slots.push(slot);
    }
  }
  const roofPosts=roof?.kind==='polygon' ? polygonRoofPosts(settings,roof,slots,spec.width,panelHeight) : roof?.kind==='l' ? lRoofPosts(settings,roof,slots,spec.width,panelHeight,{
    west:xPosts.roofInsetStart || settings.minRoofInsetWest,east:xPosts.roofInsetEnd || settings.minRoofInsetEast,
    north:yPosts.roofInsetStart || settings.minRoofInsetNorth,south:yPosts.roofInsetEnd || settings.minRoofInsetSouth,
  }) : null;
  return {
    arrayWidth, arrayHeight, arrayOffsetX, arrayOffsetY,
    arrayLeftInset: settings.length*1000/2+arrayOffsetX-arrayWidth/2,
    arrayBottomInset: settings.width*1000/2-arrayOffsetY-arrayHeight/2,
    ridgeY: arrayOffsetY-arrayHeight/2+northRows*(panelHeight+GAP)-GAP/2,
    panelHeight, northRows, southRows, slots, xPosts, yPosts,
    roofKind:roof?.kind ?? null,
    roofPoints:roof ? roofPoints(settings,roof) : null,
    roofCut:roof?.kind==='l' ? roofRects(settings,roof).cut : null,
    posts:roofPosts?.posts ?? xPosts.positions.flatMap(x=>yPosts.positions.map(y=>({x,y}))),
    postGroups:roofPosts?.groups ?? [],
    geometryErrors:roofPosts?.errors ?? [],
  };
}

export type Layout = ReturnType<typeof createLayout>;
export function ridgeRowsAtPosition(layout: Layout, y: number): number {
  const rows = layout.northRows+layout.southRows;
  return Math.max(1, Math.min(rows-1, Math.round((y-layout.arrayOffsetY+layout.arrayHeight/2+GAP/2)/(layout.panelHeight+GAP))));
}
export function capacity(slots: Slot[], hidden: Set<string>, power: number) {
  const installed = slots.filter(slot => !hidden.has(slot.id)).length;
  return { installed, hidden: slots.length - installed, kw: installed * power / 1000 };
}
export function installedCountsBySlope(slots: Slot[], hidden: Set<string>) {
  return slots.reduce((counts, slot) => {
    if (!hidden.has(slot.id)) counts[slot.side]++;
    return counts;
  }, { north: 0, south: 0 });
}
