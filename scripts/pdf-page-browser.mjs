import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { PDFDocument } from '@cantoo/pdf-lib'

export async function pdfPageSmoke(page, url, waitFor) {
  await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  const source = await PDFDocument.create()
  for (const width of [190, 210, 235]) source.addPage([width, 280])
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
