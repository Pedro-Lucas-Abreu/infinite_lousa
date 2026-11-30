import { editLatex, type LatexEdit } from '../equations/editing'
import { latexExpansionDetails } from '../equations/shortcuts'

export const MAX_RICH_SOURCE = 16_384
export const MAX_RICH_RUNS = 1_024
export const MAX_RICH_PATHS = 8_192
export const MAX_RICH_GEOMETRY = 4_000_000

export const textSymbols = {
  ...Object.fromEntries(Object.entries(latexExpansionDetails).filter(([, value]) => [...value.preview].length === 1)
    .map(([key, { name, preview, code }]) => [key, { name, symbol: preview, latex: key === 'deg' ? '{}^\\circ' : code }])),
  sqrt: { name: 'Raiz quadrada', symbol: '√', latex: '\\surd' },
  Delta: { name: 'Delta maiúsculo', symbol: 'Δ', latex: '\\Delta' },
  in: { name: 'Pertence a', symbol: '∈', latex: '\\in' },
  rightarrow: { name: 'Seta para a direita', symbol: '→', latex: '\\rightarrow' },
} as Readonly<Record<string, { name: string; symbol: string; latex: string }>>

export const symbolLatex = new Map(Object.values(textSymbols).map(({ symbol, latex }) => [symbol, latex]))
// These symbols are already encoded by the PDF text font.
for (const symbol of ['±', '×', '÷', '°']) symbolLatex.delete(symbol)

export interface MathSpan { kind: 'math'; from: number; to: number; start: number; end: number; display: boolean; value: string }
export interface LinkSpan { kind: 'link'; from: number; to: number; value: string; url: string }
interface TextSpan { kind: 'text'; value: string }
export type Span = MathSpan | LinkSpan | TextSpan

function escaped(source: string, index: number): boolean {
  let count = 0
  while (source[--index] === '\\') count++
  return count % 2 === 1
}

export function validatedUrl(value: string): string | undefined {
  const input = value.trim()
  if (input.length > 4_096 || !/^https?:\/\/[^/?#]/i.test(input) || /[\s\\\p{Cc}]/u.test(input)) return
  try {
    const url = new URL(input)
    if (!url.hostname || url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return
    if (url.href.length <= 4_096) return url.href
  } catch { return }
}

function linkAt(source: string, from: number): LinkSpan | undefined {
  const match = /^\[((?:\\[\\\[\]$]|[^\[\]\\\n])+)\]\(([^()\s]+)\)/u.exec(source.slice(from))
  if (!match) return
  const url = validatedUrl(match[2])
  if (!url) return
  return { kind: 'link', from, to: from + match[0].length, value: match[1].replace(/\\([\\\[\]$])/g, '$1'), url }
}

export function linkSource(label: string, url: string): string {
  return '[' + label.replace(/[\\[\]$]/g, '\\$&') + '](' + url.replaceAll('(', '%28').replaceAll(')', '%29') + ')'
}

export function plainSource(text: string): string {
  return text.replace(/[\\$\[]/g, '\\$&')
}

function currency(source: string, index: number): boolean {
  return source[index - 1] === 'R' && /^\s*\d/.test(source.slice(index + 1))
}

function mathAt(source: string, from: number): MathSpan | undefined {
  if (currency(source, from)) return
  const display = source[from + 1] === '$'
  const delimiter = display ? '$$' : '$'
  const start = from + delimiter.length
  for (let i = start; i < source.length; i++) {
    if (!display && source[i] === '\n') return
    if (source[i] !== '$' || escaped(source, i) || currency(source, i)) continue
    if (display && source[i + 1] !== '$') continue
    if (!display && source[i + 1] === '$') return
    return { kind: 'math', from, to: i + delimiter.length, start, end: i, display, value: source.slice(start, i) }
  }
}

export function parseRichText(source: string): Span[] {
  const result: Span[] = []
  let plain = ''
  for (let index = 0; index < source.length;) {
    const char = source[index]
    if (char === '\\' && /[\\$\[]/.test(source[index + 1] ?? '')) {
      plain += source[index + 1]
      index += 2
      continue
    }
    const span = char === '[' ? linkAt(source, index) : char === '$' ? mathAt(source, index) : undefined
    if (span) {
      if (plain) result.push({ kind: 'text', value: plain })
      plain = ''
      result.push(span)
      index = span.to
    } else {
      if (char === '$' && source[index + 1] === '$') { plain += '$$'; index += 2 }
      else { plain += char; index++ }
    }
  }
  if (plain) result.push({ kind: 'text', value: plain })
  return result
}

export function sourceEdit(source: string, from: number, to: number, value: string, caret = value.length): LatexEdit {
  return { value: source.slice(0, from) + value + source.slice(to), start: from + caret, end: from + caret }
}

export function mathAtSelection(source: string, start: number, end: number): MathSpan | undefined {
  return parseRichText(source).find((part): part is MathSpan => part.kind === 'math' && start >= part.start && end <= part.end)
}

export function linkAtSelection(source: string, start: number, end: number): LinkSpan | undefined {
  return parseRichText(source).find((part): part is LinkSpan => part.kind === 'link' && start >= part.from && end <= part.to)
}

export function editRichText(source: string, start: number, end: number, key: string, previous?: LatexEdit): LatexEdit | undefined {
  const math = mathAtSelection(source, start, end)
  if (math) {
    const edit = editLatex(math.value, start - math.start, end - math.start, key, previous)
    if (!edit) return
    return { ...sourceEdit(source, math.start, math.end, edit.value, edit.start), end: math.start + edit.end,
      infinityContinuation: edit.infinityContinuation }
  }
  if (key !== 'Tab' || start !== end || linkAtSelection(source, start, end)) return
  const word = /[\p{L}\p{N}\p{M}_]+$/u.exec(source.slice(0, start))
  if (!word || !Object.hasOwn(textSymbols, word[0]) || source[word.index - 1] === '\\' ||
    /^[\p{L}\p{N}\p{M}_]/u.test(source.slice(end))) return
  return sourceEdit(source, word.index, end, textSymbols[word[0]].symbol)
}

export function pastedRichText(text: string): string | undefined {
  const direct = validatedUrl(text)
  if (direct) return linkSource(text.trim(), direct)
  let linked = false
  const source = text.replace(/https?:\/\/[^\s<>"\u0000-\u001f]+/gi, (match) => {
    const url = match.replace(/[.,;!?]+$/, '')
    const balanced = url.replace(/\)+$/, (ending, index: number) => {
      const prefix = url.slice(0, index)
      const open = (prefix.match(/\(/g) ?? []).length - (prefix.match(/\)/g) ?? []).length
      return ')'.repeat(Math.min(ending.length, Math.max(open, 0)))
    })
    const valid = validatedUrl(balanced)
    if (!valid) return match
    linked = true
    return linkSource(balanced, valid) + match.slice(balanced.length)
  })
  return linked ? source : undefined
}
