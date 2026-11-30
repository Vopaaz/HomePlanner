import { distance } from '../../domain/geometry.ts';
import type { Point } from '../../domain/geometry.ts';

interface RotationDrag {
  center: Point;
  initialDeg: number;
  firstPointerDeg: number;
  lastPointerDeg: number;
  turns: number;
  rotationDeg: number;
}

function heading(point: Point, center: Point): number {
  return Math.atan2(point.y - center.y, point.x - center.x) * 180 / Math.PI;
}

export function beginRotation(center: Point, pointer: Point, initialDeg: number): RotationDrag {
  const firstPointerDeg = heading(pointer, center);
  return { center, initialDeg, firstPointerDeg, lastPointerDeg: firstPointerDeg, turns: 0, rotationDeg: initialDeg };
}

export function advanceRotation(drag: RotationDrag, pointer: Point, deadZone: number): RotationDrag {
  if (distance(pointer, drag.center) < deadZone) return drag;

  const lastPointerDeg = heading(pointer, drag.center);
  const change = lastPointerDeg - drag.lastPointerDeg;
  let turns = drag.turns;
  if (change > 180) turns -= 1;
  if (change < -180) turns += 1;
  return {
    ...drag, lastPointerDeg, turns,
    rotationDeg: drag.initialDeg + (lastPointerDeg - drag.firstPointerDeg + turns * 360),
  };
}
