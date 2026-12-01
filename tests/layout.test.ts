import test from 'node:test';
import assert from 'node:assert/strict';
import { solveAxis } from '../src/domain/columns.ts';
import { capacity, createLayout, initialCounts, installedCountsBySlope, ridgeRowsAtPosition, validateSettings, type Settings } from '../src/domain/layout.ts';
import { GAP, MODULES, POST_SIZE, projectedHeight } from '../src/domain/modules.ts';
import { DEFAULT_SETTINGS, SUPPLIER_EDGE_X, SUPPLIER_SPACING_X, SUPPLIER_EDGE_Y, SUPPLIER_SPACING_Y } from '../src/domain/design.ts';

const settings: Settings = { length: 12, width: 8, maxSpacingX: 4000, maxSpacingY: 3600, maxEdgeX: 1500, maxEdgeY: 1500, minRoofInsetEast: 100, minRoofInsetWest: 100, minRoofInsetSouth: 100, minRoofInsetNorth: 100, arrayShiftX: 0, arrayShiftY: 0 };
const spec = MODULES[1];
const close = (a: number, b: number) => assert.ok(Math.abs(a-b) < 1e-6, `${a} != ${b}`);

test('两坡组件数量只统计实际安装，隐藏与屋脊调整后总数一致', () => {
  for (const northRows of [1, 2, 4]) {
    const layout = createLayout(settings, spec, 7, 5, northRows);
    const hidden = new Set([layout.slots[0].id, layout.slots.at(-1)!.id]);
    const counts = installedCountsBySlope(layout.slots, hidden);
    assert.equal(counts.north, northRows*7-1);
    assert.equal(counts.south, (5-northRows)*7-1);
    assert.equal(counts.north+counts.south, capacity(layout.slots, hidden, spec.power).installed);
  }
});

test('屋脊默认偶数平分、奇数南坡多一排，始终位于排缝中心', () => {
  for (let rows=2; rows<=9; rows++) {
    const layout = createLayout(settings, spec, 3, rows);
    assert.equal(layout.northRows, Math.floor(rows/2));
    assert.equal(layout.southRows, Math.ceil(rows/2));
    const north = layout.slots.find(slot => slot.row === layout.northRows-1)!;
    const south = layout.slots.find(slot => slot.row === layout.northRows)!;
    close(layout.ridgeY, (north.y+layout.panelHeight+south.y)/2);
  }
});

test('屋脊吸附到相邻排缝，两坡至少一排，移动分界保持阵列和柱网坐标', () => {
  const input = { ...settings, arrayShiftY: -250 };
  const base = createLayout(input, spec, 3, 5);
  const pitch = base.panelHeight+GAP;
  assert.equal(ridgeRowsAtPosition(base, base.ridgeY+pitch*0.49), 2);
  assert.equal(ridgeRowsAtPosition(base, base.ridgeY+pitch*0.51), 3);
  assert.equal(ridgeRowsAtPosition(base, -1e9), 1);
  assert.equal(ridgeRowsAtPosition(base, 1e9), 4);
  for (let split=1; split<5; split++) {
    const layout = createLayout(input, spec, 3, 5, split);
    assert.equal(layout.northRows, split);
    assert.equal(layout.southRows, 5-split);
    close(layout.ridgeY-base.ridgeY, (split-base.northRows)*pitch);
    assert.deepEqual(layout.xPosts, base.xPosts);
    assert.deepEqual(layout.yPosts, base.yPosts);
    assert.deepEqual(layout.slots.map(({ x, y }) => [x, y]), base.slots.map(({ x, y }) => [x, y]));
  }
  assert.equal(createLayout(input, spec, 3, 3, 4).northRows, 2);
});

