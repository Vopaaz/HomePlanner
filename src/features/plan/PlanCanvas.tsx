import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, RefObject } from 'react';
import {
  distance,
  fitImage,
  lengthFromCm,
  measurementLengthCm,
} from '../../domain/geometry';
import type { Point, Size } from '../../domain/geometry';
import { getFurnitureDrawingParts } from '../../domain/furniture';
import type { BasicFurnitureGeometry, Floorplan, Furniture, FurniturePlacement, Measurement } from '../../domain/model';
import { formatNumber } from '../../ui/format';
import { RotationHandle } from './RotationHandle';
import { advanceRotation, beginRotation } from './rotation';
import type { PlanMode, PlanView } from './types';

type Segment = Pick<Measurement, 'start' | 'end'>;

interface CanvasProps {
  plan: Floorplan;
  furniture: Furniture[];
  scale: number | null;
  view: PlanView;
  mode: PlanMode;
  selectedId: string | null;
  placingItem: Furniture | null;
  outlineDraft: Point[];
  segmentStart: Point | null;
  pendingLine: Segment | null;
  onCanvasPoint: (point: Point) => void;
  onFinishOutline: () => void;
  onOutlineChange: (points: Point[]) => void;
  onSelectPlacement: (id: string | null) => void;
  onMovePlacement: (id: string, point: Point) => void;
  onRotatePlacement: (id: string, rotationDeg: number) => void;
}

type Drag =
  | { kind: 'placement'; id: string; from: Point; offset: Point; point: Point }
  | { kind: 'vertex'; index: number; from: Point; point: Point }
  | { kind: 'rotation'; id: string; from: Point; rotation: ReturnType<typeof beginRotation> };

function useSize(ref: RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function pointList(points: Point[]): string {
  return points.map(({ x, y }) => `${x},${y}`).join(' ');
}

function FurnitureShape({ geometry }: { geometry: BasicFurnitureGeometry }) {
  if (geometry.shape === 'circle') {
    return <circle r={geometry.diameterCm / 2} vectorEffect="non-scaling-stroke" />;
  }
  return (
    <rect
      x={-geometry.widthCm / 2}
      y={-geometry.depthCm / 2}
      width={geometry.widthCm}
      height={geometry.depthCm}
      vectorEffect="non-scaling-stroke"
    />
  );
}

function FurnitureMark({ item, position, rotationDeg, cmPerPixel, labelSize }: {
  item: Furniture;
  position: Point;
  rotationDeg: number;
  cmPerPixel: number;
  labelSize: number;
}) {
  return (
    <g transform={`translate(${position.x} ${position.y})`}>
      <g className="plan-furniture-shapes" transform={`rotate(${rotationDeg}) scale(${1 / cmPerPixel})`}>
        {getFurnitureDrawingParts(item).map(({ id, geometry, positionCm }) => (
          <g key={id} transform={`translate(${positionCm.x} ${positionCm.y})`}>
            <FurnitureShape geometry={geometry} />
          </g>
        ))}
      </g>
      <text className="plan-furniture-label" fontSize={labelSize} dominantBaseline="central" textAnchor="middle">
        {item.label}
      </text>
    </g>
  );
}

function SegmentMark({ segment, label, cssPx, className }: {
  segment: Segment;
  label?: string;
  cssPx: number;
  className?: string;
}) {
  const { start, end } = segment;
  return (
    <g className={`plan-segment ${className ?? ''}`} pointerEvents="none">
      <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} vectorEffect="non-scaling-stroke" />
      <circle cx={start.x} cy={start.y} r={3.5 * cssPx} vectorEffect="non-scaling-stroke" />
      <circle cx={end.x} cy={end.y} r={3.5 * cssPx} vectorEffect="non-scaling-stroke" />
      {label && (
        <text
          x={start.x + (end.x - start.x) / 2}
          y={start.y + (end.y - start.y) / 2 - 10 * cssPx}
          fontSize={12 * cssPx}
          textAnchor="middle"
        >
          {label}
        </text>
      )}
    </g>
  );
}

