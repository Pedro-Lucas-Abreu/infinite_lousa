import type { CropRect, PageObject, Point } from './types'

export const FULL_PAGE: CropRect = { left: 0, top: 0, right: 1, bottom: 1 }
export const CROP_EDGES = ['left', 'top', 'right', 'bottom'] as const
export type CropEdge = typeof CROP_EDGES[number]

export function validPageCrop({ left, top, right, bottom }: CropRect): boolean {
  return [left, top, right, bottom].every(Number.isFinite) &&
    left >= 0 && top >= 0 && right <= 1 && bottom <= 1 && right - left >= 0.001 && bottom - top >= 0.001
}

export function recropPage(page: PageObject, next: CropRect): PageObject {
  if (!validPageCrop(next)) return page
  const previous = page.props.crop ?? FULL_PAGE
  if (CROP_EDGES.every((edge) => previous[edge] === next[edge])) return page
  const fullWidth = page.props.width / (previous.right - previous.left)
  const fullHeight = page.props.height / (previous.bottom - previous.top)
  const x = (next.left - previous.left) * fullWidth
  const y = (next.top - previous.top) * fullHeight
  const [a, b, c, d, e, f] = page.transform
  const { crop: _, ...props } = page.props
  return {
    ...page, transform: [a, b, c, d, e + a * x + c * y, f + b * x + d * y],
    props: {
      ...props, width: fullWidth * (next.right - next.left), height: fullHeight * (next.bottom - next.top),
      ...(CROP_EDGES.every((edge) => FULL_PAGE[edge] === next[edge]) ? {} : { crop: next }),
    },
  }
}

export function dragPageEdge(page: PageObject, edge: CropEdge, delta: Point, zoom: number): PageObject {
  const [a, b, c, d] = page.transform
  const determinant = a * d - b * c
  if (!determinant) return page
  const crop = page.props.crop ?? FULL_PAGE
  const horizontal = edge === 'left' || edge === 'right'
  const span = horizontal ? crop.right - crop.left : crop.bottom - crop.top
  const full = horizontal ? page.props.width / span : page.props.height / span
  const local = horizontal ? (d * delta.x - c * delta.y) / determinant : (-b * delta.x + a * delta.y) / determinant
  const pixels = full * (horizontal ? Math.hypot(a, b) : Math.hypot(c, d)) * zoom
  const min = Math.min(span, Math.max(0.001001, 20 / pixels))
  const [lo, hi] = edge === 'left' ? [0, crop.right - min] : edge === 'right' ? [crop.left + min, 1] :
    edge === 'top' ? [0, crop.bottom - min] : [crop.top + min, 1]
  const value = Math.min(hi, Math.max(lo, crop[edge] + local / full))
  return recropPage(page, { ...crop, [edge]: value })
}
