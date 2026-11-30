import assert from 'node:assert/strict'
import test from 'node:test'
import type { RichTextObject } from '../core/types'
import { layoutRichText, runBounds } from './layout'
import { linkAtWorldPoint, pdfLinkBounds } from './links'
import { editRichText, linkAtSelection, linkSource, parseRichText, pastedRichText, plainSource,
  textSymbols, validatedUrl } from './source'

const measure = (text: string, size: number) => text.length * size / 2

test('parses inline and display LaTeX without swallowing currency or old plain text', () => {
  const [first, inline, middle, display, last] = parseRichText('R$ 50 e R$ 10; A área é $A=\\pi r^2$ e custa \\$5.\n$$x^2$$\nFim.')
  assert.equal(first.value, 'R$ 50 e R$ 10; A área é ')
  assert.deepEqual(inline.kind === 'math' && [inline.value, inline.display], ['A=\\pi r^2', false])
  assert.equal(middle.value, ' e custa $5.\n')
  assert.deepEqual(display.kind === 'math' && [display.value, display.display], ['x^2', true])
  assert.equal(last.value, '\nFim.')
  const legacy = 'Exemplo $a$ e [texto](https://example.com) e \\frac'
  assert.deepEqual(parseRichText(plainSource(legacy)), [{ kind: 'text', value: legacy }])
  assert.deepEqual(parseRichText('R$ 40 e $ sem par'), [{ kind: 'text', value: 'R$ 40 e $ sem par' }])
})

test('Tab replaces standalone words with Unicode outside LaTeX and preserves formula shortcuts', () => {
  for (const [word, { symbol }] of Object.entries(textSymbols)) {
    const source = 'exemplo ' + word + '.'
    assert.equal(editRichText(source, source.length - 1, source.length - 1, 'Tab')?.value, 'exemplo ' + symbol + '.')
  }
  assert.equal(editRichText('apito', 3, 3, 'Tab'), undefined)
  assert.equal(editRichText('\\pi', 3, 3, 'Tab'), undefined)
  assert.equal(editRichText('piñata', 2, 2, 'Tab'), undefined)
  assert.equal(editRichText('pi', 2, 2, 'i'), undefined)
  assert.equal(editRichText('$$frac$$', 6, 6, 'Tab')?.value, '$$\\frac{}{}$$')
  assert.equal(editRichText('$x$', 2, 2, '^')?.value, '$x^{}$')
})

test('accepts only HTTP(S) addresses and supports pasted and custom link labels', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,abc', 'ftp://example.com', '//example.com',
    'https://', 'https://example.com/a b', 'https://user@example.com', 'https:\\example.com', 'https://exa\nmple.com']) {
    assert.equal(validatedUrl(url), undefined, url)
  }
  assert.equal(validatedUrl(' HTTPS://EXAMPLE.com '), 'https://example.com/')
  const label = '[π] custa R$ 50 \\ aqui'
  const source = linkSource(label, 'https://example.com/a(b)?q=π')
  const link = linkAtSelection(source, 2, 4)!
  assert.equal(link.value, label)
  assert.equal(link.url, 'https://example.com/a%28b%29?q=%CF%80')
  const pasted = pastedRichText('Acesse (https://example.com/teste). E http://example.org/path?x=2&y=3')!
  assert.deepEqual(parseRichText(pasted).filter((span) => span.kind === 'link').map(({ url }) => url),
    ['https://example.com/teste', 'http://example.org/path?x=2&y=3'])
  assert.equal(pastedRichText('javascript:alert(1)'), undefined)
  assert.equal(parseRichText('[link](javascript:alert)').some(({ kind }) => kind === 'link'), false)
})

test('aligns inline math with text, sets display math on its own row, and vectors mathematical symbols', async () => {
  const layout = await layoutRichText('Preço R$ 45, π e $\\frac{1}{2}$.\n$$x^2$$\nFim.', 20, measure)
  const [plain, pi, and, fraction, dot, display, last] = layout.runs
  assert.equal(plain.kind, 'text')
  assert.equal(pi.kind, 'math')
  assert.equal(fraction.kind, 'math')
  assert.equal(and.kind === 'text' && dot.kind === 'text' && and.y + and.baseline === dot.y + dot.baseline, true)
  assert.ok(display.y > fraction.y && last.y > display.y)
  assert.equal(display.x, (layout.width - display.width) / 2)
  assert.ok(layout.runs.every((run) => run.y + run.height <= layout.height + 1e-8))
  const symbols = await layoutRichText(Object.values(textSymbols).map(({ symbol }) => symbol).join(' '), 20, measure)
  assert.ok(symbols.runs.some(({ kind }) => kind === 'math'))
  await assert.rejects(layoutRichText('$\\frac{x}{$', 20, measure), /LaTeX inválido/)
})

test('link hit testing and PDF areas follow scale, rotation and frame clipping', async () => {
  const source = 'Vá em [pi π](https://example.com/)!'
  const layout = await layoutRichText(source, 20, measure)
  const object: RichTextObject = { id: 'link', type: 'richText', transform: [0, 2, -3, 0, 300, 50], zIndex: 0,
    locked: false, props: { ...layout, source, fontSize: 20, color: '#192038' } }
  const run = layout.runs.find((run) => run.url)!
  const target = { x: 300 - 3 * (run.y + run.height / 2), y: 50 + 2 * (run.x + run.width / 2) }
  assert.equal(linkAtWorldPoint(object, target), 'https://example.com/')
  assert.equal(linkAtWorldPoint(object, { ...target, y: 52 }), undefined)
  assert.deepEqual(pdfLinkBounds({ minX: 0, minY: 0, maxX: 10, maxY: 20 }, [0, 2, -3, 0, 300, 50],
    { minX: 210, minY: 10, maxX: 320, maxY: 100 }, 0.5),
  { rect: [15, 15, 45, 25], quads: [45, 25, 45, 15, 15, 25, 15, 15] })
  const clipped = pdfLinkBounds(runBounds(run), object.transform,
    { minX: target.x, minY: target.y, maxX: 320, maxY: 400 }, 1)!
  assert.equal(clipped.rect[0], 0)
  assert.equal(clipped.quads.length, 8)
  assert.equal(pdfLinkBounds(runBounds(run), object.transform, { minX: 0, minY: 0, maxX: 20, maxY: 20 }, 1), undefined)
})
