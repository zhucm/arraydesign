export function orientationControls(angle: number) {
  const quarter = ((Math.floor((angle+45)/90) % 4)+4) % 4;
  const sides = ['minRoofInsetNorth', 'minRoofInsetEast', 'minRoofInsetSouth', 'minRoofInsetWest'] as const;
  const side = (index: number) => sides[(index-quarter+4)%4];
  const swapped = quarter%2 === 1;
  const directions = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  const slope = ((Math.round(angle/45)%8)+8)%8;
  return {
    quarter,
    firstSlope: directions[slope], secondSlope: directions[(slope+4)%8],
    slopeDirection: ['南北坡', '东北/西南坡', '东西坡', '东南/西北坡'][slope%4],
    west: side(3), east: side(1), north: side(0), south: side(2),
    horizontalCount: swapped ? 'rows' as const : 'cols' as const,
    verticalCount: swapped ? 'cols' as const : 'rows' as const,
    horizontalSpacing: swapped ? 'maxSpacingY' as const : 'maxSpacingX' as const,
    verticalSpacing: swapped ? 'maxSpacingX' as const : 'maxSpacingY' as const,
    horizontalEdge: swapped ? 'maxEdgeY' as const : 'maxEdgeX' as const,
    verticalEdge: swapped ? 'maxEdgeX' as const : 'maxEdgeY' as const,
    leftInset: swapped ? 'arrayBottomInset' as const : 'arrayLeftInset' as const,
    bottomInset: swapped ? 'arrayLeftInset' as const : 'arrayBottomInset' as const,
    reverseLeft: quarter === 2 || quarter === 3,
    reverseBottom: quarter === 1 || quarter === 2,
  };
}

export function ridgeLeaderGeometry(angle: number) {
  const radians = angle*Math.PI/180;
  const labelShiftX = 40*Math.sin(radians);
  const startX = 86*Math.cos(radians)-42*Math.sin(radians)-labelShiftX;
  const startY = 86*Math.sin(radians)+42*Math.cos(radians);
  const side = startX < 0 ? -1 : 1;
  return { startX, startY, labelShiftX, elbowX: side*56, underlineEndX: -side*26 };
}
