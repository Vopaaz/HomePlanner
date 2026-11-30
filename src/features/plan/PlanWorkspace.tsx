import { Check, Crosshair, Layers2, Pencil, RotateCcw, RotateCw, Ruler, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { distance, isSimplePolygon, lineScaleCmPerPixel } from '../../domain/geometry';
import type { Point } from '../../domain/geometry';
import { getFloorplanScaleCmPerPixel, isSameScaleSource } from '../../domain/model';
import type { Floorplan, Furniture, FurniturePlacement, Measurement } from '../../domain/model';
import { detectFloorplanOutline } from '../../detection/outline';
import { formatScale } from '../../ui/format';
import { CalibrationPanel } from './CalibrationPanel';
import { measurementLabel, PlanCanvas } from './PlanCanvas';
import type { PlanMode, PlanView } from './types';

type Segment = Pick<Measurement, 'start' | 'end'>;
type PlacementUpdate = Partial<Pick<FurniturePlacement, 'position' | 'rotationDeg'>>;

interface WorkspaceProps {
  plan: Floorplan;
  furniture: Furniture[];
  view: PlanView;
  placingId: string | null;
  onView: (view: PlanView) => void;
  onCancelPlacement: () => void;
  onUpdate: (transform: (plan: Floorplan) => Floorplan) => void;
  onRename: () => void;
}

function PlacementPanel({ placement, label, onRotate, onTurn, onRemove }: {
  placement: FurniturePlacement;
  label: string;
  onRotate: (rotationDeg: number) => void;
  onTurn: (degrees: number) => void;
  onRemove: () => void;
}) {
  function saveRotation(input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value)) {
      input.value = String(placement.rotationDeg);
      return;
    }
    if (value !== placement.rotationDeg) onRotate(value);
  }

  return (
    <section className="panel-section">
      <h3 className="placed-name">{label}</h3>
      <div className="rotation-controls" role="group" aria-label="家具旋转">
        <label className="field">
          <span>旋转角度</span>
          <span className="input-with-unit">
            <input
              key={placement.rotationDeg}
              type="number" step="any" defaultValue={placement.rotationDeg}
              onBlur={(event) => saveRotation(event.currentTarget)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  event.currentTarget.value = String(placement.rotationDeg);
                  event.currentTarget.blur();
                }
              }}
            />
            <span>°</span>
          </span>
        </label>
        <button className="button" type="button" title="逆时针旋转 90°" aria-label="逆时针旋转 90°" onClick={() => onTurn(-90)}>
          <RotateCcw size={16} /> 90°
        </button>
        <button className="button" type="button" title="顺时针旋转 90°" aria-label="顺时针旋转 90°" onClick={() => onTurn(90)}>
          <RotateCw size={16} /> 90°
        </button>
      </div>
      <button className="button button--quiet button--danger" onClick={onRemove}>
        <Trash2 size={15} /> 移出平面图
      </button>
    </section>
  );
}

function LayoutPanel({ plan, scale, selected, selectedFurniture, onRotate, onTurn, onRemove, onRemoveMeasurement }: {
  plan: Floorplan;
  scale: number;
  selected: FurniturePlacement | undefined;
  selectedFurniture: Furniture | undefined;
  onRotate: (rotation: number) => void;
  onTurn: (degrees: number) => void;
  onRemove: () => void;
  onRemoveMeasurement: (id: string) => void;
}) {
  return (
    <aside className="panel inspector" aria-label="摆放工具">
      <div className="panel-heading"><h2>摆放</h2></div>
      {selected && selectedFurniture && (
        <PlacementPanel key={selected.id} placement={selected} label={selectedFurniture.label} onRotate={onRotate} onTurn={onTurn} onRemove={onRemove} />
      )}
      <section className="panel-section placement-list">
        <h3><Ruler size={16} /> 测量</h3>
        {plan.measurements.length > 0 ? (
          <ul className="plain-list">
            {plan.measurements.map((segment) => (
              <li key={segment.id}>
                <span>{measurementLabel(segment, scale)}</span>
                <button className="icon-button" title="删除测量线" aria-label={`删除测量线 ${measurementLabel(segment, scale)}`}
                  onClick={() => onRemoveMeasurement(segment.id)}><X size={15} /></button>
              </li>
            ))}
          </ul>
        ) : <span className="empty-inline">暂无测量</span>}
      </section>
    </aside>
  );
}

