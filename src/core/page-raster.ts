import type { PageObject } from './types'

// The object describes the visible local rectangle; all rasters and vector
// forms still cover the complete source asset.
export function pageSourceRect({ width, height, crop }: PageObject['props']) {
  if (!crop) return { x: 0, y: 0, width, height }
  const sourceWidth = width / (crop.right - crop.left)
  const sourceHeight = height / (crop.bottom - crop.top)
  return { x: -crop.left * sourceWidth, y: -crop.top * sourceHeight, width: sourceWidth, height: sourceHeight }
}

export function drawPageRaster(context: CanvasRenderingContext2D, raster: CanvasImageSource, props: PageObject['props']): void {
  if (!props.crop) {
    context.drawImage(raster, 0, 0, props.width, props.height)
    return
  }

  const { x, y, width, height } = pageSourceRect(props)
  const clip = new Path2D()
  clip.rect(0, 0, props.width, props.height)
  context.save()
  try {
    context.clip(clip)
    context.drawImage(raster, x, y, width, height)
  } finally {
    context.restore()
  }
}
