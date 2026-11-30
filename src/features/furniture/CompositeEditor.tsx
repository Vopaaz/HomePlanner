import { Plus, Trash2 } from 'lucide-react'
import { useRef, useState, type PointerEvent } from 'react'
import { getBasicFurnitureSize, getCompositeBounds, snapshotGeometry } from '../../domain/furniture'
import type { DimensionUnit, Point } from '../../domain/geometry'
import type { BasicFurniture, CompositePart } from '../../domain/model'
import { displayLength, parseLength } from './numberField'

interface CompositeEditorProps {
  choices: BasicFurniture[]
  parts: CompositePart[]
  unit: DimensionUnit
  allowPartChanges: boolean
  onChange: (parts: CompositePart[]) => void
}

interface Drag {
  id: string
  pointerId: number
  initialPoint: Point
  initialPosition: Point
}

function previewViewBox(parts: CompositePart[]): string {
  const bounds = getCompositeBounds(parts)
  if (!bounds) return '-50 -50 100 100'

  const partWidth = bounds.maxX - bounds.minX
  const partHeight = bounds.maxY - bounds.minY
  const padding = Math.max(partWidth, partHeight) * 0.22
  const width = partWidth + padding * 2
  const height = partHeight + padding * 2
  return `${bounds.minX - padding} ${bounds.minY - padding} ${width} ${height}`
}

function previewPoint(svg: SVGSVGElement, event: PointerEvent<SVGElement>): Point | null {
  const matrix = svg.getScreenCTM()
  if (!matrix) return null
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return { x, y }
}

function PositionField({ axis, value, unit, onChange }: {
  axis: 'X' | 'Y'
  value: number
  unit: DimensionUnit
  onChange: (value: number) => void
}) {
  const [text, setText] = useState<string | null>(null)

  return (
    <label className="field">
      <span>{axis}</span>
      <input
        aria-label={`${axis} 坐标（${unit}）`}
        inputMode="decimal"
        value={text ?? displayLength(value, unit)}
        autoComplete="off"
        onChange={(event) => {
          const next = event.currentTarget.value
          setText(next)
          const number = parseLength(next, unit)
          if (number !== null) onChange(number)
        }}
        onBlur={() => setText(null)}
      />
    </label>
  )
}

function Preview({ parts, selected, onSelect, onMove }: {
  parts: CompositePart[]
  selected: string | undefined
  onSelect: (id: string) => void
  onMove: (id: string, positionCm: Point) => void
}) {
  const dragRef = useRef<Drag | null>(null)
  const [dragViewBox, setDragViewBox] = useState<string | null>(null)
  const viewBox = dragViewBox ?? previewViewBox(parts)

  function startDrag(event: PointerEvent<SVGGElement>, part: CompositePart) {
    if (event.button !== 0 || !event.isPrimary) return
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return

    const point = previewPoint(svg, event)
    if (!point) return

    event.preventDefault()
    svg.setPointerCapture(event.pointerId)
    dragRef.current = {
      id: part.id,
      pointerId: event.pointerId,
      initialPoint: point,
      initialPosition: part.positionCm,
    }
    setDragViewBox(viewBox)
    onSelect(part.id)
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return

    const point = previewPoint(event.currentTarget, event)
    if (!point) return
    onMove(drag.id, {
      x: drag.initialPosition.x + (point.x - drag.initialPoint.x),
      y: drag.initialPosition.y + (point.y - drag.initialPoint.y),
    })
  }

  function endDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (event.type === 'pointercancel') onMove(drag.id, drag.initialPosition)
    dragRef.current = null
    setDragViewBox(null)
  }

  return (
    <svg
      className="composite-preview"
      viewBox={viewBox}
      role="img"
      aria-label="组合家具预览"
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
    >
      {parts.map((part) => {
        const { x, y } = part.positionCm
        const { width, height } = getBasicFurnitureSize(part.geometry)
        return (
          <g
            key={part.id}
            className={part.id === selected ? 'composite-shape is-selected' : 'composite-shape'}
            transform={`translate(${x} ${y})`}
            onPointerDown={(event) => startDrag(event, part)}
          >
            {part.geometry.shape === 'circle'
              ? <circle r={width / 2} vectorEffect="non-scaling-stroke" />
              : <rect x={-width / 2} y={-height / 2} width={width} height={height} vectorEffect="non-scaling-stroke" />}
          </g>
        )
      })}
    </svg>
  )
}

export function CompositeEditor({ choices, parts, unit, allowPartChanges, onChange }: CompositeEditorProps) {
  const [choiceId, setChoiceId] = useState('')
  const [selectedId, setSelectedId] = useState(parts[0]?.id)
  const choice = choices.find(({ id }) => id === choiceId)
  const selected = parts.find(({ id }) => id === selectedId) ?? parts[0]

  function movePart(id: string, positionCm: Point) {
    if (!Number.isFinite(positionCm.x) || !Number.isFinite(positionCm.y)) return
    onChange(parts.map((part) => part.id === id ? { ...part, positionCm } : part))
  }

  function addPart() {
    if (!choice) return

    const bounds = getCompositeBounds(parts)
    const size = getBasicFurnitureSize(choice)
    const next: CompositePart = {
      id: crypto.randomUUID(),
      label: choice.label,
      geometry: snapshotGeometry(choice),
      positionCm: bounds ? {
        x: bounds.maxX + size.width / 2,
        y: (bounds.minY + bounds.maxY) / 2,
      } : { x: 0, y: 0 },
    }

    onChange([...parts, next])
    setSelectedId(next.id)
  }

  return (
    <div className="composite-editor">
      <Preview parts={parts} selected={selected?.id} onSelect={setSelectedId} onMove={movePart} />
      <div className="composite-editor__controls">
        {allowPartChanges && choices.length > 0 && (
          <div className="composite-editor__add">
            <select aria-label="基础家具" value={choiceId} onChange={(event) => setChoiceId(event.currentTarget.value)}>
              <option value="" disabled>选择家具</option>
              {choices.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
            </select>
            <button type="button" className="icon-button" title="添加部件" aria-label="添加部件" disabled={!choice} onClick={addPart}>
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>
        )}
        {parts.length > 0 && (
          <ul className="composite-editor__parts">
            {parts.map((part) => (
              <li key={part.id}>
                <button
                  type="button"
                  className="composite-editor__part"
                  aria-pressed={part.id === selected?.id}
                  onClick={() => setSelectedId(part.id)}
                >
                  {part.label}
                </button>
                {allowPartChanges && (
                  <button
                    type="button"
                    className="icon-button"
                    title="移除部件"
                    aria-label={`移除部件 ${part.label}`}
                    onClick={() => onChange(parts.filter(({ id }) => id !== part.id))}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {selected && (
          <div className="composite-editor__position" key={`${selected.id}:${unit}`}>
            <PositionField
              axis="X"
              value={selected.positionCm.x}
              unit={unit}
              onChange={(x) => movePart(selected.id, { ...selected.positionCm, x })}
            />
            <PositionField
              axis="Y"
              value={selected.positionCm.y}
              unit={unit}
              onChange={(y) => movePart(selected.id, { ...selected.positionCm, y })}
            />
          </div>
        )}
      </div>
    </div>
  )
}