test('阵列左边距和下边距从房屋对应边缘定位，改变行列后仍使用设定边距', () => {
  const input = { ...DEFAULT_SETTINGS, length: 9, width: 14.5, minRoofInsetWest: 1100, minRoofInsetEast: 500, arrayLeftInset: 843, arrayBottomInset: -400 };
  for (const [cols, rows] of [[7, 7], [8, 6]]) {
    const layout = createLayout(input, spec, cols, rows);
    close(layout.slots[0].x + 4500, 843);
    close(7250 - (layout.slots.at(-1)!.y+layout.panelHeight), -400);
    close(layout.arrayLeftInset, 843);
    close(layout.arrayBottomInset, -400);
    close(layout.xPosts.roofInsetStart, 1100);
    close(layout.xPosts.roofInsetEnd, 500);
  }
  const layout = createLayout(input, spec, 7, 7);
  close(layout.xPosts.edgeStart, 257);
  close(layout.xPosts.edgeEnd, 1500);
  const aligned = createLayout({ ...input, arrayLeftInset: 0, arrayBottomInset: 0 }, spec, 7, 7);
  close(aligned.arrayLeftInset, 0);
  close(aligned.arrayBottomInset, 0);
  assert.ok(validateSettings({ ...input, arrayLeftInset: NaN }).length);
});

test('四侧最小边距生效，阵列偏移不移动已布置的柱网', () => {
  const input = { ...DEFAULT_SETTINGS, length: 9, width: 14.5, minRoofInsetEast: 400, minRoofInsetWest: 100, minRoofInsetNorth: 500, minRoofInsetSouth: 900 };
  const original = createLayout(input, spec, 7, 7);
  const shifted = createLayout({ ...input, arrayShiftX: 843, arrayShiftY: -700 }, spec, 7, 7);
  assert.deepEqual(shifted.xPosts.positions, original.xPosts.positions);
  assert.deepEqual(shifted.yPosts.positions, original.yPosts.positions);
  assert.ok(shifted.xPosts.positions.length >= 2);
  assert.ok(shifted.xPosts.spacing <= input.maxSpacingX);
  assert.ok(shifted.xPosts.roofInsetStart >= 100);
  assert.ok(shifted.xPosts.roofInsetEnd >= 400);
  close(shifted.xPosts.roofInsetStart-100, shifted.xPosts.roofInsetEnd-400);
  close(shifted.yPosts.roofInsetStart-500, shifted.yPosts.roofInsetEnd-900);
  close(shifted.xPosts.edgeStart, shifted.xPosts.positions[0] - shifted.slots[0].x);
  assert.ok(shifted.xPosts.error);
});

test('阵列偏移同步作用于组件和边界，柱网继续满足屋边和悬挑约束', () => {
  const module = MODULES.find(item => item.power === 790)!;
  const counts = initialCounts(DEFAULT_SETTINGS, module);
  const original = createLayout(DEFAULT_SETTINGS, module, counts.cols, counts.rows);
  const shifted = createLayout({ ...DEFAULT_SETTINGS, arrayShiftX: 100, arrayShiftY: -200 }, module, counts.cols, counts.rows);
  close(shifted.arrayOffsetX, original.arrayOffsetX+100);
  close(shifted.arrayOffsetY, original.arrayOffsetY-200);
  close(shifted.slots[0].x, original.slots[0].x+100);
  close(shifted.slots[0].y, original.slots[0].y-200);
  assert.deepEqual(shifted.slots.map(slot => slot.id), original.slots.map(slot => slot.id));
  assert.deepEqual(shifted.xPosts.positions, original.xPosts.positions);
  assert.deepEqual(shifted.yPosts.positions, original.yPosts.positions);
  for (const [axis, maxEdge, maxSpacing] of [[shifted.xPosts, 1500, 3700], [shifted.yPosts, 2000, 4000]] as const) {
    assert.equal(axis.error, null);
    assert.ok(axis.edgeStart >= 0 && axis.edgeStart <= maxEdge+1e-7);
    assert.ok(axis.edgeEnd >= 0 && axis.edgeEnd <= maxEdge+1e-7);
    assert.ok(axis.roofInsetStart >= 100-1e-7 && axis.roofInsetEnd >= 100-1e-7);
    assert.ok(axis.spacing <= maxSpacing+1e-7);
  }
});

test('偏移在自动求得的非同心位置上叠加，不被自动居中抵消', () => {
  const input = { ...settings, length: 14.7, width: 8.2, minRoofInsetSouth: 720 };
  const counts = initialCounts(input, spec);
  const original = createLayout(input, spec, counts.cols, counts.rows);
  assert.ok(original.arrayOffsetY < -200);
  const shifted = createLayout({ ...input, arrayShiftY: -10 }, spec, counts.cols, counts.rows);
  close(shifted.arrayOffsetY, original.arrayOffsetY-10);
  assert.equal(shifted.yPosts.error, null);
});

