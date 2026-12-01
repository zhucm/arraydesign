import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultDesign, validateDesign } from '../src/domain/design.ts';
import { matchingSavedDesignId, readSavedDesigns, saveLocalDesign, deleteLocalDesign, savedDesignName, SAVED_DESIGNS_KEY } from '../src/domain/savedDesigns.ts';

function memoryStore() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

test('当前方案按完整内容匹配，未保存或修改后的方案不默认匹配第一条', () => {
  const storage=memoryStore();
  const first=defaultDesign();first.ownerName='方案甲';
  const firstSaved=saveLocalDesign(storage,first).items[0];
  const second=defaultDesign();second.ownerName='方案乙';
  const items=saveLocalDesign(storage,second).items;
  assert.equal(matchingSavedDesignId(items,first),firstSaved.id);
  assert.equal(matchingSavedDesignId(items,second),items[0].id);
  assert.equal(matchingSavedDesignId(items,defaultDesign()),null);
  const modified=structuredClone(first);modified.hiddenSlots=['north:0:0'];
  assert.equal(matchingSavedDesignId(items,modified),null);
  const updated=saveLocalDesign(storage,modified,firstSaved.id).items;
  assert.equal(matchingSavedDesignId(updated,modified),firstSaved.id);
  assert.equal(matchingSavedDesignId(updated,first),null);
  modified.settings.length=NaN;
  assert.equal(matchingSavedDesignId(updated,modified),null);
});

test('保存后刷新读取可完整恢复方案，结构沿用 JSON 方案格式', () => {
  const storage = memoryStore();
  const design = defaultDesign();
  design.ownerName = '测试业主';
  design.supplier = 'trina';
  design.modulePower = 590;
  design.angle = -90;
  design.grid = { cols: 3, rows: 3, mode: 'manual' };
  design.hiddenSlots = ['north:0:0', 'south:1:2'];
  design.settings.minRoofInsetSouth = 720;
  design.settings.arrayShiftX = 100;
  design.settings.arrayShiftY = -200;
  saveLocalDesign(storage, design);
  assert.deepEqual(readSavedDesigns(storage)[0].design, validateDesign(design));
  assert.equal(savedDesignName(readSavedDesigns(storage)[0].design), '天合-测试业主-7块-590W');
  design.ownerName = '保存后修改';
  assert.equal(readSavedDesigns(storage)[0].design.ownerName, '测试业主');
});

test('每次保存最新置顶，超过 10 条只保留最近 10 条', () => {
  const storage = memoryStore();
  for (let i = 0; i < 12; i++) saveLocalDesign(storage, { ...defaultDesign(), ownerName: `业主${i}` });
  const list = readSavedDesigns(storage);
  assert.equal(list.length, 10);
  assert.equal(list[0].design.ownerName, '业主11');
  assert.equal(list[9].design.ownerName, '业主2');
  assert.equal(new Set(list.map(item => item.id)).size, 10);
});

test('本地保存并重新读取手动屋脊时，保留分坡和隐藏位置', () => {
  const storage = memoryStore();
  const design = defaultDesign();
  design.grid = { cols: 3, rows: 5, mode: 'manual', northRows: 4 };
  design.hiddenSlots = ['north:3:0', 'south:0:2'];
  const first = saveLocalDesign(storage, design);
  assert.deepEqual(readSavedDesigns(storage)[0].design, validateDesign(design));
  const updated = { ...design, grid: { ...design.grid, northRows: 1 }, hiddenSlots: ['north:0:0', 'south:3:2'] };
  saveLocalDesign(storage, updated, first.items[0].id);
  assert.equal(readSavedDesigns(storage).length, 1);
  assert.deepEqual(readSavedDesigns(storage)[0].design, validateDesign(updated));
});

