import { Circle, Layers2, Square } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { isPositiveFinite, type DimensionUnit } from '../../domain/geometry'
import type { BasicFurniture, CompositePart, Furniture } from '../../domain/model'
import { Modal } from '../../ui/Modal'
import { CompositeEditor } from './CompositeEditor'
import { displayLength, parseLength } from './numberField'
import './furnitureEditor.css'

interface FurnitureEditorProps {
  item: Furniture | null
  furniture: Furniture[]
  onSave: (item: Furniture) => void
  onClose: () => void
}

type DimensionalValue = { text: string; cm: number | null }
type Dimension = 'width' | 'depth' | 'diameter'

const shapes = [
  { id: 'rectangle', label: '长方形', Icon: Square },
  { id: 'circle', label: '圆形', Icon: Circle },
  { id: 'composite', label: '组合', Icon: Layers2 },
] as const

const dimensionLabels: Record<Dimension, string> = {
  width: '宽度',
  depth: '深度',
  diameter: '直径',
}

function dimensionValue(cm: number | null): DimensionalValue {
  return { cm, text: displayLength(cm, 'cm') }
}

export function FurnitureEditor({ item, furniture, onSave, onClose }: FurnitureEditorProps) {
  const [shape, setShape] = useState<Furniture['shape']>(item?.shape ?? 'rectangle')
  const [label, setLabel] = useState(item?.label ?? '')
  const [unit, setUnit] = useState<DimensionUnit>('cm')
  const [parts, setParts] = useState<CompositePart[]>(item?.shape === 'composite' ? item.parts : [])
  const [error, setError] = useState('')
  const [dimensions, setDimensions] = useState<Record<Dimension, DimensionalValue>>(() => ({
    width: dimensionValue(item?.shape === 'rectangle' ? item.widthCm : null),
    depth: dimensionValue(item?.shape === 'rectangle' ? item.depthCm : null),
    diameter: dimensionValue(item?.shape === 'circle' ? item.diameterCm : null),
  }))

  const basicItems = furniture.filter((option): option is BasicFurniture => option.shape !== 'composite')

  function updateDimension(dimension: Dimension, text: string) {
    setError('')
    setDimensions((current) => ({ ...current, [dimension]: { text, cm: parseLength(text, unit) } }))
  }

  function changeUnit(next: DimensionUnit) {
    if (next === unit) return
    setUnit(next)
    setDimensions(({ width, depth, diameter }) => ({
      width: { cm: width.cm, text: displayLength(width.cm, next) },
      depth: { cm: depth.cm, text: displayLength(depth.cm, next) },
      diameter: { cm: diameter.cm, text: displayLength(diameter.cm, next) },
    }))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = label.trim()
    if (!name) {
      setError('请输入家具名称。')
      return
    }

    const identity = { id: item?.id ?? crypto.randomUUID(), label: name }
    if (shape === 'composite') {
      if (parts.length < 2) {
        setError('请选择至少两个部件。')
        return
      }
      onSave({ ...identity, shape, parts })
      return
    }

    const widthCm = dimensions.width.cm
    const depthCm = dimensions.depth.cm
    const diameterCm = dimensions.diameter.cm
    if (shape === 'rectangle' && isPositiveFinite(widthCm) && isPositiveFinite(depthCm)) {
      onSave({ ...identity, shape, widthCm, depthCm })
      return
    }
    if (shape === 'circle' && isPositiveFinite(diameterCm)) {
      onSave({ ...identity, shape, diameterCm })
      return
    }
    setError('请输入大于零的尺寸。')
  }

  const dimensionFields: Dimension[] = shape === 'circle' ? ['diameter'] : ['width', 'depth']

  return (
    <Modal title={item ? '编辑家具' : '新建家具'} onClose={onClose} wide={shape === 'composite'}>
      <form onSubmit={submit}>
        <div className="modal-body furniture-editor">
          {!item && (
            <div className="segmented furniture-editor__shapes" role="group" aria-label="家具形状">
              {shapes.map(({ id, label: shapeLabel, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={shape === id}
                  disabled={id === 'composite' && basicItems.length === 0}
                  title={id === 'composite' && basicItems.length === 0 ? '先创建基础家具' : undefined}
                  onClick={() => {
                    setShape(id)
                    setError('')
                  }}
                >
                  <Icon size={17} aria-hidden="true" />
                  {shapeLabel}
                </button>
              ))}
            </div>
          )}

          <label className="field">
            <span>名称</span>
            <input
              value={label}
              onChange={(event) => {
                setLabel(event.currentTarget.value)
                setError('')
              }}
              autoComplete="off"
              autoFocus
            />
          </label>

          <div className="segmented furniture-editor__units" role="group" aria-label="长度单位">
            <button type="button" aria-pressed={unit === 'cm'} onClick={() => changeUnit('cm')}>cm</button>
            <button type="button" aria-pressed={unit === 'in'} onClick={() => changeUnit('in')}>in</button>
          </div>

          {shape === 'composite' ? (
            <CompositeEditor
              choices={basicItems}
              parts={parts}
              unit={unit}
              allowPartChanges={!item}
              onChange={(next) => {
                setParts(next)
                setError('')
              }}
            />
          ) : (
            <div className="furniture-editor__dimensions">
              {dimensionFields.map((dimension) => (
                <label key={dimension} className="field">
                  <span>{dimensionLabels[dimension]}</span>
                  <input
                    inputMode="decimal"
                    value={dimensions[dimension].text}
                    onChange={(event) => updateDimension(dimension, event.currentTarget.value)}
                    autoComplete="off"
                  />
                </label>
              ))}
            </div>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="modal-actions">
          <button type="button" className="button button--quiet" onClick={onClose}>取消</button>
          <button type="submit" className="button button--primary">保存</button>
        </div>
      </form>
    </Modal>
  )
}
