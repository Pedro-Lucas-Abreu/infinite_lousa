import assert from 'node:assert/strict'

export async function imageCropSmoke(page, url, { waitFor, mouse, key }) {
  const button = (label) => page.evaluate((text) => {
    const target = [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text)
    if (!target || target.disabled) throw new Error(`Expected enabled ${text} button.`)
    target.click()
  }, label)
  const status = (message) => waitFor(page, (value) => [...document.querySelectorAll('[role="status"]')]
    .some((item) => item.textContent.includes(value)), message)
  const dialog = () => Boolean(document.querySelector('.image-crop-dialog[open]'))
  const saved = () => document.querySelector('[data-save-status="saved"]') !== null

  await button('Nova')
  await button('Apagar sem salvar')
  await waitFor(page, () => document.querySelector('.clear-undo') && !document.querySelector('.new-board-dialog[open]'))
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    const context = canvas.getContext('2d')
    context.fillStyle = '#ff0000'
    context.fillRect(0, 0, 60, 80)
    context.fillStyle = '#0000ff'
    context.fillRect(60, 0, 60, 80)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'crop-check.png', { type: 'image/png' }))
    const input = document.querySelector('input[aria-label="Imagem ou PDF"]')
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await status('Arquivo adicionado')

  const verifyPixels = (cropped) => waitFor(page, (isCropped) => {
    const canvas = document.querySelector('.surface canvas')
    const bounds = canvas.getBoundingClientRect()
    const context = canvas.getContext('2d')
    const at = (x) => context.getImageData(
      Math.floor(canvas.width * (0.5 + x / bounds.width)),
      Math.floor(canvas.height / 2), 1, 1).data
    const left = at(-30)
    const right = at(30)
    return (isCropped ? left[3] === 0 : left[0] > 240 && left[2] < 10 && left[3] === 255) &&
      right[0] < 10 && right[2] > 240 && right[3] === 255
  }, cropped)
  await verifyPixels(false)

  await page.evaluate(() => document.querySelector('[aria-keyshortcuts="V"]').click())
  const canvas = await page.evaluate(() => document.querySelector('.live-surface').getBoundingClientRect().toJSON())
  await mouse(page, 'mousePressed', canvas.x + canvas.width / 2, canvas.y + canvas.height / 2, 'left', 1)
  await mouse(page, 'mouseReleased', canvas.x + canvas.width / 2, canvas.y + canvas.height / 2, 'left')
  const cx = canvas.x + canvas.width / 2
  const cy = canvas.y + canvas.height / 2
  await mouse(page, 'mouseMoved', cx - 60, cy)
  await waitFor(page, () => document.querySelector('.live-surface').title === 'Arraste a borda para recortar')
  await mouse(page, 'mousePressed', cx - 60, cy, 'left', 1)
  await mouse(page, 'mouseMoved', cx, cy, 'none', 1)
  await verifyPixels(true)
  await mouse(page, 'mouseReleased', cx, cy, 'left')
  await verifyPixels(true)
  assert.equal(await page.evaluate(dialog), false)
  await mouse(page, 'mouseMoved', cx, cy)
  await mouse(page, 'mousePressed', cx, cy, 'left', 1)
  await mouse(page, 'mouseMoved', cx - 65, cy, 'none', 1)
  await mouse(page, 'mouseReleased', cx - 65, cy, 'left')
  await verifyPixels(false)
  await mouse(page, 'mouseMoved', cx - 60, cy)
  await mouse(page, 'mousePressed', cx - 60, cy, 'left', 1)
  await mouse(page, 'mouseMoved', cx, cy, 'none', 1)
  await verifyPixels(true)
  await key(page, 'Escape', 'Escape', 27)
  await key(page, 'Escape', 'Escape', 27, 'keyUp')
  await mouse(page, 'mouseReleased', cx, cy, 'left')
  await verifyPixels(false)
  await mouse(page, 'mousePressed', cx, cy, 'left', 1)
  await mouse(page, 'mouseReleased', cx, cy, 'left')
  async function openCrop() {
    await page.evaluate(() => document.querySelector('summary[title="Ações da seleção"]').click())
    await button('Recortar imagem')
    await waitFor(page, dialog)
    await waitFor(page, () => document.querySelector('.image-crop-photo img')?.naturalWidth === 120 &&
      document.querySelector('.image-crop-outline') !== null)
  }
  await openCrop()
  await page.evaluate(() => document.querySelector('input[aria-label="Borda esquerda"]').focus())
  await key(page, 'ArrowRight', 'ArrowRight', 39)
  await key(page, 'ArrowRight', 'ArrowRight', 39, 'keyUp')
  await waitFor(page, () => document.querySelector('input[aria-label="Borda esquerda"]').value === '1')
  await button('Restaurar área')
  await waitFor(page, () => document.querySelector('.image-crop-dialog button[type="submit"]').disabled)
  await key(page, 'Escape', 'Escape', 27)
  await key(page, 'Escape', 'Escape', 27, 'keyUp')
  await waitFor(page, () => !document.querySelector('.image-crop-dialog[open]'))
  await verifyPixels(false)

  await openCrop()
  // Let the dialog's image size and hit-test data reach the compositor before sending input.
  const preview = await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return document.querySelector('.image-crop-photo').getBoundingClientRect().toJSON()
  })
  const x = preview.x + preview.width / 2
  const top = preview.y + preview.height * 0.05
  const right = preview.x + preview.width * 0.95
  const bottom = preview.y + preview.height * 0.95
  await mouse(page, 'mouseMoved', x, top)
  await mouse(page, 'mousePressed', x, top, 'left', 1)
  await mouse(page, 'mouseMoved', right, bottom, 'none', 1)
  await mouse(page, 'mouseReleased', right, bottom, 'left')
  await waitFor(page, () => !document.querySelector('.image-crop-dialog button[type="submit"]').disabled)
  await button('Aplicar recorte')
  await waitFor(page, () => !document.querySelector('.image-crop-dialog[open]'))
  await verifyPixels(true)

  await page.evaluate(() => document.querySelector('button[aria-label="Desfazer"]').click())
  await verifyPixels(false)
  await page.evaluate(() => document.querySelector('button[aria-label="Refazer"]').click())
  await verifyPixels(true)
  await waitFor(page, saved)
  await page.navigate(`${url}/?image-crop-reload`)
  await waitFor(page, () => document.querySelector('.surface')?.getAttribute('aria-busy') === 'false')
  await verifyPixels(true)
  assert.equal(await page.evaluate(() => document.querySelector('.image-crop-dialog')), null)
}