test('偏移超限保留指定位置、真实边距及参考柱网', () => {
  const module = MODULES.find(item => item.power === 790)!;
  const counts = initialCounts(DEFAULT_SETTINGS, module);
  const shifted = createLayout({ ...DEFAULT_SETTINGS, arrayShiftX: 2000 }, module, counts.cols, counts.rows);
  close(shifted.arrayOffsetX, 2000);
  assert.match(shifted.xPosts.error!, /偏移|固定立柱/);
  assert.ok(shifted.xPosts.positions.length > 0);
  assert.ok(shifted.xPosts.edgeEnd > 1500);
  assert.ok(shifted.xPosts.roofInsetStart >= 100 && shifted.xPosts.roofInsetEnd >= 100);
  assert.ok(validateSettings({ ...DEFAULT_SETTINGS, arrayShiftY: 10001 }).length > 0);
});

test('晶澳东西悬挑 1500 mm、柱距 3700 mm，天合保留原约束', () => {
  const module = MODULES.find(item => item.power === 790)!;
  const counts = initialCounts(DEFAULT_SETTINGS, module);
  assert.equal(counts.cols, 11);
  const layout = createLayout(DEFAULT_SETTINGS, module, counts.cols, counts.rows);
  assert.equal(layout.xPosts.error, null);
  assert.ok(layout.xPosts.spacing <= 3700);
  assert.ok(layout.xPosts.edgeStart > 800 && layout.xPosts.edgeStart <= 1500);
  const trina = { ...DEFAULT_SETTINGS, maxEdgeX: SUPPLIER_EDGE_X.trina, maxSpacingX: SUPPLIER_SPACING_X.trina };
  assert.equal(initialCounts(trina, module).cols, 10);
  assert.equal(trina.maxSpacingX, 4000);
});

test('晶澳南北悬挑 2000 mm 可增加排数，天合仍按 1500 mm 约束', () => {
  const module = MODULES.find(item => item.power === 790)!;
  const ja = { ...DEFAULT_SETTINGS, width: 10 };
  const jaCounts = initialCounts(ja, module);
  assert.equal(jaCounts.rows, 5);
  const layout = createLayout(ja, module, jaCounts.cols, jaCounts.rows);
  assert.equal(layout.yPosts.error, null);
  assert.ok(layout.yPosts.edgeStart > 1500 && layout.yPosts.edgeStart <= 2000);
  const trina = { ...ja, maxEdgeY: SUPPLIER_EDGE_Y.trina, maxSpacingY: SUPPLIER_SPACING_Y.trina };
  assert.equal(initialCounts(trina, module).rows, 4);
});

test('590 W 组件按 1134 × 2465 mm 生成阵列与额定容量', () => {
  const module = MODULES.find(item => item.power === 590)!;
  const config = { ...settings, maxEdgeX: 800, maxSpacingY: 4000 };
  const counts = initialCounts(config, module);
  assert.deepEqual(counts, { cols: 11, rows: 4 });
  const layout = createLayout(config, module, counts.cols, counts.rows);
  close(layout.arrayWidth, 12534);
  assert.ok(projectedHeight(module) > 2455 && projectedHeight(module) < 2456);
  close(capacity(layout.slots, new Set(), 590).kw, 25.96);
});

test('长边按 5 度投影，初始最大阵列允许超出屋顶', () => {
  close(projectedHeight(spec), 2586.12143624617);
  const counts = initialCounts(settings, spec);
  assert.deepEqual(counts, { cols: 11, rows: 4 });
  const layout = createLayout(settings, spec, counts.cols, counts.rows);
  close(layout.arrayWidth, 14393);
  close(layout.arrayHeight, 10362.4857449847);
  close(layout.slots[1].x - layout.slots[0].x - spec.width, 6);
  assert.ok(layout.arrayWidth > settings.length*1000);
  assert.ok(layout.arrayHeight > settings.width*1000);
  assert.equal(layout.xPosts.error, null);
  assert.equal(layout.yPosts.error, null);
  assert.ok(createLayout(settings, spec, counts.cols+1, counts.rows).xPosts.error);
  assert.ok(createLayout(settings, spec, counts.cols, counts.rows+1).yPosts.error);
  assert.deepEqual(initialCounts(settings, MODULES[0]), { cols: 12, rows: 4 });
  assert.ok(createLayout(settings, MODULES[0], 13, 4).xPosts.error);
});