export function measurementLabel(segment: Segment, scale: number): string {
  const cm = measurementLengthCm(segment.start, segment.end, scale);
  return `${formatNumber(cm)} cm · ${formatNumber(lengthFromCm(cm, 'in'))} in`;
}

const directions: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowRight: { x: 1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
};

export function PlanCanvas({
  plan, furniture, scale, view, mode, selectedId, placingItem, outlineDraft, segmentStart, pendingLine,
  onCanvasPoint, onFinishOutline, onOutlineChange, onSelectPlacement, onMovePlacement, onRotatePlacement,
}: CanvasProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const size = useSize(viewport);
  const [hover, setHover] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const captureTarget = useRef<Element | null>(null);
  const { image } = plan;
  const fit = fitImage(image, size);
  const cssPx = fit ? 1 / fit.scale : 1;
  const furnitureById = new Map(furniture.map((item) => [item.id, item]));

  function clamp(point: Point): Point {
    return {
      x: Math.min(image.width, Math.max(0, point.x)),
      y: Math.min(image.height, Math.max(0, point.y)),
    };
  }

  function fromPointer(event: PointerEvent): Point {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x, y };
  }

  function updateVertex(index: number, point: Point) {
    onOutlineChange(plan.outline.map((vertex, position) => position === index ? point : vertex));
  }

  function startDrag(event: PointerEvent, next: Drag, target: Element | null = svgRef.current) {
    if (event.button !== 0 || !event.isPrimary || !target) return;
    event.stopPropagation();
    target.setPointerCapture(event.pointerId);
    captureTarget.current = target;
    dragRef.current = next;
    setDrag(next);
  }

  function dragPosition(action: Exclude<Drag, { kind: 'rotation' }>, raw: Point): Point {
    return action.kind === 'placement'
      ? clamp({ x: raw.x + action.offset.x, y: raw.y + action.offset.y })
      : clamp(raw);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = dragRef.current;
    if (!event.isPrimary || (!current && !crosshair)) return;
    const raw = fromPointer(event);
    if (crosshair && event.target instanceof Node && svgRef.current?.contains(event.target)) setHover(clamp(raw));
    if (!current) return;
    const next = current.kind === 'rotation'
      ? { ...current, rotation: advanceRotation(current.rotation, raw, 4 * cssPx) }
      : { ...current, point: dragPosition(current, raw) };
    dragRef.current = next;
    setDrag(next);
  }

  function clearDrag() {
    dragRef.current = null;
    captureTarget.current = null;
    setDrag(null);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) return;
    const current = dragRef.current;
    clearDrag();
    if (!current) return;
    const raw = fromPointer(event);
    if (current.kind === 'rotation') {
      const { rotationDeg, turns } = advanceRotation(current.rotation, raw, 4 * cssPx);
      if ((turns !== 0 || distance(current.from, raw) >= 1.5 * cssPx) && rotationDeg !== current.rotation.initialDeg) {
        onRotatePlacement(current.id, rotationDeg);
      }
      return;
    }
    if (distance(current.from, raw) < 1.5 * cssPx) return;
    const point = dragPosition(current, raw);
    if (current.kind === 'placement') onMovePlacement(current.id, point);
    else updateVertex(current.index, point);
  }

  function nudge(event: KeyboardEvent, point: Point, onMove: (next: Point) => void) {
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const amount = (event.shiftKey ? 10 : 1) * cssPx;
    onMove(clamp({ x: point.x + direction.x * amount, y: point.y + direction.y * amount }));
  }

  function positionOf(placement: FurniturePlacement): Point {
    return drag?.kind === 'placement' && drag.id === placement.id ? drag.point : placement.position;
  }

  function rotationOf(placement: FurniturePlacement): number {
    return drag?.kind === 'rotation' && drag.id === placement.id ? drag.rotation.rotationDeg : placement.rotationDeg;
  }

  function renderPlacement(placement: FurniturePlacement, cmPerPixel: number) {
    const item = furnitureById.get(placement.furnitureId);
    if (!item) return null;
    return (
      <g
        key={placement.id}
        role="button"
        tabIndex={mode === 'select' ? 0 : -1}
        aria-pressed={placement.id === selectedId}
        aria-label={item.label}
        className={placement.id === selectedId ? 'plan-furniture is-selected' : 'plan-furniture'}
        onPointerDown={(event) => {
          if (mode !== 'select' || event.button !== 0 || !event.isPrimary) return;
          const from = fromPointer(event);
          onSelectPlacement(placement.id);
          startDrag(event, {
            kind: 'placement', id: placement.id, from,
            offset: { x: placement.position.x - from.x, y: placement.position.y - from.y },
            point: placement.position,
          });
        }}
        onFocus={() => onSelectPlacement(placement.id)}
        onKeyDown={(event) => nudge(event, placement.position, (point) => onMovePlacement(placement.id, point))}
      >
        <title>{item.label}</title>
        <FurnitureMark item={item} position={positionOf(placement)} rotationDeg={rotationOf(placement)} cmPerPixel={cmPerPixel} labelSize={12 * cssPx} />
      </g>
    );
  }

  const outline = plan.outline.map((point, index) => drag?.kind === 'vertex' && drag.index === index ? drag.point : point);
  const drawing = mode === 'draw-outline';
  const editing = mode === 'edit-outline';
  const lineMode = mode === 'calibration-line' || mode === 'measure';
  const canDrawSegment = lineMode && !pendingLine;
  const crosshair = drawing || canDrawSegment || mode === 'place';
  const selected = mode === 'select' && plan.placements.find(({ id }) => id === selectedId);
  const rotationItem = selected && furnitureById.get(selected.furnitureId);

  return (
    <div className="plan-viewport">
      <div
        className="plan-viewport-inner"
        ref={viewport}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={(event) => { if (event.isPrimary) clearDrag(); }}
        onLostPointerCapture={(event) => { if (event.target === captureTarget.current) clearDrag(); }}
      >
        {fit && (
          <svg
            ref={svgRef}
            className={`plan-image ${crosshair ? 'plan-image--crosshair' : ''}`}
            style={{ '--plan-image-ratio': image.width / image.height } as CSSProperties}
            viewBox={`0 0 ${image.width} ${image.height}`}
            aria-label="平面图画布"
            tabIndex={0}
            onPointerDown={(event) => {
              if (event.target !== event.currentTarget && event.target instanceof SVGElement &&
                  event.target.closest('[data-vertex]')) return;
              if (event.button !== 0 || !event.isPrimary) return;
              if (mode === 'select') onSelectPlacement(null);
              if (mode === 'place' || canDrawSegment || drawing) {
                const point = clamp(fromPointer(event));
                if (drawing && outlineDraft.length >= 3 && distance(outlineDraft[0], point) <= 6 * cssPx) {
                  onFinishOutline();
                } else {
                  onCanvasPoint(point);
                }
              }
            }}
            onPointerLeave={() => setHover(null)}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget || event.key !== 'Enter') return;
              if (mode === 'place' && placingItem) onCanvasPoint({ x: image.width / 2, y: image.height / 2 });
              if (drawing) onFinishOutline();
            }}
          >
            <image href={image.src} width={image.width} height={image.height} pointerEvents="none" />
            {view === 'calibration' && !drawing && outline.length >= 3 && (
              <polygon className="plan-outline" points={pointList(outline)} vectorEffect="non-scaling-stroke" />
            )}
            {editing && outline.map((point, index) => {
              const next = outline[(index + 1) % outline.length];
              return (
                <line
                  key={index} x1={point.x} y1={point.y} x2={next.x} y2={next.y}
                  className="plan-outline-edge"
                  vectorEffect="non-scaling-stroke"
                  onPointerDown={(event) => {
                    if (event.button !== 0 || !event.isPrimary) return;
                    event.stopPropagation();
                    const raw = fromPointer(event);
                    const dx = next.x - point.x;
                    const dy = next.y - point.y;
                    const fraction = ((raw.x - point.x) * dx + (raw.y - point.y) * dy) / (dx * dx + dy * dy);
                    if (fraction <= 0 || fraction >= 1) return;
                    const vertex = clamp({ x: point.x + dx * fraction, y: point.y + dy * fraction });
                    onOutlineChange([...plan.outline.slice(0, index + 1), vertex, ...plan.outline.slice(index + 1)]);
                  }}
                >
                  <title>添加轮廓顶点</title>
                </line>
              );
            })}
            {editing && outline.map((point, index) => (
              <circle
                key={index}
                data-vertex=""
                className="plan-outline-vertex"
                cx={point.x} cy={point.y} r={5.5 * cssPx}
                role="button" tabIndex={0} aria-label={`轮廓顶点 ${index + 1}`}
                vectorEffect="non-scaling-stroke"
                onPointerDown={(event) => startDrag(event, { kind: 'vertex', index, from: fromPointer(event), point })}
                onKeyDown={(event) => {
                  if (event.key === 'Delete' || event.key === 'Backspace') {
                    event.preventDefault();
                    event.stopPropagation();
                    if (outline.length > 3) onOutlineChange(plan.outline.filter((_, i) => i !== index));
                  }
                  nudge(event, point, (next) => updateVertex(index, next));
                }}
                onDoubleClick={(event) => {
                  event.preventDefault();
                  if (outline.length > 3) onOutlineChange(plan.outline.filter((_, i) => i !== index));
                }}
              >
                <title>拖动顶点，双击移除</title>
              </circle>
            ))}
            {drawing && outlineDraft.length > 0 && (
              <g className="plan-outline-draft">
                <polyline
                  points={pointList(hover ? [...outlineDraft, hover] : outlineDraft)}
                  vectorEffect="non-scaling-stroke"
                />
                {outlineDraft.map((point, index) => (
                  <circle key={index} cx={point.x} cy={point.y} r={(index === 0 ? 5 : 3.5) * cssPx} vectorEffect="non-scaling-stroke" />
                ))}
              </g>
            )}
            {view === 'calibration' && plan.lineCalibrations.map((segment, index) => (
              <SegmentMark
                key={segment.id} segment={segment} cssPx={cssPx} label={`线段 ${index + 1}`}
                className={plan.scaleSource?.kind === 'line' && plan.scaleSource.id === segment.id ? 'is-scale-source' : ''}
              />
            ))}
            {view === 'layout' && scale && (
              <>
                <g pointerEvents={mode === 'select' ? 'auto' : 'none'}>
                  {plan.placements.map((placement) => renderPlacement(placement, scale))}
                </g>
                {plan.measurements.map((segment) => (
                  <SegmentMark key={segment.id} segment={segment} label={measurementLabel(segment, scale)} cssPx={cssPx} />
                ))}
                {mode === 'place' && hover && placingItem && (
                  <g className="plan-furniture is-preview" pointerEvents="none">
                    <FurnitureMark item={placingItem} position={hover} rotationDeg={0} cmPerPixel={scale} labelSize={12 * cssPx} />
                  </g>
                )}
              </>
            )}
            {lineMode && pendingLine && <SegmentMark segment={pendingLine} cssPx={cssPx} className="is-pending" />}
            {canDrawSegment && segmentStart && (
              <SegmentMark
                segment={{ start: segmentStart, end: hover ?? segmentStart }} cssPx={cssPx} className="is-pending"
              />
            )}
          </svg>
        )}
        {fit && view === 'layout' && scale && selected && rotationItem && (
          <RotationHandle
            item={rotationItem} center={positionOf(selected)} rotationDeg={rotationOf(selected)}
            cmPerPixel={scale} fit={fit} viewport={size}
            onStart={(event) => {
              const from = fromPointer(event);
              startDrag(event, {
                kind: 'rotation', id: selected.id, from,
                rotation: beginRotation(selected.position, from, selected.rotationDeg),
              }, event.currentTarget);
            }}
            onRotate={(degrees) => onRotatePlacement(selected.id, degrees)}
          />
        )}
      </div>
    </div>
  );
}
