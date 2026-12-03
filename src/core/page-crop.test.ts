import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PageObject } from './types'
import { dragPageEdge, FULL_PAGE, recropPage, validPageCrop } from './page-crop'
import { readArchive, writeArchive } from '../documents/archive'
import { cropPdfFrameChanges, deletePdfPageChanges } from '../pdf/page-deletion'
import { framesForPages } from '../ui/frames'

const photo: PageObject = {
  id: 'photo', type: 'image', zIndex: 4, locked: false, transform: [0, 2, -3, 0, 50, -20],
  props: { width: 200, height: 100, assetId: 'original' },
}

test('crop geometry rejects empty, inverted and nonfinite crop rectangles', () => {
  for (const rect of [
    { ...FULL_PAGE, left: -.1 }, { ...FULL_PAGE, top: .8, bottom: .2 },
    { ...FULL_PAGE, right: 0 }, { ...FULL_PAGE, bottom: NaN },
  ]) {
    assert.equal(validPageCrop(rect), false)
    assert.equal(recropPage(photo, rect), photo)
  }
})

test('rotated or scaled photo uses its true edges and can restore the original extent', () => {
  const crop = { left: .25, top: .5, right: .75, bottom: 1 }
  const result = recropPage(photo, crop)
  assert.deepEqual(result.transform, [0, 2, -3, 0, -100, 80])
  assert.deepEqual(result.props, { width: 100, height: 50, assetId: 'original', crop })
  assert.deepEqual(recropPage(result, FULL_PAGE), photo)
  const partial = dragPageEdge(photo, 'left', { x: 30, y: 100 }, 1)
  assert.equal(partial.props.crop!.left, .25)
  assert.equal(partial.props.height, photo.props.height)
  assert.deepEqual(dragPageEdge(partial, 'left', { x: 0, y: -200 }, 1), photo)
  assert.equal(dragPageEdge(photo, 'left', { x: 0, y: 9000 }, 1).props.width > 0, true)
})

test('cropped locked PDF retains source and updates only its matching auto frame', () => {
  const page: PageObject = { ...photo, type: 'pdfPage', locked: true, props: { ...photo.props, pageIndex: 0 } }
  const [frame] = framesForPages([page], 0)
  const custom = { ...frame, id: 'custom', props: { ...frame.props, name: 'Quadro 2' } }
  const cropped = dragPageEdge(page, 'right', { x: 0, y: -200 }, 1)
  const changes = cropPdfFrameChanges([page, frame, custom], page, cropped)
  assert.equal(cropped.locked, true)
  assert.equal(changes.length, 1)
  const frameAfter = changes[0].after!
  assert.deepEqual(frameAfter.transform, cropped.transform)
  assert.equal(deletePdfPageChanges([cropped, frameAfter, custom], page.id)[1].after, undefined)
  const bytes = new Uint8Array([37, 80, 68, 70])
  const archive = readArchive(writeArchive({
    scene: { version: 1, objects: [cropped, frameAfter, custom] },
    assets: [{ id: 'original', mime: 'application/pdf', bytes }],
  }))
  assert.deepEqual(archive.assets[0].bytes, bytes)
  assert.deepEqual(archive.scene.objects.find((o) => o.id === page.id), cropped)
})