test('奇数行南坡多一行，对称退距时阵列默认居中且保留 6 mm 行缝', () => {
  const layout = createLayout(settings, spec, 3, 5);
  assert.equal(layout.northRows, 2);
  assert.equal(layout.southRows, 3);
  const northLast = layout.slots.find(slot => slot.row === 1)!;
  const southFirst = layout.slots.find(slot => slot.row === 2)!;
  close(southFirst.y - northLast.y - layout.panelHeight, GAP);
  close(layout.slots[0].y, -layout.arrayHeight/2);
  close(layout.slots.at(-1)!.y + layout.panelHeight, layout.arrayHeight/2);
  assert.equal(layout.slots.filter(slot => slot.side === 'north').length, 6);
  assert.equal(layout.slots.filter(slot => slot.side === 'south').length, 9);
});

test('隐藏只影响安装数与额定容量，切换同尺寸功率不影响排布', () => {
  const layout = createLayout(settings, spec, 11, 4);
  const hidden = new Set(layout.slots.slice(0, 2).map(slot => slot.id));
  assert.deepEqual(capacity(layout.slots, hidden, 780), { installed: 42, hidden: 2, kw: 32.76 });
  assert.deepEqual(capacity(layout.slots, hidden, 790), { installed: 42, hidden: 2, kw: 33.18 });
  assert.deepEqual(createLayout(settings, MODULES[3], 11, 4), layout);
  close(capacity(layout.slots, new Set(layout.slots.map(slot => slot.id)), 780).kw, 0);
  assert.equal(capacity(layout.slots, new Set(), 780).installed, 44);
});

test('增减行时，坡面内未移除的位置拥有稳定标识', () => {
  const a = createLayout(settings, spec, 3, 4);
  const b = createLayout(settings, spec, 3, 5);
  const ids = new Set(b.slots.map(slot => slot.id));
  assert.ok(a.slots.every(slot => ids.has(slot.id)));
  const c = createLayout(settings, spec, 3, 6);
  assert.ok(b.slots.every(slot => c.slots.some(other => other.id === slot.id)));
});

test('柱体落在屋顶内，中心间距、对称性和四边距离同时满足', () => {
  for (const length of [0.4, 2, 5, 12, 30, 100]) for (const width of [0.4, 4, 8, 13, 50]) for (const module of MODULES) {
    const input = { ...settings, length, width };
    const counts = initialCounts(input, module);
    const layout = createLayout(input, module, counts.cols, counts.rows);
    if (counts.rows < 2 || counts.cols < 1) continue;
    for (const [posts, roof, array, spacing, edge] of [[layout.xPosts, length*1000, layout.arrayWidth, input.maxSpacingX, input.maxEdgeX], [layout.yPosts, width*1000, layout.arrayHeight, input.maxSpacingY, input.maxEdgeY]] as const) {
      assert.equal(posts.error, null);
      assert.ok(Number.isInteger(posts.spacing));
      assert.ok(posts.spacing <= spacing + 1e-6);
      assert.ok(posts.spacing >= POST_SIZE - 1e-6);
      assert.ok(posts.edgeStart <= edge + 1e-6);
      assert.ok(posts.edgeEnd <= edge + 1e-6);
      assert.ok(posts.roofInsetStart >= POST_SIZE/2 - 1e-6);
      assert.ok(posts.roofInsetEnd >= POST_SIZE/2 - 1e-6);
      close(posts.positions[0] + posts.positions.at(-1)!, 0);
      close(array/2 + posts.positions[0], posts.edgeStart);
      close(roof/2 + posts.positions[0], posts.roofInsetStart);
      for (let i=1; i<posts.positions.length; i++) close(posts.positions[i]-posts.positions[i-1], posts.spacing);
    }
  }
});

test('优先按最大柱距布柱，剩余尺寸在两侧最小边距之外平分', () => {
  const posts = solveAxis(12000, 8000, 4000, 1500, 500, 100);
  assert.equal(posts.error, null);
  assert.equal(posts.positions.length, 3);
  close(posts.spacing, 4000);
  close(posts.roofInsetStart, 2200);
  close(posts.roofInsetEnd, 1800);
  assert.ok(posts.roofInsetStart >= 500 && posts.roofInsetEnd >= 100);
});

