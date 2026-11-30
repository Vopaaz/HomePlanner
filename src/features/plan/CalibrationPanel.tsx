import { ArrowRight, Check, PencilLine, Plus, ScanLine, Spline, Trash2, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import {
  areaFromCm2,
  areaToCm2,
  feetAndInchesToCm,
  isPositiveFinite,
  lengthFromCm,
  lengthToCm,
  lineScaleCmPerPixel,
  relativeDeviationPercent,
  type AreaUnit,
} from '../../domain/geometry';
import {
  getCalibrationCandidates,
  isSameScaleSource,
  type CalibrationCandidate,
  type Floorplan,
  type Measurement,
  type ScaleSource,
} from '../../domain/model';
import { formatDeviation, formatScale } from '../../ui/format';
import type { PlanMode } from './types';
import './calibration.css';

interface CalibrationPanelProps {
  plan: Floorplan;
  mode: PlanMode;
  pendingLine: Pick<Measurement, 'start' | 'end'> | null;
  onMode: (mode: PlanMode) => void;
  onDetect: () => void;
  onArea: (areaCm2: number) => void;
  onAddLine: (lengthCm: number) => void;
  onRemoveLine: (id: string) => void;
  onSelectScale: (source: ScaleSource) => void;
  onPlaceView: () => void;
}

interface Candidate extends CalibrationCandidate {
  key: string;
  label: string;
}

interface AreaFormProps {
  savedArea: number | undefined;
  unit: AreaUnit;
  onUnit: (unit: AreaUnit) => void;
  onSave: (areaCm2: number) => void;
}

function inputValue(number: number): string {
  return String(Number(number.toPrecision(12)));
}

function AreaForm({ savedArea, unit, onUnit, onSave }: AreaFormProps) {
  const [draft, setDraft] = useState<{ text: string; unit: AreaUnit; areaCm2: number } | null>(null);
  const [error, setError] = useState(false);
  const canonicalArea = draft ? draft.areaCm2 : savedArea;
  const value = draft?.unit === unit ? draft.text : (
    canonicalArea !== undefined && Number.isFinite(canonicalArea) ? inputValue(areaFromCm2(canonicalArea, unit)) : ''
  );

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft === null) return;

    const { areaCm2 } = draft;
    if (!isPositiveFinite(areaCm2)) {
      setError(true);
      return;
    }

    onSave(areaCm2);
    setDraft(null);
    setError(false);
  }

  return (
    <form className="calibration-form" onSubmit={save} noValidate>
      <div className="calibration-fields">
        <input
          aria-label="房间实际面积"
          className="field"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          placeholder="实际面积"
          value={value}
          onChange={(event) => {
            const text = event.currentTarget.value;
            setDraft({ text, unit, areaCm2: areaToCm2(Number.parseFloat(text), unit) });
            setError(false);
          }}
        />
        <select
          aria-label="面积单位"
          className="field"
          value={unit}
          onChange={(event) => { onUnit(event.target.value as AreaUnit); setError(false); }}
        >
          <option value="m2">m²</option>
          <option value="sqft">ft²</option>
        </select>
        <button className="icon-button calibration-save" type="submit" title="保存面积" aria-label="保存面积" disabled={draft === null}>
          <Check size={17} />
        </button>
      </div>
      {error && <p className="form-error" role="alert">请输入大于 0 的面积。</p>}
    </form>
  );
}

type LineDraft = { unit: 'm'; meters: string } | { unit: 'imperial'; feet: string; inches: string };

function draftLengthCm(draft: LineDraft | null): number | null {
  if (!draft) return null;
  if (draft.unit === 'm') return lengthToCm(Number.parseFloat(draft.meters), 'm');
  if (!draft.feet && !draft.inches) return null;

  const feet = Number(draft.feet);
  const inches = Number(draft.inches);
  return feet >= 0 && inches >= 0 ? feetAndInchesToCm(feet, inches) : null;
}

