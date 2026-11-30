import type { Affine, Bounds, Point, RichTextObject } from '../core/types'
import { runBounds } from './layout'
import { validatedUrl } from './source'

export function linkAtWorldPoint(object: RichTextObject, point: Point): string | undefined {
  const [a, b, c, d, e, f] = object.transform
  const determinant = a * d - b * c
  if (!determinant) return
  const x = (d * (point.x - e) - c * (point.y - f)) / determinant
  const y = (a * (point.y - f) - b * (point.x - e)) / determinant
  for (const run of object.props.runs) {
    if (!run.url || run.width <= 0) continue
    const { minX, minY, maxX, maxY } = runBounds(run)
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return validatedUrl(run.url)
  }
}

export interface PdfLink { rect: number[]; quads: number[] }

function clipPolygon(polygon: readonly Point[], side: (point: Point) => number): Point[] {
  const result: Point[] = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length]
    const first = side(a), last = side(b)
    if (first >= 0) result.push(a)
    if (first < 0 && last > 0 || first > 0 && last < 0) {
      const ratio = first / (first - last)
      result.push({ x: a.x + ratio * (b.x - a.x), y: a.y + ratio * (b.y - a.y) })
    }
  }
  return result
}

export function pdfLinkBounds(bounds: Bounds, transform: Affine, region: Bounds, scale: number): PdfLink | undefined {
  const [a, b, c, d, e, f] = transform
  const { minX, minY, maxX, maxY } = bounds
  if (maxX <= minX || maxY <= minY) return
  const point = (x: number, y: number) => ({ x: a * x + c * y + e, y: b * x + d * y + f })
  const corners = [point(minX, minY), point(maxX, minY), point(maxX, maxY), point(minX, maxY)]
  const clipped = [
    (p: Point) => p.x - region.minX, (p: Point) => region.maxX - p.x,
    (p: Point) => p.y - region.minY, (p: Point) => region.maxY - p.y,
  ].reduce(clipPolygon, corners)
  if (clipped.length < 3) return
  const page = clipped.map(({ x, y }) => ({ x: (x - region.minX) * scale, y: (region.maxY - y) * scale }))
  const xs = page.map(({ x }) => x), ys = page.map(({ y }) => y)
  const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  if (rect[2] <= rect[0] || rect[3] <= rect[1]) return
  const numbers = (points: readonly Point[]) => points.flatMap(({ x, y }) => [x, y])
  const quads: number[] = []
  if (page.length === 4) quads.push(...numbers([page[0], page[1], page[3], page[2]]))
  else {
    // Split the clipped polygon into triangular quads so no link spills outside the frame.
    for (let i = 1; i < page.length - 1; i++) {
      const [p, q, r] = [page[0], page[i], page[i + 1]]
      const midpoint = { x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 }
      quads.push(...numbers([p, q, r, midpoint]))
    }
  }
  return { rect, quads }
}