test('重复保存及同名方案覆盖更新，不增加记录数', () => {
  const storage = memoryStore();
  const first = saveLocalDesign(storage, defaultDesign());
  assert.equal(first.updated, false);
  const second = saveLocalDesign(storage, { ...defaultDesign(), angle: 90 });
  assert.equal(second.updated, true);
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].id, first.items[0].id);
  assert.equal(readSavedDesigns(storage)[0].design.angle, 90);
});

test('加载后修改名称、功率和排布仍更新原记录，更新后置顶', () => {
  const storage = memoryStore();
  const original = saveLocalDesign(storage, { ...defaultDesign(), ownerName: '原方案' });
  saveLocalDesign(storage, { ...defaultDesign(), ownerName: '另一方案' });
  const edited = { ...defaultDesign(), ownerName: '修改名称', modulePower: 590, angle: -90, grid: { cols: 6, rows: 5, mode: 'manual' as const }, hiddenSlots: ['north:0:0'] };
  const result = saveLocalDesign(storage, edited, original.items[0].id);
  assert.equal(result.updated, true);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].id, original.items[0].id);
  assert.deepEqual(readSavedDesigns(storage)[0].design, validateDesign(edited));
  assert.equal(result.items[1].design.ownerName, '另一方案');
});

test('更新后与已有记录同名时合并重复项', () => {
  const storage = memoryStore();
  const original = saveLocalDesign(storage, { ...defaultDesign(), ownerName: '甲' });
  saveLocalDesign(storage, { ...defaultDesign(), ownerName: '乙' });
  const result = saveLocalDesign(storage, { ...defaultDesign(), ownerName: '乙' }, original.items[0].id);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, original.items[0].id);
});

test('保存遇到存储限制或无效方案时保留已有记录', () => {
  const storage = memoryStore();
  saveLocalDesign(storage, defaultDesign());
  const original = storage.getItem(SAVED_DESIGNS_KEY);
  assert.throws(() => saveLocalDesign({ ...storage, setItem: () => { throw new Error('quota'); } }, defaultDesign()), /quota/);
  assert.throws(() => saveLocalDesign(storage, { ...defaultDesign(), modulePower: 0 }));
  assert.equal(storage.getItem(SAVED_DESIGNS_KEY), original);
});

test('损坏的本地方案不会被下一次保存静默覆盖', () => {
  const storage = memoryStore();
  assert.deepEqual(readSavedDesigns(storage), []);
  storage.setItem(SAVED_DESIGNS_KEY, '{broken');
  assert.throws(() => readSavedDesigns(storage), /无法读取/);
  assert.throws(() => saveLocalDesign(storage, defaultDesign()), /无法读取/);
  assert.equal(storage.getItem(SAVED_DESIGNS_KEY), '{broken');
});

test('删除指定方案保留其他记录，刷新读取后仍已删除', () => {
  const storage = memoryStore();
  const first = saveLocalDesign(storage, { ...defaultDesign(), ownerName: '甲' });
  const second = saveLocalDesign(storage, { ...defaultDesign(), ownerName: '乙' });
  const remaining = deleteLocalDesign(storage, first.items[0].id);
  assert.deepEqual(remaining, [second.items[0]]);
  assert.deepEqual(readSavedDesigns(storage), remaining);
  assert.deepEqual(deleteLocalDesign(storage, remaining[0].id), []);
  assert.deepEqual(readSavedDesigns(storage), []);
});

test('删除写入失败时不改变已有记录，不存在的记录不触发写入', () => {
  const storage = memoryStore();
  const saved = saveLocalDesign(storage, defaultDesign());
  const original = storage.getItem(SAVED_DESIGNS_KEY);
  const blocked = { ...storage, setItem: () => { throw new Error('denied'); } };
  assert.throws(() => deleteLocalDesign(blocked, saved.items[0].id), /denied/);
  assert.equal(storage.getItem(SAVED_DESIGNS_KEY), original);
  assert.deepEqual(deleteLocalDesign(blocked, 'not-found'), saved.items);
});