function LineForm({ segment, onSave, onCancel }: {
  segment: Pick<Measurement, 'start' | 'end'>;
  onSave: (lengthCm: number) => void;
  onCancel: () => void;
}) {
  const [unit, setUnit] = useState<LineDraft['unit']>('m');
  const [draft, setDraft] = useState<LineDraft | null>(null);
  const [error, setError] = useState(false);
  const lengthCm = draftLengthCm(draft);
  const canConvert = lengthCm !== null && Number.isFinite(lengthCm) && lengthCm >= 0;
  const totalInches = canConvert ? Number(inputValue(lengthFromCm(lengthCm, 'in'))) : 0;
  const convertedFeet = Math.floor(totalInches / 12);
  const meters = draft?.unit === 'm' ? draft.meters : canConvert ? inputValue(lengthFromCm(lengthCm, 'm')) : '';
  const feet = draft?.unit === 'imperial' ? draft.feet : canConvert ? String(convertedFeet) : '';
  const inches = draft?.unit === 'imperial' ? draft.inches : canConvert ? inputValue(totalInches - convertedFeet * 12) : '';

  function changeDraft(next: LineDraft) {
    setDraft(next);
    setError(false);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lengthCm === null || lineScaleCmPerPixel(segment.start, segment.end, lengthCm) === null) {
      setError(true);
      return;
    }

    onSave(lengthCm);
  }

  return (
    <form className="calibration-form" onSubmit={save} noValidate>
      <div className="calibration-line-unit segmented" role="group" aria-label="线段长度单位">
        <button type="button" aria-pressed={unit === 'm'} onClick={() => { setUnit('m'); setError(false); }}>m</button>
        <button type="button" aria-pressed={unit === 'imperial'} onClick={() => { setUnit('imperial'); setError(false); }}>ft / in</button>
      </div>
      <div className="calibration-fields">
        {unit === 'm' ? (
          <input
            aria-label="长度（米）"
            className="field"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="实际长度"
            value={meters}
            onChange={(event) => changeDraft({ unit: 'm', meters: event.currentTarget.value })}
          />
        ) : (
          <>
            <input
              aria-label="英尺"
              className="field"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="ft"
              value={feet}
              onChange={(event) => changeDraft({ unit: 'imperial', feet: event.currentTarget.value, inches })}
            />
            <input
              aria-label="英寸"
              className="field"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="in"
              value={inches}
              onChange={(event) => changeDraft({ unit: 'imperial', feet, inches: event.currentTarget.value })}
            />
          </>
        )}
        <button className="icon-button calibration-save" type="submit" title="保存线段" aria-label="保存线段"><Check size={17} /></button>
        <button className="icon-button" type="button" title="取消线段" aria-label="取消线段" onClick={onCancel}><X size={17} /></button>
      </div>
      {error && <p className="form-error" role="alert">请输入大于 0 的长度。</p>}
    </form>
  );
}