test('11.5 m 屋面南北柱距用整数毫米，余量回到两侧边距', () => {
  const posts=solveAxis(11500,12955,4000,2000,450,500);
  assert.equal(posts.error,null);
  assert.equal(posts.positions.length,4);
  assert.equal(posts.spacing,3516);
  assert.equal(posts.roofInsetStart,451);
  assert.equal(posts.roofInsetEnd,501);
  assert.deepEqual(posts.positions,[-5299,-1783,1733,5249]);
});

test('临界悬挑可行，增加 1 mm 即失败；柱距超限时增加柱数', () => {
  assert.equal(solveAxis(12000, 14800, 4000, 1500).error, null);
  assert.match(solveAxis(12000, 14801, 4000, 1500).error!, /超限/);
  assert.equal(solveAxis(10000, 11000, 4000, 1500).positions.length, 3);
  assert.equal(solveAxis(10000, 11001, 4000, 1500).positions.length, 4);
  assert.equal(solveAxis(8200, 9000, 4000, 1500).positions.length, 3);
  assert.equal(solveAxis(8201, 9000, 4000, 1500).positions.length, 3);
  assert.ok(solveAxis(100, 100, 4000, 1500).error);
  assert.ok(solveAxis(1000, 1000, 100, 1500).error);
});

test('无效输入不进入几何计算', () => {
  assert.ok(validateSettings({ ...settings, length: NaN }).length);
  assert.ok(validateSettings({ ...settings, width: -1 }).length);
  assert.ok(validateSettings({ ...settings, maxEdgeX: -1 }).length);
  assert.deepEqual(initialCounts({ ...settings, length: NaN }, spec), { cols: 0, rows: 0 });
});

test('挑檐退距同时约束自动阵列和两个方向的柱网', () => {
  const input = { ...settings, minRoofInsetEast: 500, minRoofInsetWest: 500, minRoofInsetSouth: 700, minRoofInsetNorth: 700 };
  const counts = initialCounts(input, spec);
  assert.deepEqual(counts, { cols: 10, rows: 3 });
  const layout = createLayout(input, spec, counts.cols, counts.rows);
  assert.equal(layout.xPosts.error, null);
  assert.equal(layout.yPosts.error, null);
  close(layout.xPosts.roofInsetStart, 501);
  close(layout.xPosts.roofInsetEnd, 501);
  close(layout.yPosts.roofInsetStart, 700);
  close(layout.yPosts.roofInsetEnd, 700);
  close(layout.xPosts.positions[0], -5499);
  close(layout.xPosts.positions.at(-1)!, 5499);
  close(layout.yPosts.positions[0], -3300);
  close(layout.yPosts.positions.at(-1)!, 3300);
  assert.ok(layout.xPosts.edgeStart <= input.maxEdgeX);
  assert.ok(layout.yPosts.edgeStart <= input.maxEdgeY);
  assert.ok(layout.xPosts.spacing <= input.maxSpacingX);
  assert.ok(layout.yPosts.spacing <= input.maxSpacingY);
  assert.ok(createLayout(input, spec, counts.cols+1, counts.rows).xPosts.error);
  assert.ok(createLayout(input, spec, counts.cols, counts.rows+1).yPosts.error);
});

test('退距生效后临界悬挑仍严格校验，过大退距明确报错', () => {
  const exact = solveAxis(12000, 14000, 4000, 1500, 500);
  assert.equal(exact.error, null);
  close(exact.edgeStart, 1500);
  close(exact.roofInsetStart, 500);
  assert.match(solveAxis(12000, 14001, 4000, 1500, 500).error!, /悬挑超限/);
  assert.match(solveAxis(12000, 1000, 4000, 1500, 6000).error!, /退距.*过大/);
  assert.match(solveAxis(12000, 1000, 4000, 1500, 99).error!, /退距至少/);
  assert.ok(validateSettings({ ...settings, minRoofInsetWest: 99 }).length);
  assert.ok(validateSettings({ ...settings, minRoofInsetNorth: NaN }).length);
  assert.ok(validateSettings({ ...settings, minRoofInsetWest: 6000, minRoofInsetEast: 6000 }).some(error => error.includes('东西边距之和过大')));
  assert.ok(validateSettings({ ...settings, minRoofInsetNorth: 4000, minRoofInsetSouth: 4000 }).some(error => error.includes('南北边距之和过大')));
  assert.deepEqual(initialCounts({ ...settings, minRoofInsetWest: 6000, minRoofInsetEast: 6000 }, spec), { cols: 0, rows: 0 });
});

