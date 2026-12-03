import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { PDFDocument, rgb } from '@cantoo/pdf-lib'

export async function pdfPageSmoke(page, url, { waitFor, mouse }) {
  await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  const source = await PDFDocument.create()
  for (const width of [190, 210, 235]) {
    const sheet = source.addPage([width, 280])
    sheet.drawRectangle({ x: 0, y: 0, width: width / 2, height: 280, color: rgb(1, 0, 0) })
    sheet.drawRectangle({ x: width / 2, y: 0, width: width / 2, height: 280, color: rgb(0, 0, 1) })
  }
  const fixture = join(resolve('test-results'), 'three-pages.pdf')
  await writeFile(fixture, await source.save())
  const button = (label) => page.evaluate((text) => {
    const target = [...document.querySelectorAll('.toolbar button')].find((candidate) => candidate.textContent.trim() === text)
    if (!target || target.disabled) throw new Error(`Button unavailable: ${text}`)
    target.click()
  }, label)
  const { root } = await page.send('DOM.getDocument')
  const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[aria-label="Imagem ou PDF"]' })
  await page.send('DOM.setFileInputFiles', { nodeId, files: [fixture] })
  const saved = () => document.querySelector('[data-save-status="saved"]') !== null
  const hasPage = (number) => [...document.querySelectorAll('.pdf-page-action button')]
    .some((candidate) => candidate.textContent.trim() === `Excluir página ${number}`)
  await waitFor(page, hasPage, 3)
  await waitFor(page, saved)
  await page.evaluate(() => {
    const menu = [...document.querySelectorAll('.toolbar summary')].find((item) => item.textContent.trim() === 'Quadros')
    if (!menu.parentElement.open) menu.click()
  })
  await button('Enquadrar quadro')
  await page.evaluate(() => { document.querySelector('.frame-actions').parentElement.open = false })
  await page.evaluate(() => document.querySelector('[aria-keyshortcuts="V"]').click())
  const region = await page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('.live-surface').getBoundingClientRect()
    const zoom = Math.min((width - 28) / 190, (height - 28) / 280)
    return { cx: x + width / 2, cy: y + height / 2, half: 95 * zoom }
  })
  const { cx, cy, half } = region
  const verify = (cropped) => waitFor(page, (partial, distance) => {
    const canvas = document.querySelector('.surface canvas')
    const rect = canvas.getBoundingClientRect()
    const context = canvas.getContext('2d')
    const at = (x) => context.getImageData(Math.round(canvas.width * (0.5 + x / rect.width)), Math.floor(canvas.height / 2), 1, 1).data
    const a = at(-distance), b = at(distance)
    return (partial ? a[3] === 0 : a[0] > 240 && a[2] < 10) && b[0] < 10 && b[2] > 240
  }, cropped, half / 2)
  await verify(false)
  await mouse(page, 'mouseMoved', cx + half / 2, cy)
  await mouse(page, 'mousePressed', cx + half / 2, cy, 'left', 1)
  await mouse(page, 'mouseReleased', cx + half / 2, cy, 'left')
  await mouse(page, 'mouseMoved', cx - half, cy)
  await waitFor(page, () => document.querySelector('.live-surface').title === 'Arraste a borda para recortar')
  await mouse(page, 'mousePressed', cx - half, cy, 'left', 1)
  await mouse(page, 'mouseMoved', cx, cy, 'none', 1)
  await verify(true)
  await mouse(page, 'mouseReleased', cx, cy, 'left')
  await verify(true)
  await waitFor(page, saved)
  assert.equal(await page.evaluate(() => document.querySelector('.image-crop-dialog')), null)
  await page.evaluate(() => document.querySelector('button[aria-label="Desfazer"]').click())
  await verify(false)
  await page.evaluate(() => document.querySelector('button[aria-label="Refazer"]').click())
  await verify(true)
  await waitFor(page, saved)
  await page.navigate(`${url}/?pdf-crop-reload`)
  await waitFor(page, hasPage, 3)
  await page.evaluate(() => { document.querySelector('.frame-actions').parentElement.open = true })
  // After reopening, the persisted half-page's auto-frame fits to the center of the viewport.
  await button('Enquadrar quadro')
  await waitFor(page, () => {
    const canvas = document.querySelector('.surface canvas')
    const b = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data
    return b[0] < 10 && b[2] > 240
  })
  await button('Excluir página 2')
  const actualPages = () => [...document.querySelectorAll('.pdf-page-action button')]
    .map((candidate) => candidate.textContent.trim()).filter((label) => label.startsWith('Destravar página'))
  const actualFrames = () => [...document.querySelectorAll('.frame-navigation option')].map((option) => option.textContent.trim())
  const remaining = ['Destravar página 1', 'Destravar página 3']
  assert.deepEqual(await page.evaluate(actualPages), remaining)
  assert.deepEqual(await page.evaluate(actualFrames), ['Página 1', 'Página 3'])
  await waitFor(page, saved)

  await page.navigate(`${url}/?pdf-removal-test`)
  await waitFor(page, hasPage, 3)
  assert.deepEqual(await page.evaluate(actualPages), remaining)
  await page.evaluate(() => document.querySelector('button[aria-label="Desfazer"]').click())
  await waitFor(page, hasPage, 2)
  assert.deepEqual(await page.evaluate(actualFrames), ['Página 1', 'Página 2', 'Página 3'])
  await waitFor(page, saved)
  await page.evaluate(() => document.querySelector('button[aria-label="Refazer"]').click())
  assert.deepEqual(await page.evaluate(actualPages), remaining)
  await waitFor(page, saved)
}