function CandidateList({
  candidates,
  selected,
  onSelect,
  onRemoveLine,
}: {
  candidates: Candidate[];
  selected: ScaleSource | null;
  onSelect: (source: ScaleSource) => void;
  onRemoveLine: (id: string) => void;
}) {
  const name = useId();
  return (
    <fieldset className="calibration-group calibration-candidates">
      <legend className="calibration-label">采用比例尺</legend>
      {candidates.map(({ key, label, source, cmPerPixel }) => {
        const checked = selected !== null && isSameScaleSource(source, selected);
        const lineId = source.kind === 'line' ? source.id : null;
        return (
          <div className="calibration-candidate" data-selected={checked} key={key}>
            <label className="calibration-candidate-choice">
              <input type="radio" name={name} checked={checked} onChange={() => onSelect(source)} />
              <span>{label}</span>
              <span className="calibration-scale">{formatScale(cmPerPixel)} cm/px</span>
            </label>
            {lineId !== null && (
              <button
                className="icon-button calibration-remove"
                type="button"
                title={`删除${label}`}
                aria-label={`删除${label}`}
                onClick={() => onRemoveLine(lineId)}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

function Deviations({ candidates }: { candidates: Candidate[] }) {
  return (
    <div className="calibration-group">
      <h3 className="calibration-label">相对偏差</h3>
      <ul className="calibration-deviations">
        {candidates.flatMap((baseline, index) => candidates.slice(index + 1).map((candidate) => (
          <li key={`${baseline.key}-${candidate.key}`}>
            <span>{candidate.label} 相对{baseline.label}</span>
            <span>{formatDeviation(relativeDeviationPercent(candidate.cmPerPixel, baseline.cmPerPixel))}</span>
          </li>
        )))}
      </ul>
    </div>
  );
}

export function CalibrationPanel({
  plan,
  mode,
  pendingLine,
  onMode,
  onDetect,
  onArea,
  onAddLine,
  onRemoveLine,
  onSelectScale,
  onPlaceView,
}: CalibrationPanelProps) {
  const [areaUnit, setAreaUnit] = useState<AreaUnit>('m2');
  const lineNumbers = new Map(plan.lineCalibrations.map(({ id }, index) => [id, index + 1]));
  const candidates = getCalibrationCandidates(plan).map((candidate): Candidate => ({
    ...candidate,
    key: candidate.source.kind === 'area' ? 'area' : `line-${candidate.source.id}`,
    label: candidate.source.kind === 'area' ? '面积' : `线段 ${lineNumbers.get(candidate.source.id)}`,
  }));
  const selected = plan.scaleSource;
  const canPlace = selected !== null && candidates.some(({ source }) => isSameScaleSource(source, selected));

  function toggleMode(next: PlanMode) {
    onMode(mode === next ? 'select' : next);
  }

  return (
    <section className="panel calibration-panel" aria-label="比例尺">
      <div className="panel-heading"><h2>比例尺</h2></div>
      <div className="calibration-group">
        <h3 className="calibration-label">面积校准</h3>
        <div className="calibration-actions" role="group" aria-label="外轮廓">
          <button className="button button--quiet" type="button" onClick={onDetect}><ScanLine size={16} /> 识别轮廓</button>
          <button className="button button--quiet" type="button" aria-pressed={mode === 'draw-outline'} onClick={() => toggleMode('draw-outline')}><PencilLine size={16} /> 绘制</button>
          <button className="button button--quiet" type="button" aria-pressed={mode === 'edit-outline'} onClick={() => toggleMode('edit-outline')} disabled={plan.outline.length < 3}><Spline size={16} /> 调整</button>
        </div>
        <AreaForm
          key={`${plan.id}:${plan.areaCalibration?.areaCm2 ?? ''}`}
          savedArea={plan.areaCalibration?.areaCm2}
          unit={areaUnit}
          onUnit={setAreaUnit}
          onSave={onArea}
        />
      </div>
      <div className="calibration-group">
        <h3 className="calibration-label">线段校准</h3>
        {pendingLine ? (
          <LineForm
            key={`${plan.id}:${pendingLine.start.x}:${pendingLine.start.y}:${pendingLine.end.x}:${pendingLine.end.y}`}
            segment={pendingLine}
            onSave={onAddLine}
            onCancel={() => onMode('select')}
          />
        ) : (
          <button className="button button--quiet" type="button" aria-pressed={mode === 'calibration-line'} onClick={() => toggleMode('calibration-line')}>
            {mode === 'calibration-line' ? <X size={16} /> : <Plus size={16} />}
            {mode === 'calibration-line' ? '取消画线' : '添加线段'}
          </button>
        )}
      </div>
      {candidates.length > 0 && <CandidateList candidates={candidates} selected={selected} onSelect={onSelectScale} onRemoveLine={onRemoveLine} />}
      {candidates.length > 1 && <Deviations candidates={candidates} />}
      <button className="button button--primary calibration-place" type="button" onClick={onPlaceView} disabled={!canPlace}>
        摆放家具 <ArrowRight size={17} />
      </button>
    </section>
  );
}
