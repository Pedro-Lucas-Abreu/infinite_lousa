import type { PageObject } from '../core/types'
import type { BoardAsset } from '../documents/archive'

export interface CropRect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export const FULL_CROP: CropRect = { left: 0, top: 0, right: 1, bottom: 1 }

export function cropIsValid({ left, top, right, bottom }: CropRect): boolean {
  return left >= 0 && top >= 0 && right <= 1 && bottom <= 1 && left < right && top < bottom
}

export function cropIsFull({ left, top, right, bottom }: CropRect): boolean {
  return left === 0 && top === 0 && right === 1 && bottom === 1
}

export function cropPixels(rect: CropRect, width: number, height: number) {
  if (!cropIsValid(rect) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('Invalid image crop.')
  }
  // A percentage at an integral pixel can differ slightly after multiplication.
  const precisePixel = (value: number) => Math.abs(value - Math.round(value)) < 1e-8 ? Math.round(value) : value
  const x = Math.min(width - 1, Math.floor(precisePixel(rect.left * width)))
  const y = Math.min(height - 1, Math.floor(precisePixel(rect.top * height)))
  return {
    x, y,
    width: Math.max(1, Math.min(width, Math.ceil(precisePixel(rect.right * width))) - x),
    height: Math.max(1, Math.min(height, Math.ceil(precisePixel(rect.bottom * height))) - y),
  }
}

export function croppedImage(object: PageObject, assetId: string, rect: CropRect): PageObject {
  if (object.type !== 'image' || object.locked || !cropIsValid(rect)) throw new Error('Image cannot be cropped.')
  const [a, b, c, d, e, f] = object.transform
  const { width, height } = object.props
  const x = rect.left * width
  const y = rect.top * height
  return {
    ...object,
    transform: [a, b, c, d, e + a * x + c * y, f + b * x + d * y],
    props: { ...object.props, width: (rect.right - rect.left) * width, height: (rect.bottom - rect.top) * height, assetId },
  }
}

export async function cropImageAsset(object: PageObject, asset: BoardAsset, rect: CropRect) {
  if (object.type !== 'image' || object.locked || object.props.assetId !== asset.id) {
    throw new Error('Image cannot be cropped.')
  }
  const bitmap = await createImageBitmap(new Blob([asset.bytes as Uint8Array<ArrayBuffer>], { type: asset.mime }))
  try {
    const pixels = cropPixels(rect, bitmap.width, bitmap.height)
    if (pixels.width === bitmap.width && pixels.height === bitmap.height) return undefined
    const canvas = document.createElement('canvas')
    canvas.width = pixels.width
    canvas.height = pixels.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not crop the image.')
    context.drawImage(bitmap, pixels.x, pixels.y, pixels.width, pixels.height, 0, 0, pixels.width, pixels.height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not encode the image.')), 'image/png')
    })
    if (blob.size > 64 * 1024 * 1024) throw new Error('The cropped image is too large.')

    const id = crypto.randomUUID()
    const exactRect = {
      left: pixels.x / bitmap.width, top: pixels.y / bitmap.height,
      right: (pixels.x + pixels.width) / bitmap.width, bottom: (pixels.y + pixels.height) / bitmap.height,
    }
    return {
      asset: { id, mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) } satisfies BoardAsset,
      image: croppedImage(object, id, exactRect),
    }
  } finally {
    bitmap.close()
  }
}
