import { validateDesign, type DesignDocument } from './design';
import { createLayout } from './layout';
import { MODULES } from './modules';

export const SAVED_DESIGNS_KEY = 'solar-canopy.saved-designs.v1';
export interface SavedDesign {
  id: string;
  savedAt: number;
  design: DesignDocument;
}
type LocalStore = Pick<Storage, 'getItem' | 'setItem'>;

export function matchingSavedDesignId(items: SavedDesign[], current: DesignDocument): string | null {
  try {
    const snapshot=JSON.stringify(validateDesign(current));
    return items.find(item=>JSON.stringify(item.design)===snapshot)?.id ?? null;
  } catch {return null;}
}

export function savedDesignName(design: DesignDocument): string {
  const supplier = design.supplier === 'ja' ? '晶澳' : '天合';
  const count = (design.houses??[design]).reduce((sum,house)=>sum+(house.roof ? createLayout(house.settings,MODULES.find(spec=>spec.power===design.modulePower)!,house.grid.cols,house.grid.rows,house.grid.northRows,house.roof).slots.length : house.grid.cols*house.grid.rows)-house.hiddenSlots.length,0);
  return `${supplier}-${design.ownerName}-${count}块-${design.modulePower}W`;
}

export function readSavedDesigns(storage: Pick<LocalStore, 'getItem'>): SavedDesign[] {
  const raw = storage.getItem(SAVED_DESIGNS_KEY);
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) throw new Error();
    return data.slice(0, 10).map(item => {
      if (!item || typeof item.id !== 'string' || typeof item.savedAt !== 'number' || !Number.isFinite(item.savedAt)) throw new Error();
      return { id: item.id, savedAt: item.savedAt, design: validateDesign(item.design) };
    });
  } catch { throw new Error('本地方案记录无法读取，已有记录已保留。'); }
}

export function saveLocalDesign(storage: LocalStore, raw: DesignDocument, currentId: string | null = null): { items: SavedDesign[]; updated: boolean } {
  const design = validateDesign(raw);
  const previous = readSavedDesigns(storage);
  const name = savedDesignName(design);
  const existing = previous.find(item => item.id === currentId) ?? previous.find(item => savedDesignName(item.design) === name);
  const saved = { id: existing?.id ?? crypto.randomUUID(), savedAt: Date.now(), design };
  const next = [saved, ...previous.filter(item => item.id !== saved.id && savedDesignName(item.design) !== name)].slice(0, 10);
  storage.setItem(SAVED_DESIGNS_KEY, JSON.stringify(next));
  return { items: next, updated: !!existing };
}

export function deleteLocalDesign(storage: LocalStore, id: string): SavedDesign[] {
  const previous = readSavedDesigns(storage);
  const next = previous.filter(item => item.id !== id);
  if (next.length !== previous.length) storage.setItem(SAVED_DESIGNS_KEY, JSON.stringify(next));
  return next;
}
