import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import { defaultDesign, validateDesign, serializeDesign, parseDesign, encodeDesign, decodeDesign, shareLink, MAX_JSON_BYTES } from '../src/domain/design.ts';

function personalized() {
  const data = defaultDesign();
  data.settings = { length: 14.7, width: 8.2, minRoofInsetEast: 280, minRoofInsetWest: 390, minRoofInsetSouth: 720, minRoofInsetNorth: 100, maxEdgeX: 800, maxEdgeY: 1500, maxSpacingX: 3800, maxSpacingY: 3500, arrayShiftX: 0, arrayShiftY: 0 };
  data.supplier = 'trina';
  data.modulePower = 785;
  data.angle = -37;
  data.grid = { cols: 12, rows: 5, mode: 'manual' };
  data.hiddenSlots = ['south:2:11', 'north:1:0', 'south:0:6'];
  return data;
}

test('阵列正负偏移可通过 JSON 和分享链接完整还原', async () => {
  const data = personalized();
  data.settings.arrayShiftX = 250;
  data.settings.arrayShiftY = -300;
  assert.deepEqual(parseDesign(serializeDesign(data)), validateDesign(data));
  assert.deepEqual(await decodeDesign(await encodeDesign(data)), validateDesign(data));
  assert.throws(() => validateDesign({ ...data, settings: { ...data.settings, arrayShiftX: 10001 } }));
});

test('阵列左边距和下边距可通过 JSON 和分享完整还原，包括零值和负值', async () => {
  for (const value of [0, 843, -400]) {
    const data = personalized();
    data.settings.arrayLeftInset = value;
    data.settings.arrayBottomInset = value === 0 ? 0 : -value;
    assert.deepEqual(parseDesign(serializeDesign(data)), validateDesign(data));
    assert.deepEqual(await decodeDesign(await encodeDesign(data)), validateDesign(data));
  }
});

test('旧 JSON 和旧分享链接缺少偏移值时自动补零', async () => {
  const data = defaultDesign();
  const legacy = JSON.parse(JSON.stringify(data));
  delete legacy.settings.arrayShiftX;
  delete legacy.settings.arrayShiftY;
  assert.deepEqual(parseDesign(JSON.stringify(legacy)), data);
  const token = await encodeDesign(data);
  const packed = JSON.parse(inflateSync(Buffer.from(token.slice(2), 'base64url')).toString());
  packed[1] = packed[1].slice(0, 10);
  const oldToken = '1.'+deflateSync(JSON.stringify(packed)).toString('base64url');
  assert.deepEqual(await decodeDesign(oldToken), data);
});

test('590 W 方案支持 JSON 保存与分享还原', async () => {
  const data = personalized();
  data.modulePower = 590;
  assert.deepEqual(parseDesign(serializeDesign(data)), validateDesign(data));
  assert.deepEqual(await decodeDesign(await encodeDesign(data)), validateDesign(data));
});

test('旧规则自动方案保留原行列和隐藏组件，并转换为新柱网规则', async () => {
  const legacy = JSON.parse(JSON.stringify(defaultDesign()));
  delete legacy.rules.roofInsetMode;
  legacy.settings.maxEdgeX = 0;
  legacy.grid = { cols: 9, rows: 4, mode: 'auto' };
  legacy.hiddenSlots = ['north:0:0'];
  const restored = parseDesign(JSON.stringify(legacy));
  assert.deepEqual(restored.grid, { cols: 9, rows: 4, mode: 'manual' });
  assert.deepEqual(restored.hiddenSlots, legacy.hiddenSlots);
  assert.equal(restored.rules.roofInsetMode, 'distributed');
  const token = await encodeDesign(restored);
  const packed = JSON.parse(inflateSync(Buffer.from(token.slice(2), 'base64url')).toString());
  assert.equal(packed[7][3], 'distributed');
  packed[5][2] = 0;
  packed[7] = packed[7].slice(0, 3);
  const oldToken = '1.'+deflateSync(JSON.stringify(packed)).toString('base64url');
  assert.deepEqual(await decodeDesign(oldToken), restored);
});

test('新设计和重置方案默认使用 790 W，且自动排布可保存', async () => {
  const data = defaultDesign();
  assert.equal(data.modulePower, 790);
  assert.deepEqual(await decodeDesign(await encodeDesign(data)), data);
});

