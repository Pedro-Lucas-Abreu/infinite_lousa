import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { BoardAsset } from '../documents/archive'
import { CROP_EDGES, FULL_PAGE as FULL_CROP, validPageCrop as cropIsValid } from '../core/page-crop'
import type { CropRect } from '../core/types'
import './image-crop.css'

interface Props {
  asset: BoardAsset
  crop?: CropRect | undefined
  onCrop: (rect: CropRect) => Promise<string | undefined>
  onCancel: () => void
}

const edges = [
  ['left', 'Esquerda'], ['top', 'Superior'], ['right', 'Direita'], ['bottom', 'Inferior'],
] as const

function cursor(event: PointerEvent<HTMLDivElement>) {
  const bounds = event.currentTarget.getBoundingClientRect()
  const normalize = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 100) / 100
  return { x: normalize((event.clientX - bounds.left) / bounds.width), y: normalize((event.clientY - bounds.top) / bounds.height) }
}

export function ImageCropDialog({ asset, crop = FULL_CROP, onCrop, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const anchor = useRef<{ point: ReturnType<typeof cursor>; pointerId: number; before: CropRect } | null>(null)
  const title = useId()
  const instructions = useId()
  const [source, setSource] = useState('')
  const [ratio, setRatio] = useState(0)
  const [rect, setRect] = useState(crop)
  const unchanged = CROP_EDGES.every((edge) => rect[edge] === crop[edge])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    const url = URL.createObjectURL(new Blob([asset.bytes as Uint8Array<ArrayBuffer>], { type: asset.mime }))
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [asset])

  function move(event: PointerEvent<HTMLDivElement>): CropRect | undefined {
    const start = anchor.current
    if (!start || start.pointerId !== event.pointerId) return undefined
    const point = cursor(event)
    return {
      left: Math.min(start.point.x, point.x), right: Math.max(start.point.x, point.x),
      top: Math.min(start.point.y, point.y), bottom: Math.max(start.point.y, point.y),
    }
  }

  function setEdge(edge: keyof CropRect, amount: number) {
    const value = amount / 100
    setRect((current) => {
      const next = { ...current, [edge]: value }
      return cropIsValid(next) ? next : current
    })
  }

  async function apply() {
    if (pending || anchor.current || !ratio || !cropIsValid(rect) || unchanged) return
    setPending(true)
    setError('')
    try { setError(await onCrop(rect) ?? '') }
    catch { setError('Não foi possível recortar a imagem.') }
    finally { setPending(false) }
  }

  return (
    <dialog ref={dialog} className="quick-graph image-crop-dialog" aria-labelledby={title} aria-describedby={instructions}
      onCancel={(event) => { event.preventDefault(); if (!pending) onCancel() }}>
      <form onSubmit={(event) => { event.preventDefault(); void apply() }}>
        <h2 id={title}>Recortar imagem</h2>
        <p id={instructions}>Arraste para marcar o trecho que quer manter ou ajuste as bordas abaixo.</p>
        {source && <div className="image-crop-photo" style={ratio ? { width: `min(100%, ${42 * ratio}vh)` } : undefined}
          onPointerDown={(event) => {
            if (pending || !ratio || !event.isPrimary || event.button !== 0) return
            anchor.current = { point: cursor(event), pointerId: event.pointerId, before: rect }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            const next = move(event)
            if (next && cropIsValid(next)) setRect(next)
          }}
          onPointerUp={(event) => {
            if (event.pointerId !== anchor.current?.pointerId) return
            const next = move(event)
            setRect(next && cropIsValid(next) ? next : anchor.current.before)
            anchor.current = null
          }}
          onLostPointerCapture={(event) => {
            if (event.pointerId !== anchor.current?.pointerId) return
            setRect(anchor.current.before)
            anchor.current = null
          }}>
          <img src={source} alt="Prévia da imagem a recortar" draggable={false}
            onLoad={(event) => setRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
            onError={() => setError('Não foi possível carregar a prévia da imagem.')} />
          {ratio > 0 && <span className="image-crop-outline" style={{
            left: `${100 * rect.left}%`, top: `${100 * rect.top}%`,
            width: `${100 * (rect.right - rect.left)}%`, height: `${100 * (rect.bottom - rect.top)}%`,
          }} />}
        </div>}
        <div className="image-crop-controls">
          {edges.map(([edge, label]) => {
            const increasesInward = edge === 'left' || edge === 'top'
            const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }[edge] as keyof CropRect
            const inset = Math.round(100 * (increasesInward ? rect[edge] : 1 - rect[edge]))
            const maximum = Math.max(0, Math.round(100 * (increasesInward ? rect[opposite] : 1 - rect[opposite])) - 1)
            return <label key={edge}>{label}: {inset}%
              <input type="range" aria-label={`Borda ${label.toLowerCase()}`} min="0" max={maximum}
                value={inset} disabled={pending || !ratio} onChange={(event) => {
                  const value = Number(event.currentTarget.value)
                  setEdge(edge, increasesInward ? value : 100 - value)
                }} />
            </label>
          })}
        </div>
        {error && <p role="alert" className="quick-graph-error">{error}</p>}
        <div className="quick-graph-actions">
          <button type="button" onClick={() => setRect(FULL_CROP)} disabled={pending || CROP_EDGES.every((edge) => rect[edge] === FULL_CROP[edge])}>Restaurar área</button>
          <button type="button" onClick={onCancel} disabled={pending}>Cancelar</button>
          <button type="submit" disabled={pending || !ratio || unchanged}>{pending ? 'Aplicando…' : 'Aplicar recorte'}</button>
        </div>
      </form>
    </dialog>
  )
}
