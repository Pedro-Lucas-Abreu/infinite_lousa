import type { Bounds, EquationPath } from '../core/types'
import { renderEquation } from '../equations/render'
import { MAX_RICH_GEOMETRY, MAX_RICH_PATHS, MAX_RICH_RUNS, parseRichText, symbolLatex } from './source'

interface RunBox { x: number; y: number; width: number; height: number; url?: string }
export interface TextRun extends RunBox { kind: 'text'; text: string; baseline: number }
export interface MathRun extends RunBox { kind: 'math'; paths: readonly EquationPath[] }
export type RichRun = TextRun | MathRun
export interface RichLayout { width: number; height: number; runs: readonly RichRun[] }

type Pending = (Omit<TextRun, 'x' | 'y'> | Omit<MathRun, 'x' | 'y'>) & { ascent: number }
export type MeasureText = (text: string, size: number) => number
export const linkColor = (dark: boolean) => dark ? '#91c7ff' : '#174b9f'

export function linkUnderline(run: RichRun, fontSize: number): { y: number; size: number } {
  return { y: run.height - fontSize * 0.12, size: fontSize / 24 }
}

export async function layoutRichText(source: string, size: number, measure: MeasureText): Promise<RichLayout> {
  const spans = parseRichText(source.replace(/\r\n?/g, '\n'))
  const rows: { runs: Pending[]; display: boolean }[] = []
  let row: Pending[] = []
  let width = 1, height = 0, count = 0, paths = 0, geometry = 0
  const runs: RichRun[] = []
  function flush(force = false, display = false) {
    if (row.length || force) rows.push({ runs: row, display })
    row = []
  }
  function add(run: Pending) {
    if (++count > MAX_RICH_RUNS) throw new Error('O texto contém trechos demais.')
    row.push(run)
  }
  function addText(text: string, url?: string) {
    if (!text) return
    text = text.normalize('NFC').replaceAll('\t', '    ')
    add({ kind: 'text', text, baseline: size, ascent: size, width: Math.max(0, measure(text, size)),
      height: size * 1.25, ...(url ? { url } : {}) })
  }
  async function addMath(latex: string, display: boolean, url?: string, symbol = false) {
    if (!latex.trim()) return
    const vector = await renderEquation(latex, size, display)
    paths += vector.paths.length
    geometry += vector.paths.reduce((sum, { d }) => sum + d.length, 0)
    if (paths > MAX_RICH_PATHS || geometry > MAX_RICH_GEOMETRY) throw new Error('O texto contém detalhes matemáticos demais.')
    const { baseline, ...box } = vector
    add({ kind: 'math', ...box, ascent: symbol ? Math.min(size, baseline) : baseline, ...(url ? { url } : {}) })
  }

  let afterDisplay = false
  for (const span of spans) {
    if (span.kind === 'math') {
      if (span.display) flush()
      await addMath(span.value, span.display)
      if (span.display) flush(false, true)
      afterDisplay = span.display
      continue
    }
    let value = span.value
    if (afterDisplay && span.kind === 'text') value = value.replace(/^[ \t]*\n/, '')
    afterDisplay = false
    const url = span.kind === 'link' ? span.url : undefined
    for (const [lineIndex, line] of value.split('\n').entries()) {
      if (lineIndex > 0) flush(true)
      let buffer = ''
      for (const char of line) {
        const command = symbolLatex.get(char)
        if (!command) { buffer += char; continue }
        addText(buffer, url)
        buffer = ''
        await addMath(command, false, url, true)
      }
      addText(buffer, url)
    }
  }
  flush()
  const widths = rows.map((item) => item.runs.reduce((sum, run) => sum + run.width, 0))
  width = Math.max(width, ...widths)
  rows.forEach(({ runs: line, display }, index) => {
    const ascent = Math.max(size, ...line.map((run) => run.ascent))
    const descent = Math.max(size / 4, ...line.map((run) => run.height - run.ascent))
    let x = display ? (width - widths[index]) / 2 : 0
    for (const { ascent: above, ...run } of line) {
      runs.push({ ...run, x, y: height + ascent - above })
      x += run.width
    }
    height += ascent + descent
  })
  return { width, height: height || size * 1.25, runs }
}

export function runBounds(run: RichRun): Bounds {
  return { minX: run.x, minY: run.y, maxX: run.x + run.width, maxY: run.y + run.height }
}
