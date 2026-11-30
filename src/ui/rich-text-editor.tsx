import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Point } from '../core/types'
import type { LatexEdit } from '../equations/editing'
import { layoutRichText, linkColor, type MeasureText, type RichLayout } from '../richtext/layout'
import { editRichText, linkAtSelection, linkSource, mathAtSelection, MAX_RICH_SOURCE, parseRichText,
  pastedRichText, plainSource, sourceEdit, textSymbols, validatedUrl } from '../richtext/source'
import { findShortcut, shortcutAria } from '../shortcuts'

interface Props {
  initial: string
  caret?: number
  editing: boolean
  position: Point
  color: string
  fontSize: number
  measure: MeasureText
  startLink?: boolean
  onSave: (source: string, layout: RichLayout) => void
  onCancel: () => void
}
interface LinkDraft { from: number; to: number; label: string; address: string; editing?: true }

const searchKey = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function RichTextEditor({ initial, caret, editing, position, color, fontSize, measure, startLink, onSave, onCancel }: Props) {
  const id = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const urlField = useRef<HTMLInputElement>(null)
  const symbolSearch = useRef<HTMLInputElement>(null)
  const range = useRef({ start: caret ?? initial.length, end: caret ?? initial.length })
  const pending = useRef<typeof range.current | null>(null)
  const infinity = useRef<LatexEdit | undefined>(undefined)
  const [source, setSource] = useState(initial)
  const [preview, setPreview] = useState<{ source: string; layout?: RichLayout; error?: string }>()
  const [symbolQuery, setSymbolQuery] = useState<string | null>(null)
  const [link, setLink] = useState<LinkDraft | null>(() => {
    if (!startLink) return null
    const spans = parseRichText(initial)
    const existing = spans.find((span) => span.kind === 'link')
    if (existing?.kind === 'link') {
      return { from: existing.from, to: existing.to, label: existing.value, address: existing.url, editing: true }
    }
    if (spans.some((span) => span.kind === 'math')) return { from: initial.length, to: initial.length, label: '', address: '' }
    return { from: 0, to: initial.length, label: spans.map((span) => span.value).join('').replace(/\s+/g, ' '), address: '' }
  })
  const [linkError, setLinkError] = useState('')
  const [saving, setSaving] = useState(false)
  const alive = useRef(false)

  useLayoutEffect(() => {
    alive.current = true
    field.current?.focus()
    field.current?.setSelectionRange(range.current.start, range.current.end)
    return () => { alive.current = false }
  }, [])
  useLayoutEffect(() => {
    if (link) urlField.current?.focus()
  }, [Boolean(link)])
  useLayoutEffect(() => {
    if (symbolQuery !== null) symbolSearch.current?.focus()
  }, [symbolQuery !== null])
  useLayoutEffect(() => {
    if (!pending.current) return
    const { start, end } = pending.current
    field.current?.setSelectionRange(start, end)
    pending.current = null
  }, [source])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      void layoutRichText(source, fontSize, measure).then((layout) => {
        if (active) setPreview({ source, layout })
      }).catch((error: unknown) => {
        if (active) setPreview({ source, error: error instanceof Error ? error.message : 'Confira o conteúdo.' })
      })
    }, 100)
    return () => { active = false; window.clearTimeout(timer) }
  }, [source, fontSize, measure])

  function selection() {
    const input = field.current
    return input ? { start: input.selectionStart, end: input.selectionEnd } : range.current
  }

  function apply(edit: LatexEdit) {
    if (edit.value.length > MAX_RICH_SOURCE) return
    range.current = { start: edit.start, end: edit.end }
    field.current?.focus()
    if (edit.value === source) field.current?.setSelectionRange(edit.start, edit.end)
    else { pending.current = range.current; setSource(edit.value) }
  }

  function insertMath(display: boolean) {
    const { start, end } = selection()
    if (mathAtSelection(source, start, end)) { field.current?.focus(); return }
    const delimiter = display ? '$$' : '$'
    const value = source.slice(start, end)
    apply(sourceEdit(source, start, end, delimiter + value + delimiter, delimiter.length + value.length))
  }

  function openLink() {
    const { start, end } = selection()
    const existing = linkAtSelection(source, start, end)
    setSymbolQuery(null)
    setLinkError('')
    if (existing) setLink({ from: existing.from, to: existing.to, label: existing.value, address: existing.url, editing: true })
    else if (!parseRichText(source).some((span) => span.kind !== 'text' && start < span.to && end > span.from)) {
      setLink({ from: start, to: end, label: source.slice(start, end).replace(/\s+/g, ' '), address: '' })
    }
  }

  function closeLink() {
    setLink(null)
    setLinkError('')
    field.current?.focus()
  }

  function saveLink() {
    if (!link) return
    const url = validatedUrl(link.address)
    if (!url) { setLinkError('Digite um endereço HTTP ou HTTPS válido.'); return }
    const value = linkSource(link.label.trim() || url, url)
    if (source.length - (link.to - link.from) + value.length > MAX_RICH_SOURCE) {
      setLinkError('O texto ficará longo demais.'); return
    }
    closeLink()
    apply(sourceEdit(source, link.from, link.to, value))
  }

  async function save() {
    if (saving || link || preview?.source === source && preview.error) return
    const hasContent = parseRichText(source).some((item) => Boolean(item.value.trim()))
    if (!editing && !hasContent) return
    setSaving(true)
    try {
      const layout = preview?.source === source && preview.layout ? preview.layout : await layoutRichText(source, fontSize, measure)
      if (alive.current) onSave(source, layout)
    } catch (error) {
      if (alive.current) setPreview({ source, error: error instanceof Error ? error.message : 'Confira o conteúdo.' })
    } finally {
      if (alive.current) setSaving(false)
    }
  }

  const current = preview?.source === source ? preview : undefined
  const geometry = current?.layout
  const scale = 22 / fontSize
  return <form className="rich-text-editor" data-board-editor aria-label="Editor de texto matemático"
    style={{ left: position.x, top: position.y, maxHeight: 'calc(100% - ' + (position.y + 8) + 'px)' }}
    onSubmit={(event) => { event.preventDefault(); void save() }}
    onKeyDown={(event) => {
      const previous = infinity.current
      infinity.current = undefined
      const action = findShortcut(event.nativeEvent, 'rich-text')
      if (action === 'rich-cancel') {
        event.preventDefault()
        if (link) closeLink()
        else if (symbolQuery !== null) { setSymbolQuery(null); field.current?.focus() }
        else if (!saving) onCancel()
      } else if (action === 'rich-link' && !saving && !link) {
        event.preventDefault()
        openLink()
      } else if (action === 'rich-save' && link && event.target instanceof HTMLInputElement) {
        event.preventDefault()
        saveLink()
      } else if (action === 'rich-save' && event.target === symbolSearch.current) {
        event.preventDefault()
      } else if (event.target === field.current && !saving) {
        if (action === 'rich-save') { event.preventDefault(); void save(); return }
        if (action !== 'rich-expand' && action !== 'rich-typing') return
        const { start, end } = selection()
        const edit = editRichText(source, start, end, event.key, previous)
        if (!edit || edit.value.length > MAX_RICH_SOURCE) return
        event.preventDefault()
        if (edit.infinityContinuation) {
          // LaTeX continuation offsets belong to the formula, not the full text.
          const math = mathAtSelection(edit.value, edit.start, edit.end)
          if (math) infinity.current = { value: math.value, start: edit.start - math.start,
            end: edit.end - math.start, infinityContinuation: edit.infinityContinuation }
        }
        apply(edit)
      }
    }}>
    <div className="rich-tools">
      <button type="button" disabled={saving || Boolean(link)} aria-expanded={symbolQuery !== null}
        onClick={() => setSymbolQuery(symbolQuery === null ? '' : null)}>Símbolos</button>
      <button type="button" disabled={saving || Boolean(link)} onClick={() => insertMath(false)}>Fórmula em linha</button>
      <button type="button" disabled={saving || Boolean(link)} onClick={() => insertMath(true)}>Fórmula destacada</button>
      <button type="button" disabled={saving || Boolean(link)} aria-keyshortcuts={shortcutAria('rich-link')} onClick={openLink}>Link</button>
    </div>
    {symbolQuery !== null && <div className="rich-symbols">
      <label>Buscar símbolo<input ref={symbolSearch} type="search" value={symbolQuery} onChange={(event) => setSymbolQuery(event.target.value)} /></label>
      <div className="rich-symbol-grid">
        {Object.entries(textSymbols).filter(([token, item]) => searchKey([item.name, item.symbol, token].join(' ')).includes(searchKey(symbolQuery.trim())))
          .map(([token, { name, symbol, latex }]) => <button type="button" key={token} aria-label={name}
            title={name + ' · ' + token + ' + Tab'} onClick={() => {
              const { start, end } = selection()
              const math = mathAtSelection(source, start, end)
              setSymbolQuery(null)
              apply(sourceEdit(source, start, end, math ? latex + ' ' : symbol))
            }}>{symbol}</button>)}
      </div>
    </div>}
    <label htmlFor={id}>Texto e fórmulas</label>
    <textarea ref={field} id={id} rows={3} spellCheck={false} maxLength={MAX_RICH_SOURCE}
      readOnly={saving || Boolean(link)} value={source} placeholder={'Ex.: A área é $\\pi r^2$.'}
      onChange={(event) => { infinity.current = undefined; setSource(event.target.value) }}
      onPointerDown={() => { infinity.current = undefined }}
      onBlur={() => { infinity.current = undefined }}
      onPaste={(event) => {
        if (saving || link) return
        const { start, end } = selection()
        if (mathAtSelection(source, start, end)) return
        const value = pastedRichText(event.clipboardData.getData('text/plain'))
        if (!value || source.length - end + start + value.length > MAX_RICH_SOURCE) return
        event.preventDefault()
        apply(sourceEdit(source, start, end, value))
      }} />
    {link && <fieldset className="rich-link-fields">
      <legend>{link.editing ? 'Editar link' : 'Inserir link'}</legend>
      <label>Texto exibido<input value={link.label} maxLength={4096} onChange={(event) => setLink({ ...link, label: event.target.value })} /></label>
      <label>Endereço<input ref={urlField} value={link.address} maxLength={4096} placeholder="https://"
        onChange={(event) => { setLink({ ...link, address: event.target.value }); setLinkError('') }} /></label>
      {linkError && <p role="alert">{linkError}</p>}
      <div className="rich-tools">
        <button type="button" onClick={saveLink}>Aplicar link</button>
        {link.editing && <button type="button" onClick={() => {
          closeLink()
          apply(sourceEdit(source, link.from, link.to, plainSource(link.label)))
        }}>Remover link</button>}
        <button type="button" onClick={closeLink}>Voltar</button>
      </div>
    </fieldset>}
    <div className="equation-preview rich-preview" aria-label="Prévia" aria-live="polite">
      {geometry?.runs.length ? <svg role="img" aria-label="Prévia do texto matemático"
        width={geometry.width * scale} height={geometry.height * scale} viewBox={'0 0 ' + geometry.width + ' ' + geometry.height}>
        {geometry.runs.map((run, index) => {
          const ink = run.url ? linkColor(false) : color
          return <g key={index} transform={'translate(' + run.x + ' ' + run.y + ')'} fill={ink}>
            {run.kind === 'text' ? <text y={run.baseline} fontSize={fontSize} fontFamily="Arial, sans-serif"
              style={{ whiteSpace: 'pre' }}>{run.text}</text> :
              run.paths.map(({ d, transform }, i) => <path key={i} d={d} transform={'matrix(' + transform.join(' ') + ')'} />)}
            {run.url && <path d={'M0 ' + (run.height - fontSize * .12) + 'h' + run.width} stroke={ink} strokeWidth={fontSize / 24} />}
          </g>
        })}
      </svg> : <span>{current?.error ?? (source && !current ? 'Preparando prévia…' : 'A prévia aparece aqui.')}</span>}
    </div>
    <div className="equation-actions">
      <button type="button" onClick={onCancel}>Cancelar</button>
      <button type="submit" disabled={saving || Boolean(link) || Boolean(current?.error)}>{editing ? 'Salvar' : 'Inserir'}</button>
    </div>
  </form>
}