export function PlanWorkspace({ plan, furniture, view, placingId, onView, onCancelPlacement, onUpdate, onRename }: WorkspaceProps) {
  const [mode, setMode] = useState<Exclude<PlanMode, 'place'>>('select');
  const [outlineDraft, setOutlineDraft] = useState<Point[]>([]);
  const [segmentStart, setSegmentStart] = useState<Point | null>(null);
  const [pendingLine, setPendingLine] = useState<Segment | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [detecting, setDetecting] = useState(false);
  const detectionRequest = useRef(0);
  const scale = getFloorplanScaleCmPerPixel(plan);
  const activeView = scale ? view : 'calibration';
  const placingItem = activeView === 'layout' && placingId
    ? furniture.find((item) => item.id === placingId)
    : undefined;
  const activeMode = placingItem ? 'place' : mode;
  const selected = plan.placements.find(({ id }) => id === selectedId);
  const selectedFurniture = selected && furniture.find(({ id }) => id === selected.furnitureId);

  function changeMode(next: PlanMode) {
    if (next === 'place') return;
    detectionRequest.current += 1;
    setDetecting(false);
    onCancelPlacement();
    setMode(next);
    setOutlineDraft([]);
    setSegmentStart(null);
    setPendingLine(null);
    setMessage('');
    if (next !== 'select') setSelectedId(null);
  }

  function changeView(next: PlanView) {
    if (next === 'layout' && !scale) return;
    changeMode('select');
    onView(next);
  }

  useEffect(() => {
    detectionRequest.current += 1;
    setDetecting(false);
    setMode('select');
    setOutlineDraft([]);
    setSegmentStart(null);
    setPendingLine(null);
    setMessage('');
  }, [placingId, activeView]);

  useEffect(() => () => { detectionRequest.current += 1; }, []);

  function updateOutline(points: Point[]) {
    if (!isSimplePolygon(points)) {
      setMessage('轮廓需闭合且边线不能交叉。');
      return false;
    }
    setMessage('');
    onUpdate((current) => ({ ...current, outline: points }));
    return true;
  }

  function finishOutline() {
    if (updateOutline(outlineDraft)) changeMode('edit-outline');
  }

  async function detectOutline() {
    if (detecting) return;
    const request = ++detectionRequest.current;
    setDetecting(true);
    setMessage('');
    const image = new Image();
    image.src = plan.image.src;
    let points: Point[] | null = null;
    try {
      await image.decode();
      points = detectFloorplanOutline(image);
    } catch {
      points = null;
    }
    if (request !== detectionRequest.current) return;
    setDetecting(false);
    if (points && updateOutline(points)) {
      changeMode('edit-outline');
    } else {
      if (!plan.outline.length) changeMode('draw-outline');
      setMessage('未识别到封闭外框，请手绘轮廓。');
    }
  }

  function onPoint(point: Point) {
    setMessage('');
    if (activeMode === 'draw-outline') {
      setOutlineDraft((draft) => [...draft, point]);
    }
    if (activeMode === 'place' && placingItem && scale) {
      const id = crypto.randomUUID();
      onUpdate((current) => {
        if (current.placements.some(({ furnitureId }) => furnitureId === placingItem.id)) return current;
        return { ...current, placements: [...current.placements, { id, furnitureId: placingItem.id, position: point, rotationDeg: 0 }] };
      });
      changeMode('select');
      setSelectedId(id);
    }
    if (activeMode !== 'calibration-line' && activeMode !== 'measure') return;
    if (!segmentStart) {
      setSegmentStart(point);
      return;
    }
    if (distance(segmentStart, point) === 0) return;
    setSegmentStart(null);
    const segment = { start: segmentStart, end: point };
    if (activeMode === 'calibration-line') {
      setPendingLine(segment);
    } else if (scale) {
      const id = crypto.randomUUID();
      onUpdate((current) => ({ ...current, measurements: [...current.measurements, { ...segment, id }] }));
      changeMode('select');
    }
  }

  function addCalibrationLine(lengthCm: number) {
    if (!pendingLine || lineScaleCmPerPixel(pendingLine.start, pendingLine.end, lengthCm) === null) return;
    const line = { ...pendingLine, id: crypto.randomUUID(), lengthCm };
    onUpdate((current) => ({ ...current, lineCalibrations: [...current.lineCalibrations, line] }));
    changeMode('select');
  }

  function changePlacement(id: string, update: PlacementUpdate | ((placement: FurniturePlacement) => PlacementUpdate)) {
    onUpdate((current) => {
      const item = current.placements.find((placement) => placement.id === id);
      if (!item) return current;
      const next = { ...item, ...(typeof update === 'function' ? update(item) : update) };
      if (next.rotationDeg === item.rotationDeg && next.position.x === item.position.x && next.position.y === item.position.y) return current;
      return { ...current, placements: current.placements.map((placement) => placement.id === id ? next : placement) };
    });
  }

  function removePlacement() {
    if (!selected) return;
    onUpdate((current) => ({ ...current, placements: current.placements.filter(({ id }) => id !== selected.id) }));
    setSelectedId(null);
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open]') ||
          (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]'))) return;
      if (event.key === 'Escape' && activeMode !== 'select') changeMode('select');
      if (event.key === 'Backspace' && activeMode === 'draw-outline') {
        event.preventDefault();
        setOutlineDraft((points) => points.slice(0, -1));
      }
      if (event.key === 'Delete' && activeMode === 'select' && activeView === 'layout') removePlacement();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  let actionLabel = '';
  if (activeMode === 'place') actionLabel = `摆放 ${placingItem?.label ?? ''}`;
  if (activeMode === 'draw-outline') actionLabel = '绘制外框';
  if (activeMode === 'edit-outline') actionLabel = '编辑外框';
  if (activeMode === 'calibration-line' && !pendingLine) actionLabel = segmentStart ? '标记终点' : '标记起点';
  if (activeMode === 'measure') actionLabel = segmentStart ? '标记测量终点' : '标记测量起点';

  return (
    <>
      <main className="workspace" aria-label="平面图">
        <div className="workspace-heading">
          <div className="workspace-title">
            <Layers2 size={19} />
            <h1>{plan.label}</h1>
            <button className="icon-button" title="重命名平面图" aria-label="重命名平面图" onClick={onRename}><Pencil size={15} /></button>
          </div>
          <div className="segmented" aria-label="平面图视图">
            <button aria-pressed={activeView === 'calibration'} onClick={() => changeView('calibration')}><Crosshair size={15} /> 比例尺</button>
            <button aria-pressed={activeView === 'layout'} disabled={!scale} onClick={() => changeView('layout')}><Layers2 size={15} /> 摆放</button>
          </div>
        </div>
        <div className="workspace-stage">
          <PlanCanvas
            plan={plan} furniture={furniture} scale={scale} view={activeView} mode={activeMode}
            selectedId={selectedId} placingItem={placingItem ?? null} outlineDraft={outlineDraft}
            segmentStart={segmentStart} pendingLine={pendingLine}
            onCanvasPoint={onPoint} onFinishOutline={finishOutline} onOutlineChange={updateOutline}
            onSelectPlacement={setSelectedId} onMovePlacement={(id, point) => changePlacement(id, { position: point })}
            onRotatePlacement={(id, rotationDeg) => changePlacement(id, { rotationDeg })}
          />
        </div>
        <div className="workspace-footer">
          <span className="scale-status">
            <span className={scale ? 'status-dot status-dot--ready' : 'status-dot'} />
            {scale ? `${formatScale(scale)} cm/px` : '待校准'}
          </span>
          {actionLabel && (
            <div className="canvas-action">
              <Crosshair size={15} />
              <span>{actionLabel}</span>
              {activeMode === 'draw-outline' && (
                <button className="button button--primary button--compact" onClick={finishOutline} disabled={outlineDraft.length < 3}>
                  <Check size={15} /> 闭合
                </button>
              )}
              <button className="icon-button" title="结束当前工具" aria-label="结束当前工具" onClick={() => changeMode('select')}><X size={16} /></button>
            </div>
          )}
          {activeView === 'layout' && scale && activeMode === 'select' && (
            <button className="button button--quiet button--compact"
              onClick={() => changeMode('measure')}><Ruler size={16} /> 测量距离</button>
          )}
          {!!message && <div className="canvas-message" role="status">{message}</div>}
        </div>
      </main>
      {activeView === 'calibration' ? (
        <CalibrationPanel
          plan={plan} mode={activeMode} pendingLine={pendingLine} onMode={changeMode} onDetect={detectOutline}
          onArea={(areaCm2) => onUpdate((current) => current.areaCalibration?.areaCm2 === areaCm2 ? current : { ...current, areaCalibration: { areaCm2 } })}
          onAddLine={addCalibrationLine}
          onRemoveLine={(id) => onUpdate((current) => ({
            ...current,
            lineCalibrations: current.lineCalibrations.filter((line) => line.id !== id),
            scaleSource: current.scaleSource?.kind === 'line' && current.scaleSource.id === id ? null : current.scaleSource,
          }))}
          onSelectScale={(source) => onUpdate((current) => current.scaleSource && isSameScaleSource(current.scaleSource, source) ? current : { ...current, scaleSource: source })}
          onPlaceView={() => changeView('layout')}
        />
      ) : scale && (
        <LayoutPanel
          plan={plan} scale={scale} selected={selected} selectedFurniture={selectedFurniture}
          onRotate={(rotationDeg) => selected && changePlacement(selected.id, { rotationDeg })}
          onTurn={(degrees) => selected && changePlacement(selected.id, ({ rotationDeg }) => ({ rotationDeg: rotationDeg + degrees }))}
          onRemove={removePlacement}
          onRemoveMeasurement={(id) => onUpdate((current) => ({ ...current, measurements: current.measurements.filter((measurement) => measurement.id !== id) }))}
        />
      )}
    </>
  );
}