test('手动屋脊与跨默认坡面范围的隐藏组件可完整保存、分享和还原', async () => {
  const automatic = defaultDesign();
  automatic.grid.northRows = 1;
  automatic.hiddenSlots = ['south:2:0'];
  assert.deepEqual(await decodeDesign(await encodeDesign(automatic)), validateDesign(automatic));
  const data = personalized();
  data.grid.northRows = 4;
  data.hiddenSlots = ['north:3:0', 'north:2:6', 'south:0:11'];
  const expected = validateDesign(data);
  assert.deepEqual(parseDesign(serializeDesign(data)), expected);
  assert.deepEqual(await decodeDesign(await encodeDesign(data)), expected);
  for (const northRows of [0, 5, 2.5, NaN]) {
    assert.throws(() => validateDesign({ ...data, grid: { ...data.grid, northRows } }));
  }
  assert.throws(() => validateDesign({ ...data, hiddenSlots: ['south:1:0'] }));
});

test('JSON 完整还原独立退距、自定义柱距、方案商、手动行列、朝向及隐藏组件', () => {
  const data = personalized();
  assert.deepEqual(parseDesign('\uFEFF' + serializeDesign(data)), validateDesign(data));
  assert.equal(parseDesign(serializeDesign(data)).settings.maxSpacingY, 3500);
});

test('压缩链接只使用 design 参数并完整还原个性化方案', async () => {
  const data = personalized();
  const url = new URL(await shareLink(data, 'https://example.com/planner/?old=1#section'));
  assert.deepEqual([...url.searchParams.keys()], ['design']);
  assert.equal(url.origin, 'https://yotooapp.com');
  assert.equal(url.pathname, '/arraydesign/');
  assert.equal(url.hash, '');
  assert.deepEqual(await decodeDesign(url.searchParams.get('design')!), validateDesign(data));
  assert.ok(url.href.length < 1000);
});

test('几何超限的参考方案仍可导入和分享', async () => {
  const data = personalized();
  data.settings.width = 1;
  data.settings.minRoofInsetSouth = 720;
  assert.deepEqual(await decodeDesign(await encodeDesign(data)), validateDesign(data));
});

test('拒绝损坏 JSON、未知版本、规则不兼容、参数越界及无效隐藏位置', () => {
  assert.throws(() => parseDesign('{'), /JSON/);
  assert.throws(() => parseDesign(' '.repeat(MAX_JSON_BYTES + 1)), /512/);
  for (const change of [
    { version: 2 }, { supplier: 'unknown' }, { modulePower: 800 }, { angle: Infinity },
    { settings: { ...defaultDesign().settings, length: 0 } },
    { rules: { gapMm: 5, tiltDeg: 5, postSizeMm: 200 } },
    { grid: { cols: 2.5, rows: 4, mode: 'manual' } },
    { hiddenSlots: ['north:0:0', 'north:0:0'] },
    { hiddenSlots: ['south:999:0'] }, { hiddenSlots: ['south:0:999'] },
  ]) assert.throws(() => validateDesign({ ...defaultDesign(), ...change }));
});

test('自动行列必须与参数一致；超小屋顶的空阵列仍可恢复', async () => {
  assert.throws(() => validateDesign({ ...defaultDesign(), grid: { cols: 1, rows: 2, mode: 'auto' } }), /自动/);
  const data = defaultDesign();
  data.settings.length = 0.4;
  data.settings.width = 0.4;
  data.settings.maxEdgeX = 0;
  data.settings.maxEdgeY = 0;
  data.grid = { cols: 0, rows: 0, mode: 'auto' };
  assert.deepEqual(await decodeDesign(await encodeDesign(data)), data);
});

test('最大阵列位图保留南北坡全部隐藏状态并控制链接长度', async () => {
  const data = personalized();
  data.grid = { cols: 120, rows: 120, mode: 'manual' };
  data.hiddenSlots = Array.from({ length: 14400 }, (_, i) => `${i < 7200 ? 'north' : 'south'}:${i < 7200 ? 59 - Math.floor(i / 120) : Math.floor(i / 120) - 60}:${i % 120}`);
  const token = await encodeDesign(data);
  assert.ok(token.length < 1000);
  assert.deepEqual(await decodeDesign(token), validateDesign(data));
});

test('损坏、截断及解压后超长的分享数据被拒绝', async () => {
  for (const token of ['', '2.abc', '1.!', '1.a', '1.' + 'a'.repeat(16000)]) await assert.rejects(decodeDesign(token));
  const token = await encodeDesign(personalized());
  await assert.rejects(decodeDesign(token.slice(0, -6)));
  const oversized = '1.' + deflateSync(' '.repeat(100000)).toString('base64url');
  await assert.rejects(decodeDesign(oversized), /长度/);
});