test('不同屋顶和退距下立柱始终避开四周禁布区域', () => {
  for (const length of [2, 5, 12, 30]) for (const insetX of [100, 400, 800]) for (const insetY of [100, 500, 900]) {
    const input = { ...settings, length, minRoofInsetWest: insetX, minRoofInsetEast: insetX, minRoofInsetNorth: insetY, minRoofInsetSouth: insetY };
    const counts = initialCounts(input, spec);
    if (counts.cols < 1 || counts.rows < 2) continue;
    const layout = createLayout(input, spec, counts.cols, counts.rows);
    for (const [posts, roof, inset, edge, spacing] of [[layout.xPosts, length*1000, insetX, input.maxEdgeX, input.maxSpacingX], [layout.yPosts, input.width*1000, insetY, input.maxEdgeY, input.maxSpacingY]] as const) {
      assert.equal(posts.error, null);
      assert.ok(posts.roofInsetStart >= inset - 1e-6);
      assert.ok(posts.roofInsetEnd >= inset - 1e-6);
      assert.ok(posts.edgeStart <= edge + 1e-6);
      assert.ok(posts.edgeEnd <= edge + 1e-6);
      assert.ok(posts.spacing <= spacing + 1e-6);
      close(posts.positions[0] + posts.positions.at(-1)!, 0);
      assert.ok(posts.positions.every(position => position >= -roof/2+inset-1e-6 && position <= roof/2-inset+1e-6));
    }
  }
});

test('东、西、南、北退距独立生效，分别求解阵列和柱网位置', () => {
  const input = { ...settings, minRoofInsetEast: 200, minRoofInsetWest: 500, minRoofInsetSouth: 300, minRoofInsetNorth: 700 };
  const counts = initialCounts(input, spec);
  assert.deepEqual(counts, { cols: 10, rows: 3 });
  const layout = createLayout(input, spec, counts.cols, counts.rows);
  assert.equal(layout.xPosts.error, null);
  assert.equal(layout.yPosts.error, null);
  close(layout.xPosts.roofInsetStart, 501);
  close(layout.xPosts.roofInsetEnd, 201);
  close(layout.yPosts.roofInsetStart, 700);
  close(layout.yPosts.roofInsetEnd, 300);
  close(layout.xPosts.edgeStart, 1043);
  close(layout.xPosts.edgeEnd, 743);
  assert.notEqual(layout.yPosts.edgeStart, layout.yPosts.edgeEnd);
  close(layout.slots[0].x, layout.arrayOffsetX-layout.arrayWidth/2);
  close(layout.slots[0].y, layout.arrayOffsetY-layout.arrayHeight/2);
  assert.ok(layout.xPosts.spacing <= input.maxSpacingX);
  assert.ok(layout.yPosts.spacing <= input.maxSpacingY);
});

test('交换两侧退距得到镜像柱网，允许阵列平移满足两侧悬挑', () => {
  const a = solveAxis(12000, 13075, 4000, 1500, 500, 200);
  const b = solveAxis(12000, 13075, 4000, 1500, 200, 500);
  assert.equal(a.error, null);
  assert.equal(b.error, null);
  a.positions.forEach((position, i) => close(position + b.positions.at(-i-1)!, 0));
  close(a.edgeStart, b.edgeEnd);
  close(a.roofInsetStart, b.roofInsetEnd);
  const shifted = solveAxis(12000, 14383, 4000, 1500, 500, 100);
  const mirrored = solveAxis(12000, 14383, 4000, 1500, 100, 500);
  assert.equal(shifted.error, null);
  assert.equal(mirrored.error, null);
  close(shifted.arrayOffset, 191.5);
  close(shifted.arrayOffset + mirrored.arrayOffset, 0);
  close(shifted.edgeStart, 1500);
  close(shifted.edgeEnd, 1483);
  assert.equal(solveAxis(12000, 13075, 4000, 1500, 500, 100).error, null);
});

