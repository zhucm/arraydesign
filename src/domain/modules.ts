export const GAP = 6;
export const POST_SIZE = 200;
export const SLOPE = 5;
export const MODULES = [
  { power: 725, width: 1134, height: 2382 },
  { power: 780, width: 1303, height: 2596 },
  { power: 785, width: 1303, height: 2596 },
  { power: 790, width: 1303, height: 2596 },
  { power: 590, width: 1134, height: 2465 },
] as const;

export type ModuleSpec = (typeof MODULES)[number];
export const projectedHeight = (spec: ModuleSpec) => spec.height * Math.cos(SLOPE * Math.PI / 180);
export const mm = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
