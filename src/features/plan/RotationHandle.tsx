import { RotateCw } from 'lucide-react';
import type { PointerEvent } from 'react';
import { getCompositeBounds, getFurnitureDrawingParts } from '../../domain/furniture';
import { distance } from '../../domain/geometry';
import type { ImageFit, Point, Size } from '../../domain/geometry';
import type { Furniture } from '../../domain/model';

interface RotationHandleProps {
  item: Furniture;
  center: Point;
  rotationDeg: number;
  cmPerPixel: number;
  fit: ImageFit;
  viewport: Size;
  onStart: (event: PointerEvent<HTMLDivElement>) => void;
  onRotate: (rotationDeg: number) => void;
}

const hitRadius = 18;

export function RotationHandle({ item, center, rotationDeg, cmPerPixel, fit, viewport, onStart, onRotate }: RotationHandleProps) {
  const bounds = getCompositeBounds(getFurnitureDrawingParts(item));
  if (!bounds) return null;

  const pivot = { x: fit.origin.x + center.x * fit.scale, y: fit.origin.y + center.y * fit.scale };
  const depth = -bounds.minY / cmPerPixel * fit.scale;
  const remainder = rotationDeg % 360;
  const angle = remainder * Math.PI / 180;
  const reach = depth + 26;
  const desired = { x: pivot.x + Math.sin(angle) * reach, y: pivot.y - Math.cos(angle) * reach };
  const handle = {
    x: Math.max(hitRadius, Math.min(viewport.width - hitRadius, desired.x)),
    y: Math.max(hitRadius, Math.min(viewport.height - hitRadius, desired.y)),
  };
  if (distance(pivot, handle) < 26) handle.x = pivot.x + (pivot.x <= viewport.width / 2 ? 32 : -32);

  const stemLength = distance(pivot, handle);
  const fraction = Math.min(depth, stemLength - 12) / stemLength;
  const start = { x: pivot.x + (handle.x - pivot.x) * fraction, y: pivot.y + (handle.y - pivot.y) * fraction };
  let angleOnDial = remainder;
  if (remainder < 0 || (remainder === 0 && rotationDeg > 0)) angleOnDial += 360;

  return (
    <>
      <svg className="plan-rotation-guide" width="100%" height="100%" aria-hidden="true">
        <line x1={start.x} y1={start.y} x2={handle.x} y2={handle.y} />
      </svg>
      <div
        className="plan-rotation-handle"
        style={{ left: handle.x, top: handle.y, width: 2 * hitRadius, height: 2 * hitRadius }}
        role="slider"
        tabIndex={0}
        title="拖动旋转"
        aria-label="旋转手柄"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={angleOnDial}
        onPointerDown={onStart}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 15 : 1;
          let next: number;
          switch (event.key) {
            case 'ArrowLeft':
            case 'ArrowDown': next = rotationDeg - step; break;
            case 'ArrowRight':
            case 'ArrowUp': next = rotationDeg + step; break;
            case 'Home': next = 0; break;
            case 'End': next = 360; break;
            default: return;
          }
          event.preventDefault();
          onRotate(next);
        }}
      >
        <span className="plan-rotation-knob"><RotateCw size={13} strokeWidth={2.2} aria-hidden="true" /></span>
      </div>
    </>
  );
}