test('不对称退距组合同时满足四边范围、组件边距及均匀柱距', () => {
  for (const length of [5, 12, 30]) for (const west of [100, 500, 900]) for (const east of [100, 300, 700]) for (const north of [100, 600]) for (const south of [100, 400]) {
    const input = { ...settings, length, minRoofInsetEast: east, minRoofInsetWest: west, minRoofInsetNorth: north, minRoofInsetSouth: south };
    const counts = initialCounts(input, spec);
    if (counts.cols < 1 || counts.rows < 2) continue;
    const layout = createLayout(input, spec, counts.cols, counts.rows);
    for (const [posts, insetStart, insetEnd, maxEdge, maxSpacing] of [[layout.xPosts, west, east, input.maxEdgeX, input.maxSpacingX], [layout.yPosts, north, south, input.maxEdgeY, input.maxSpacingY]] as const) {
      assert.equal(posts.error, null);
      assert.ok(posts.roofInsetStart >= insetStart - 1e-6);
      assert.ok(posts.roofInsetEnd >= insetEnd - 1e-6);
      assert.ok(posts.edgeStart >= -1e-6 && posts.edgeStart <= maxEdge + 1e-6);
      assert.ok(posts.edgeEnd >= -1e-6 && posts.edgeEnd <= maxEdge + 1e-6);
      assert.ok(posts.spacing >= POST_SIZE - 1e-6 && posts.spacing <= maxSpacing + 1e-6);
      for (let i=1; i<posts.positions.length; i++) close(posts.positions[i]-posts.positions[i-1], posts.spacing);
    }
  }
});

test('原先固定居中造成的南侧超限可通过平移阵列消除', () => {
  const input = { ...settings, length: 14.7, width: 8.2, minRoofInsetSouth: 600 };
  const layout = createLayout(input, spec, 13, 4);
  assert.equal(layout.xPosts.error, null);
  assert.equal(layout.yPosts.error, null);
  assert.equal(layout.yPosts.positions.length, 4);
  close(layout.yPosts.roofInsetStart, 100);
  close(layout.yPosts.roofInsetEnd, 600);
  close(layout.arrayOffsetY, -181.242872492343);
  close(layout.yPosts.edgeStart, 1362.485744984686);
  close(layout.yPosts.edgeEnd, 1500);
  assert.ok(layout.yPosts.spacing <= input.maxSpacingY);
  assert.ok(layout.yPosts.edgeStart <= input.maxEdgeY);
  assert.ok(layout.yPosts.edgeEnd <= input.maxEdgeY + 1e-6);
});

test('东西南北同时超限时预览保留两个方向的真实边距', () => {
  const layout = createLayout(settings, spec, 12, 5);
  for (const [posts, maxSpacing, maxEdge] of [[layout.xPosts, settings.maxSpacingX, settings.maxEdgeX], [layout.yPosts, settings.maxSpacingY, settings.maxEdgeY]] as const) {
    assert.match(posts.error!, /悬挑超限/);
    assert.ok(posts.positions.length >= 2);
    assert.ok(posts.positions.every(Number.isFinite));
    assert.ok(posts.roofInsetStart >= 100 - 1e-6);
    assert.ok(posts.roofInsetEnd >= 100 - 1e-6);
    assert.ok(posts.spacing >= POST_SIZE - 1e-6 && posts.spacing <= maxSpacing + 1e-6);
    assert.ok(posts.edgeStart > maxEdge);
    assert.ok(posts.edgeEnd > maxEdge);
  }
});

test('参考柱网不伪造无效位置，也不产生柱体重叠', () => {
  assert.equal(solveAxis(12000, 14000, NaN, 1500, 100, 100).positions.length, 0);
  assert.equal(solveAxis(12000, 14000, 4000, 1500, 6000, 6000).positions.length, 0);
  const narrow = solveAxis(401, 3000, 200, 0, 100, 100);
  assert.ok(narrow.error);
  assert.equal(narrow.positions.length, 2);
  close(narrow.spacing, 200);
  close(narrow.roofInsetStart, 100.5);
  close(narrow.roofInsetEnd, 100.5);
  const preview = solveAxis(401, 3000, 201, 0, 100, 100);
  assert.equal(preview.positions.length, 2);
  close(preview.spacing, 201);
  close(preview.roofInsetStart, 100);
  close(preview.roofInsetEnd, 100);
});

