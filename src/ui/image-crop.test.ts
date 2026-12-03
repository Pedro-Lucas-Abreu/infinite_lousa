import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PageObject } from '../core/types'
import { croppedImage, cropIsFull, cropIsValid, cropPixels, FULL_CROP } from './image-crop'

const image: PageObject = {
  id: 'photo', type: 'image', zIndex: 4, locked: false, transform: [0, 2, -3, 0, 50, -20],
  props: { width: 200, height: 100, assetId: 'original' },
}

test('crop pixel bounds preserve the selected fraction and clamp to the source', () => {
  assert.deepEqual(cropPixels({ left: .58, top: .12, right: .9, bottom: .86 }, 50, 50), {
    x: 29, y: 6, width: 16, height: 37,
  })
  assert.deepEqual(cropPixels({ left: .75, top: .7, right: 1, bottom: 1 }, 1, 1), {
    x: 0, y: 0, width: 1, height: 1,
  })
  assert.deepEqual(cropPixels(FULL_CROP, 40, 13), { x: 0, y: 0, width: 40, height: 13 })
})

test('invalid, empty and inverted crop rectangles are rejected', () => {
  for (const rect of [
    { ...FULL_CROP, left: -.1 }, { ...FULL_CROP, top: .8, bottom: .2 },
    { ...FULL_CROP, right: 0 }, { ...FULL_CROP, bottom: NaN },
  ]) {
    assert.equal(cropIsValid(rect), false)
    assert.equal(cropIsFull(rect), false)
    assert.throws(() => cropPixels(rect, 100, 100))
  }
  assert.equal(cropIsFull(FULL_CROP), true)
  assert.throws(() => cropPixels(FULL_CROP, 0, 100))
})

test('crop keeps surviving pixels in their original world location even after rotation and scale', () => {
  const crop = { left: .25, top: .5, right: .75, bottom: 1 }
  const result = croppedImage(image, 'cropped', crop)
  assert.deepEqual(result.transform, [0, 2, -3, 0, -100, 80])
  assert.deepEqual(result.props, { width: 100, height: 50, assetId: 'cropped' })
  assert.equal(result.id, image.id)
  assert.equal(result.zIndex, image.zIndex)
  assert.equal(image.props.assetId, 'original')
  assert.throws(() => croppedImage({ ...image, type: 'pdfPage' }, 'other', crop))
  assert.throws(() => croppedImage({ ...image, locked: true }, 'other', crop))
})
