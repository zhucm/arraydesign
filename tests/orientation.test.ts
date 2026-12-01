import test from 'node:test';
import assert from 'node:assert/strict';
import { orientationControls, ridgeLeaderGeometry } from '../src/domain/orientation.ts';
import { createLayout } from '../src/domain/layout.ts';
import { DEFAULT_SETTINGS } from '../src/domain/design.ts';
import { MODULES } from '../src/domain/modules.ts';

test('俯视图坡向说明随旋转更新', () => {
  for (const [angle, expected] of [[0, '南北坡'], [90, '东西坡'], [-90, '东西坡'], [180, '南北坡'], [45, '东北/西南坡'], [-45, '东南/西北坡']] as const) {
    assert.equal(orientationControls(angle).slopeDirection, expected);
  }
});

test('屋脊引线旋转后从文字外侧折入，水平线覆盖标签下方', () => {
  for (const angle of [0, 45, 90, 135, 180, -45, -90, -135]) {
    const leader = ridgeLeaderGeometry(angle);
    assert.equal(Math.sign(leader.elbowX), Math.sign(leader.startX));
    assert.ok(Math.min(leader.elbowX, leader.underlineEndX) <= -24);
    assert.ok(Math.max(leader.elbowX, leader.underlineEndX) >= 24);
    const radians = angle*Math.PI/180;
    const localX = (leader.startX+leader.labelShiftX)*Math.cos(radians)+leader.startY*Math.sin(radians);
    const localY = -(leader.startX+leader.labelShiftX)*Math.sin(radians)+leader.startY*Math.cos(radians);
    assert.ok(Math.abs(localX-86)<1e-6);
    assert.ok(Math.abs(localY-42)<1e-6);
  }
  assert.equal(ridgeLeaderGeometry(90).elbowX, -56);
  assert.equal(ridgeLeaderGeometry(-90).elbowX, 56);
  assert.equal(ridgeLeaderGeometry(90).labelShiftX, 40);
  assert.ok(ridgeLeaderGeometry(90).elbowX > ridgeLeaderGeometry(90).startX);
  assert.ok(ridgeLeaderGeometry(-90).elbowX < ridgeLeaderGeometry(-90).startX);
});

test('顺时针旋转后原西侧 1100 mm 按实际方位显示，归正后复原', () => {
  const settings = { ...DEFAULT_SETTINGS, minRoofInsetWest: 1100, minRoofInsetEast: 500, minRoofInsetNorth: 300, minRoofInsetSouth: 700 };
  for (const [angle, direction] of [[0, 'west'], [90, 'north'], [180, 'east'], [-90, 'south']] as const) {
    const controls = orientationControls(angle);
    assert.equal(settings[controls[direction]], 1100);
    assert.equal(new Set([controls.west, controls.east, controls.north, controls.south]).size, 4);
  }
  assert.equal(orientationControls(0).west, 'minRoofInsetWest');
});

test('90° 时修改西边距控制旋转后的左侧立柱，行列和约束交换轴向', () => {
  const controls = orientationControls(90);
  assert.equal(controls.west, 'minRoofInsetSouth');
  const settings = { ...DEFAULT_SETTINGS, [controls.west]: 600 };
  const layout = createLayout(settings, MODULES[3], 10, 4);
  const worldWestPost = -layout.yPosts.positions.at(-1)!;
  assert.equal(worldWestPost + settings.width*1000/2, 600);
  assert.equal(controls.horizontalCount, 'rows');
  assert.equal(controls.verticalCount, 'cols');
  assert.equal(controls.horizontalSpacing, 'maxSpacingY');
  assert.equal(controls.verticalEdge, 'maxEdgeX');
});

test('四个直角下阵列左边距和下边距映射到对应边缘', () => {
  const layout = createLayout({ ...DEFAULT_SETTINGS, arrayLeftInset: 200, arrayBottomInset: 400 }, MODULES[3], 9, 3);
  const left = layout.arrayLeftInset;
  const right = DEFAULT_SETTINGS.length*1000-layout.arrayWidth-left;
  const bottom = layout.arrayBottomInset;
  const top = DEFAULT_SETTINGS.width*1000-layout.arrayHeight-bottom;
  for (const [angle, expectedLeft, expectedBottom] of [[0, left, bottom], [90, bottom, right], [180, right, top], [-90, top, left]]) {
    const controls = orientationControls(angle);
    const span = (key: 'arrayLeftInset' | 'arrayBottomInset') => key === 'arrayLeftInset' ? DEFAULT_SETTINGS.length*1000-layout.arrayWidth : DEFAULT_SETTINGS.width*1000-layout.arrayHeight;
    assert.equal(controls.reverseLeft ? span(controls.leftInset)-layout[controls.leftInset] : layout[controls.leftInset], expectedLeft);
    assert.equal(controls.reverseBottom ? span(controls.bottomInset)-layout[controls.bottomInset] : layout[controls.bottomInset], expectedBottom);
  }
});

test('旋转后设置阵列任意方位边距，均移动到对应房屋边缘并联动对侧', () => {
  const settings = { ...DEFAULT_SETTINGS, length: 9, width: 14.5 };
  const base = createLayout(settings, MODULES[3], 7, 7);
  for (const angle of [0, 90, 180, -90]) {
    const controls = orientationControls(angle);
    const horizontal = controls.horizontalCount === 'cols';
    const roofWidth = (horizontal ? settings.length : settings.width)*1000;
    const roofHeight = (horizontal ? settings.width : settings.length)*1000;
    for (const side of ['west', 'east', 'north', 'south'] as const) {
      const eastWest = side === 'west' || side === 'east';
      const key = eastWest ? controls.leftInset : controls.bottomInset;
      const reverse = eastWest ? controls.reverseLeft !== (side === 'east') : controls.reverseBottom !== (side === 'north');
      const span = key === 'arrayLeftInset' ? settings.length*1000-base.arrayWidth : settings.width*1000-base.arrayHeight;
      const layout = createLayout({ ...settings, [key]: reverse ? span-300 : 300 }, MODULES[3], 7, 7);
      const radians = angle*Math.PI/180;
      const corners = [-1, 1].flatMap(x => [-1, 1].map(y => {
        const localX = layout.arrayOffsetX+x*layout.arrayWidth/2;
        const localY = layout.arrayOffsetY+y*layout.arrayHeight/2;
        return { x: localX*Math.cos(radians)-localY*Math.sin(radians), y: localX*Math.sin(radians)+localY*Math.cos(radians) };
      }));
      const west = Math.min(...corners.map(point => point.x))+roofWidth/2;
      const east = roofWidth/2-Math.max(...corners.map(point => point.x));
      const north = Math.min(...corners.map(point => point.y))+roofHeight/2;
      const south = roofHeight/2-Math.max(...corners.map(point => point.y));
      assert.ok(Math.abs(({ west, east, north, south })[side]-300) < 1e-6);
      assert.deepEqual(layout.xPosts.positions, base.xPosts.positions);
      assert.deepEqual(layout.yPosts.positions, base.yPosts.positions);
    }
  }
});