test('14.7 × 8.2 m、南边距 720 mm 可自动装 4 排，向北平移约 300 mm', () => {
  const input = { ...settings, length: 14.7, width: 8.2, minRoofInsetSouth: 720 };
  const counts = initialCounts(input, spec);
  assert.deepEqual(counts, { cols: 13, rows: 4 });
  const layout = createLayout(input, spec, counts.cols, counts.rows);
  assert.equal(layout.xPosts.error, null);
  assert.equal(layout.yPosts.error, null);
  close(layout.arrayOffsetX, 0);
  close(layout.arrayOffsetY, -301.242872492343);
  close(layout.yPosts.edgeStart, 1482.485744984686);
  close(layout.yPosts.edgeEnd, 1500);
  close(layout.yPosts.roofInsetStart, 100);
  close(layout.yPosts.roofInsetEnd, 720);
  close(layout.yPosts.spacing, 2460);
  assert.deepEqual(layout.yPosts.positions, [-4000, -1540, 920, 3380]);
  close(layout.slots[0].y, -5482.485744984686);
  close(layout.slots.at(-1)!.y + layout.panelHeight, 4880);
  close(capacity(layout.slots, new Set(), spec.power).kw, 40.56);
  assert.ok(createLayout(input, spec, counts.cols, counts.rows+1).yPosts.error);
  assert.equal(initialCounts({ ...input, minRoofInsetNorth: 130 }, spec).rows, 3);
});

test('平移后的边界和柱坐标使用同一坐标系，保留组件标识', () => {
  const base = createLayout(settings, spec, 11, 4);
  const moved = createLayout({ ...settings, minRoofInsetSouth: 720 }, spec, 11, 4);
  assert.notEqual(moved.arrayOffsetY, 0);
  assert.deepEqual(base.slots.map(slot => slot.id), moved.slots.map(slot => slot.id));
  moved.slots.forEach((slot, i) => close(slot.y-base.slots[i].y, moved.arrayOffsetY));
  close(moved.yPosts.positions[0] - moved.slots[0].y, moved.yPosts.edgeStart);
  close(moved.slots.at(-1)!.y + moved.panelHeight - moved.yPosts.positions.at(-1)!, moved.yPosts.edgeEnd);
  const oneSide = createLayout({ ...settings, minRoofInsetWest: 10000 }, spec, 1, 4);
  assert.ok(oneSide.xPosts.positions.length >= 2);
  assert.ok(oneSide.xPosts.roofInsetStart >= 10000);
  assert.ok(oneSide.xPosts.roofInsetEnd >= 100);
  close(oneSide.xPosts.roofInsetStart-10000, oneSide.xPosts.roofInsetEnd-100);
});

test('可平移的自动排布也检查柱体不重叠，不接受虚假的最大行列', () => {
  const input = { ...settings, length: 0.401, maxSpacingX: 200, maxEdgeX: 466.5 };
  assert.equal(initialCounts(input, MODULES[0]).cols, 0);
});

test('东西悬挑 800 mm、南北柱距 4000 mm 的默认组合正确计算组件和立柱', () => {
  const input = { ...settings, length: 14.7, width: 8.2, minRoofInsetSouth: 720, maxEdgeX: 800, maxSpacingY: 4000 };
  const counts = initialCounts(input, spec);
  assert.deepEqual(counts, { cols: 12, rows: 4 });
  const layout = createLayout(input, spec, counts.cols, counts.rows);
  assert.equal(layout.xPosts.error, null);
  assert.equal(layout.yPosts.error, null);
  close(layout.xPosts.edgeStart, 601);
  close(layout.xPosts.edgeEnd, 601);
  close(layout.yPosts.edgeStart, 1482.485744984686);
  close(layout.yPosts.edgeEnd, 1500);
  close(layout.yPosts.spacing, 3690);
  assert.equal(layout.yPosts.positions.length, 3);
  assert.equal(layout.xPosts.positions.length * layout.yPosts.positions.length, 15);
  close(capacity(layout.slots, new Set(), spec.power).kw, 37.44);
  const trina = createLayout({ ...input, maxSpacingY: 3600 }, spec, counts.cols, counts.rows);
  assert.equal(trina.yPosts.error, null);
  assert.equal(trina.yPosts.positions.length, 4);
  close(trina.yPosts.spacing, 2460);
});

