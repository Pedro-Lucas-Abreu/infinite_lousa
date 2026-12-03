import { CROP_EDGES, dragPageEdge, type CropEdge } from '../core/page-crop'
import { isPageObject, type PageObject } from '../core/types'
import { panBy, screenToWorld, worldToScreen, zoomAt } from '../core/camera'
import { objectBounds, type Scene } from '../core/scene'
import { shapeArcPoints } from '../core/shapes'
import { StrokeInput, type StrokeRoute } from '../core/stroke'
import type { Affine, BoardChange, BoardObject, Bounds, Camera, EquationObject, FrameObject, InstrumentObject, PlotObject,
  Point, RichTextObject, ShapeKind, ShapeObject, SolidObject, Stroke, StrokePoint, TextObject, Viewport } from '../core/types'
import { compassFeet, instrumentDimensions } from '../instruments/geometry'
import { compassAngle, compassRadius, compassTransform, measureProtractor, sweepCompass, worldProtractorCenter,
  type CompassSweep } from '../instruments/gesture'
import { projectSolidPoint, segmentEntersSolid, solidBoundary, traceAroundSolids, type SolidBoundary } from '../instruments/solids'
import { acceptsPointer, findShortcut, ignoresSolidInstruments, pointerButtons, pointerConstrained, secondaryButtonMask,
  shouldExtendSelection, shouldOpenLink, shouldStartPan, shouldZoomWithWheel } from '../shortcuts'
import { linkAtWorldPoint } from '../richtext/links'
import { cropPdfFrameChanges, deletePdfPageChanges, isImportedPageFrame } from '../pdf/page-deletion'
import { boundsFromPoints, expandBounds, fittingFrame, hitInk, hitObject, multiplyTransforms, rectanglePoints,
  regionIntersects, selectionHandles, transformPoint } from './geometry'
import { CanvasRenderer, type BackgroundFrameMetrics, type BoardBackground, type CanvasOverlay,
  type CanvasPointer, type GetPageRaster, type PointerEffect } from './renderer'

import { appendVertex, dragShapePoints, hitContours, isDrawableShape, snapAngle, type DragShape } from './shapes'
import { recognizeShape, shapeHoldMs, shapeHoldRadius, type RecognizedShape } from './recognition'

export type { BackgroundFrameMetrics } from './renderer'
export type { BoardBackground, GetPageRaster, PointerEffect } from './renderer'

export type BoardTool = 'pen' | 'hand' | 'highlight' | 'erase' | 'select' | 'lasso' | 'frame' | 'text' | 'equation' |
  'compass' | 'compass-arc' | Exclude<ShapeKind, 'arc'>

export interface BrushStyle {
  color: string
  size: number
}

interface EditorPosition {
  point: Point
  screen: Point
  parentId?: string
}

export type EditableText = TextObject | EquationObject | RichTextObject
export interface RichEditRequest extends EditorPosition {
  object?: EditableText
  mode: 'text' | 'equation' | 'link'
}

export interface InkFrameMetrics {
  renderMs: number
  eventToRenderMs: number
  timeStamp: number
  committed: boolean
}

export interface BoardControllerOptions {
  scene: Scene
  confirmedCanvas: HTMLCanvasElement
  liveCanvas: HTMLCanvasElement
  onCameraChange?: (camera: Camera) => void
  onBackgroundFrame?: (metrics: BackgroundFrameMetrics) => void
  onInkFrame?: (metrics: InkFrameMetrics) => void
  onStrokeCommit?: (stroke: Stroke) => void
  onChanges?: (changes: readonly BoardChange[]) => void
  onSelectionChange?: (objects: readonly BoardObject[]) => void
  getPageRaster?: GetPageRaster
  onRichEdit?: (request: RichEditRequest) => void
  onPlotEdit?: (object: PlotObject) => void
  onSolidEdit?: (object: SolidObject) => void
  onCompassStepChange?: (step: 'radius' | 'sweep') => void
}

interface InkSample {
  point: StrokePoint
  timeStamp: number
  camera: Camera
  viewport: Viewport
  route?: StrokeRoute
}

interface InkGesture {
  kind: 'ink'
  pointerId: number
  input: StrokeInput
  samples: InkSample[]
  parentId?: string
  boundaries: readonly SolidBoundary[]
  recognition?: {
    camera: Camera
    viewport: Viewport
    style: BrushStyle
    points: Point[]
    constrained?: true
    anchor?: Point
    end?: Point
    timer?: number
    result?: RecognizedShape
  }
}

interface PanGesture {
  kind: 'pan'
  pointerId: number
  last: Point
  button: number
  link?: { url: string; start: Point }
}

interface EraseGesture {
  kind: 'erase'
  pointerId: number
  last: Point
  affected: Map<string, Stroke>
}

interface RegionGesture {
  kind: 'region'
  pointerId: number
  mode: 'rectangle' | 'lasso' | 'frame'
  start: Point
  last: Point
  points: Point[]
  extend: boolean
}

type TransformMode = { type: 'move' } | { type: 'rotate'; center: Point } |
  { type: 'resize'; corner: Point; origin: Point }

interface TransformGesture {
  kind: 'transform'
  pointerId: number
  start: Point
  mode: TransformMode
  objects: readonly BoardObject[]
  preview?: readonly BoardObject[]
}

interface CropGesture {
  kind: 'crop'
  pointerId: number
  start: Point
  edge: CropEdge
  page: PageObject
  frames: readonly FrameObject[]
  preview: PageObject
  replacements: Map<string, BoardObject>
}

interface ShapeGesture {
  kind: 'shape'
  pointerId: number
  shape: DragShape
  start: Point
  end: Point
  constrained: boolean
  style: BrushStyle
  parentId: string | undefined
}

type ClickGesture = ({ kind: 'textClick' } | { kind: 'equationClick' } | { kind: 'polygonClick' }) & {
  pointerId: number
  start: Point
}

interface PolygonDraft {
  points: readonly Point[]
  hover: Point | undefined
  style: BrushStyle
  parentId: string | undefined
}

interface CompassOrigin {
  center: Point
  style: BrushStyle
  parentId?: string
  guide?: InstrumentObject
}

interface CompassDraft extends CompassOrigin {
  radius: number
  startAngle: number
}

interface CompassRadiusGesture extends CompassOrigin {
  kind: 'compass-radius'
  pointerId: number
  arc: boolean
  end: Point
  rememberedRadius?: number
}

interface CompassSweepGesture {
  kind: 'compass-sweep'
  pointerId: number
  draft: CompassDraft
  progress: CompassSweep
}

type Gesture = InkGesture | PanGesture | EraseGesture | RegionGesture | TransformGesture | CropGesture | ShapeGesture | ClickGesture |
  CompassRadiusGesture | CompassSweepGesture | ProtractorGesture | LinkGesture

interface LinkGesture {
  kind: 'link'
  pointerId: number
  start: Point
  url: string
  event: PointerEvent
  tool: BoardTool
}

interface ProtractorGesture {
  kind: 'protractor'
  pointerId: number
  instrument: InstrumentObject
  style: BrushStyle
  target: Point
  snap: boolean
  parentId?: string
}

const eraserPixels = 9
const protractorCenterPixels = 12
const compassMinRadiusPixels = 4
const measurementFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, useGrouping: false })
const translation = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]

function getParent(object: BoardObject): string | undefined {
  return 'parentId' in object ? object.parentId : undefined
}

function withoutParent(object: BoardObject): BoardObject {
  if (!('parentId' in object)) return object
  const { parentId: _, ...detached } = object
  return detached
}

function combinedBounds(objects: readonly BoardObject[]): Bounds | undefined {
  if (!objects.length) return undefined
  return boundsFromPoints(objects.flatMap((object) => {
    const bounds = objectBounds(object)
    return [{ x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.maxY }]
  }))
}

function eventPoint(event: MouseEvent, rect: DOMRect): Point {
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function midpoint(first: Point, second: Point): Point {
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }
}

function distance(first: Point, second: Point): number {
  return Math.hypot(second.x - first.x, second.y - first.y)
}

export class BoardController {
  private readonly renderer: CanvasRenderer
  private readonly listeners = new AbortController()
  private readonly resizeObserver: ResizeObserver
  private readonly touches = new Map<number, Point>()
  private readonly completedGestures: InkGesture[] = []
  private camera: Camera = { x: 0, y: 0, zoom: 1 }
  private style: BrushStyle = { color: '#1a2433', size: 4 }
  private tool: BoardTool = 'pen'
  private stabilizer = 35
  private zoomRequiresCtrl = false
  private spaceHeld = false
  private eraserHeld = false
  private gesture: Gesture | undefined
  private polygon: PolygonDraft | undefined
  private compassDraft: CompassDraft | undefined
  private eraserPoint: Point | undefined
  private lastPointer: Point | undefined
  private background: BoardBackground = 'white'
  private lockedCropId: string | undefined
  private presentation = false
  private pointerEffect: PointerEffect | null = null
  private selection = new Set<string>()
  private clipboard: readonly BoardObject[] = []
  private documentChangePending = false
  private shapeRecognition = true
  private solidInstruments = true
  private lockCompassRadius = false
  private lastCompassRadius?: number
  private preview: Stroke | undefined
  private backgroundDirty = true
  private liveDirty = true
  private cameraChanged = false
  private frameRequest: number | undefined

  constructor(private readonly options: BoardControllerOptions) {
    const { confirmedCanvas, liveCanvas } = options
    const { signal } = this.listeners
    this.renderer = new CanvasRenderer(confirmedCanvas, liveCanvas, options.getPageRaster)
    this.resizeObserver = new ResizeObserver(this.resize)
    this.resizeObserver.observe(liveCanvas)

    liveCanvas.addEventListener('pointerdown', this.pointerDown, { signal })
    liveCanvas.addEventListener('pointermove', this.pointerMove, { signal })
    liveCanvas.addEventListener('pointerup', this.pointerUp, { signal })
    liveCanvas.addEventListener('pointercancel', this.pointerCancel, { signal })
    liveCanvas.addEventListener('lostpointercapture', this.pointerCancel, { signal })
    liveCanvas.addEventListener('pointerenter', this.pointerMove, { signal })
    liveCanvas.addEventListener('pointerleave', this.pointerLeave, { signal })
    liveCanvas.addEventListener('dblclick', this.doubleClick, { signal })
    liveCanvas.addEventListener('mousedown', this.preventMiddleClick, { signal })
    liveCanvas.addEventListener('auxclick', this.preventMiddleClick, { signal })
    liveCanvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal })
    liveCanvas.addEventListener('wheel', this.wheel, { passive: false, signal })
    window.addEventListener('keydown', this.keyDown, { signal })
    window.addEventListener('keyup', this.keyUp, { signal })
    window.addEventListener('blur', this.blur, { signal })
    window.addEventListener('mouseup', this.endRightPan, { signal })
    window.addEventListener('resize', this.resize, { signal })

    this.resize()
    this.updateCursor()
    this.requestFrame()
  }

  setTool(tool: BoardTool): void {
    if (this.tool === tool) return
    this.discardRecognition()
    this.tool = tool
    this.polygon = undefined
    this.setCompassDraft(undefined)
    if (this.gesture?.kind === 'compass-radius' || this.gesture?.kind === 'compass-sweep' || this.gesture?.kind === 'protractor') {
      this.releasePointers()
      this.cancelGesture()
    }
    if (tool !== 'select') this.clearLockedCrop()
    if (this.gesture?.kind === 'crop') this.cancelGesture()
    if (tool !== 'select' && tool !== 'lasso') this.clearSelection()
    this.refreshLive()
    this.updateCursor()
  }

  setBackground(background: BoardBackground): void {
    if (this.background === background) return
    this.background = background
    this.invalidateScene()
  }

  setPresentation(enabled: boolean): void {
    if (this.presentation === enabled) return
    this.presentation = enabled
    if (enabled && this.gesture?.kind === 'crop') this.cancelGesture()
    this.updateCursor()
    this.refreshLive()
  }

  setPointerEffect(effect: PointerEffect | null): void {
    if (this.pointerEffect === effect) return
    this.pointerEffect = effect
    if (effect) this.setCompassDraft(undefined)
    if (effect && this.gesture && this.gesture.kind !== 'pan') {
      this.releasePointers()
      this.cancelGesture()
    }
    this.updateCursor()
    this.refreshLive()
  }

  setStyle(style: BrushStyle): void {
    this.style = { ...style }
    if (this.presentation) this.refreshLive()
  }

  setShapeRecognition(enabled: boolean): void {
    this.shapeRecognition = enabled
    if (!enabled) this.discardRecognition()
  }

  setInstrumentOptions(solid: boolean, lockRadius: boolean): void {
    this.solidInstruments = solid
    this.lockCompassRadius = lockRadius
  }

  private discardRecognition(): void {
    if (this.gesture?.kind !== 'ink' || !this.gesture.recognition) return
    window.clearTimeout(this.gesture.recognition.timer)
    this.gesture.recognition = undefined
    this.refreshLive()
  }

  getStyle(): BrushStyle {
    return { ...this.style }
  }

  setStabilizer(value: number): void {
    this.stabilizer = Math.max(0, Math.min(100, value))
  }

  setZoomRequiresCtrl(value: boolean): void {
    this.zoomRequiresCtrl = value
  }

  zoomBy(factor: number): void {
    const { width, height } = this.renderer.viewport
    this.setCamera(zoomAt(this.camera, { x: width / 2, y: height / 2 }, this.renderer.viewport, factor))
  }

  getCamera(): Camera {
    return { ...this.camera }
  }

  getViewport(): Viewport {
    return this.renderer.viewport
  }

  startRichEditor(mode: RichEditRequest['mode']): void {
    const selected = this.getSelection()
    const object = selected.length === 1 ? selected[0] : undefined
    if (mode === 'link' && object && (object.type === 'text' || object.type === 'equation' || object.type === 'richText')) {
      this.editExisting(object, mode)
      return
    }
    const position = this.contentPlacement()
    this.options.onRichEdit?.({ ...position, mode })
  }

  contentPlacement(): EditorPosition {
    const screen = this.placementScreenPoint()
    const point = screenToWorld(screen, this.camera, this.renderer.viewport)
    return { point, screen, parentId: this.pdfAt(point) }
  }

  getSelection(): readonly BoardObject[] {
    const selected: BoardObject[] = []
    for (const id of this.selection) {
      const object = this.options.scene.get(id)
      if (object && !object.locked) selected.push(object)
    }
    return selected
  }

  clearSelection(): void {
    this.clearLockedCrop()
    if (this.selection.size) this.selectObjects([])
  }

  finishDocumentInput(): void {
    this.blur()
    if (!this.completedGestures.length) return
    if (this.frameRequest !== undefined) cancelAnimationFrame(this.frameRequest)
    this.drawFrame()
  }

  setDocumentChangePending(pending: boolean): void {
    this.documentChangePending = pending
    if (pending) this.finishDocumentInput()
  }

  clearDocumentInput(): void {
    this.clipboard = []
    this.polygon = undefined
    this.clearSelection()
    this.refreshLive()
  }

  selectAll(): void {
    this.selectObjects(this.options.scene.all().filter(({ locked }) => !locked))
  }

  deleteSelection(): void {
    const selected = this.getSelection()
    if (!selected.length) return
    if (selected.length === 1 && selected[0].type === 'pdfPage') {
      this.applyChanges(deletePdfPageChanges(this.options.scene.all(), selected[0].id))
      this.clearSelection()
      return
    }
    const ids = new Set(selected.map((object) => object.id))
    const detached = this.options.scene.all().filter((object) => {
      const parent = getParent(object)
      return parent !== undefined && ids.has(parent) && !ids.has(object.id)
    })
    this.applyChanges([
      ...selected.map((before) => ({ before })),
      ...detached.map((before) => ({ before, after: withoutParent(before) })),
    ])
    this.clearSelection()
  }

  duplicateSelection(): void {
    this.insertCopies(this.selectedWithChildren())
  }

  copySelection(): boolean {
    const objects = this.selectedWithChildren()
    if (!objects.length) return false
    this.clipboard = objects
    return true
  }

  pasteSelection(): boolean {
    if (!this.clipboard.length) return false
    this.insertCopies(this.clipboard, screenToWorld(this.placementScreenPoint(), this.camera, this.renderer.viewport))
    return true
  }

  private placementScreenPoint(): Point {
    const pointer = this.pointerScreenPoint()
    const { width, height } = this.renderer.viewport
    return pointer ?? { x: width / 2, y: height / 2 }
  }

  private pointerScreenPoint(): Point | undefined {
    if (!this.lastPointer) return undefined
    const { width, height } = this.renderer.viewport
    const bounds = this.options.liveCanvas.getBoundingClientRect()
    const pointer = { x: this.lastPointer.x - bounds.left, y: this.lastPointer.y - bounds.top }
    return pointer.x >= 0 && pointer.x <= width && pointer.y >= 0 && pointer.y <= height ? pointer : undefined
  }

  setSelectionLocked(locked: boolean): void {
    this.applyChanges(this.getSelection().map((before) => ({ before, after: { ...before, locked } })))
    if (locked) this.clearSelection()
  }

  transformSelection(transform: Affine): void {
    this.applyChanges(this.selectedWithChildren().map((before) => ({ before,
      after: { ...before, transform: multiplyTransforms(transform, before.transform) } })))
    this.options.onSelectionChange?.(this.getSelection())
  }

  moveSelection(dxCss: number, dyCss: number): void {
    this.transformSelection(translation(dxCss / this.camera.zoom, dyCss / this.camera.zoom))
  }

  rotateSelection(degrees: number): void {
    const selected = this.getSelection()
    const bounds = combinedBounds(selected)
    if (!bounds || selected.some((object) => object.type === 'frame')) return

    const center = midpoint({ x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.maxY })
    const angle = degrees * Math.PI / 180
    const cosine = Math.cos(angle), sine = Math.sin(angle)
    this.transformSelection(this.around(center, [cosine, sine, -sine, cosine, 0, 0]))
  }

  setCamera(camera: Camera): void {
    if (!Number.isFinite(camera.x) || !Number.isFinite(camera.y) ||
      !Number.isFinite(camera.zoom) || camera.zoom <= 0) return
    if (camera.x === this.camera.x && camera.y === this.camera.y && camera.zoom === this.camera.zoom) return

    this.camera = { ...camera }
    this.cameraChanged = true
    this.liveDirty = true
    this.invalidateScene()
  }

  invalidateScene(): void {
    if (this.lockedCropId) {
      const page = this.options.scene.get(this.lockedCropId)
      if (page?.type !== 'pdfPage' || !page.locked) this.lockedCropId = undefined
      this.liveDirty = true
    }
    if (this.selection.size) {
      const remaining = this.getSelection()
      if (remaining.length !== this.selection.size) this.selectObjects(remaining)
      this.liveDirty = true
    }
    this.backgroundDirty = true
    this.requestFrame()
  }

  destroy(): void {
    if (this.gesture?.kind === 'ink') window.clearTimeout(this.gesture.recognition?.timer)
    this.listeners.abort()
    this.resizeObserver.disconnect()
    if (this.frameRequest !== undefined) cancelAnimationFrame(this.frameRequest)
    this.releasePointers()
  }

  private requestFrame(): void {
    this.frameRequest ??= requestAnimationFrame(this.drawFrame)
  }

  private refreshLive(): void {
    this.liveDirty = true
    this.requestFrame()
  }

  private selectObjects(objects: readonly BoardObject[]): void {
    this.clearLockedCrop()
    this.selection = new Set(objects.map((object) => object.id))
    this.options.onSelectionChange?.(objects)
    this.refreshLive()
  }

  private selectedWithChildren(): readonly BoardObject[] {
    if (!this.selection.size) return []
    return this.options.scene.all().filter((object) => {
      const parent = getParent(object)
      return this.selection.has(object.id) && !object.locked || parent !== undefined && this.selection.has(parent)
    })
  }

  private insertCopies(objects: readonly BoardObject[], target?: Point): void {
    if (!objects.length) return
    const ids = new Map(objects.map((object) => [object.id, crypto.randomUUID()]))
    const zIndex = this.options.scene.nextZIndex()
    let frameOrder = this.nextFrameOrder()
    const bounds = target && combinedBounds(objects)
    const offset = target && bounds
      ? translation(target.x - (bounds.minX + (bounds.maxX - bounds.minX) / 2),
        target.y - (bounds.minY + (bounds.maxY - bounds.minY) / 2))
      : translation(24 / this.camera.zoom, 24 / this.camera.zoom)
    const copies = objects.map((object, i): BoardObject => {
      const base = { id: ids.get(object.id)!, zIndex: zIndex + i,
        transform: multiplyTransforms(offset, object.transform) }
      const originalParent = getParent(object)
      const parentId = originalParent && (ids.get(originalParent) ??
        (this.options.scene.get(originalParent)?.type === 'pdfPage' ? originalParent : undefined))
      const parent = parentId ? { parentId } : {}

      if (object.type === 'frame') return { ...withoutParent(object) as FrameObject, ...base, ...parent,
        props: { ...object.props, order: frameOrder++ } }
      return { ...withoutParent(object), ...base, ...parent }
    })
    this.applyChanges(copies.map((after) => ({ after })))
    const copiedIds = new Set(copies.map((object) => object.id))
    this.selectObjects(copies.filter((object) => {
      const parent = getParent(object)
      return parent === undefined || !copiedIds.has(parent)
    }))
  }

  private nextFrameOrder(): number {
    let order = 0
    for (const object of this.options.scene.all()) {
      if (object.type === 'frame') order = Math.max(order, object.props.order + 1)
    }
    return order
  }

  private applyChanges(changes: readonly BoardChange[]): void {
    if (!changes.length) return
    if (this.options.onChanges) this.options.onChanges(changes)
    else this.options.scene.applyChanges(changes)
    this.invalidateScene()
  }

  private drawFrame = (): void => {
    this.frameRequest = undefined
    const start = performance.now()
    const committed: Stroke[] = []
    let earliestSample = Infinity

    for (const gesture of this.completedGestures.splice(0)) {
      earliestSample = Math.min(earliestSample, this.consumeSamples(gesture))
      const drawn = gesture.input.finish(crypto.randomUUID(), this.options.scene.nextZIndex())
      if (drawn) {
        const parentId = this.availablePdf(gesture.parentId)
        const stroke = parentId ? { ...drawn, parentId } : drawn
        if (this.options.onStrokeCommit || !this.options.onChanges) {
          this.options.scene.add(stroke)
          this.options.onStrokeCommit?.(stroke)
        } else this.options.onChanges([{ after: stroke }])
        const recognized = this.recognizedObject(gesture, crypto.randomUUID())
        if (recognized) {
          this.applyChanges([{ before: stroke }, { after: { ...recognized, zIndex: stroke.zIndex } }])
        } else committed.push(stroke)
      }
    }

    if (this.gesture?.kind === 'ink' && this.gesture.samples.length > 0) {
      earliestSample = Math.min(earliestSample, this.consumeSamples(this.gesture))
      const drawn = this.gesture.input.preview()
      this.preview = drawn && this.gesture.parentId ? { ...drawn, parentId: this.gesture.parentId } : drawn
      this.liveDirty = true
    }

    let backgroundMetrics: BackgroundFrameMetrics | undefined
    if (this.backgroundDirty) {
      this.backgroundDirty = false
      const edited = this.gesture?.kind === 'erase' ? this.gesture.affected :
        this.gesture?.kind === 'transform' && this.gesture.preview ? new Set(this.gesture.objects.map((object) => object.id)) : undefined
      const guideId = this.compassGuideSource()?.id
      const hidden = guideId ? { has: (id: string) => id === guideId || Boolean(edited?.has(id)) } : edited
      backgroundMetrics = this.renderer.drawBackground(this.options.scene, this.camera, this.background, hidden,
        this.gesture?.kind === 'crop' ? this.gesture.replacements : undefined)
    } else {
      for (const stroke of committed) this.renderer.drawConfirmedStroke(stroke, this.camera)
    }

    if (this.liveDirty || backgroundMetrics?.instrumentsChanged) {
      this.liveDirty = false
      const hasRecognizedShape = this.gesture?.kind === 'ink' && this.gesture.recognition?.result
      this.renderer.drawLive(hasRecognizedShape ? undefined : this.preview, this.camera, this.overlay())
    }
    const timeStamp = performance.now()

    if (earliestSample !== Infinity) {
      this.options.onInkFrame?.({
        renderMs: timeStamp - start,
        eventToRenderMs: Math.max(0, timeStamp - earliestSample),
        timeStamp,
        committed: committed.length > 0,
      })
    }
    if (backgroundMetrics) this.options.onBackgroundFrame?.(backgroundMetrics)
    if (this.cameraChanged) {
      this.cameraChanged = false
      this.options.onCameraChange?.(this.getCamera())
    }
  }

  private overlay(): CanvasOverlay | undefined {
    const gesture = this.gesture
    const activePreview = gesture?.kind === 'transform' ? gesture.preview : undefined
    const selected = gesture?.kind === 'crop' && !gesture.page.locked ? [gesture.preview] : activePreview ? activePreview.filter((object) => this.selection.has(object.id)) : this.getSelection()
    const bounds = combinedBounds(selected)
    const overlay: CanvasOverlay = {}
    if (activePreview) overlay.previewObjects = activePreview
    if (gesture?.kind === 'shape') {
      const preview = this.dragShape(gesture, 'shape-preview')
      if (preview) overlay.previewObjects = [preview]
    }
    if (gesture?.kind === 'ink') {
      const recognized = this.recognizedObject(gesture, 'recognition-preview')
      if (recognized) overlay.previewObjects = [recognized]
    }
    const compass = this.compassPreview(gesture)
    if (compass) overlay.previewObjects = compass
    const measuredRadius = gesture?.kind === 'compass-radius' ? this.measureCompass(gesture)?.radius
      : gesture?.kind === 'compass-sweep' ? gesture.draft.radius : this.compassDraft?.radius
    const screen = this.pointerScreenPoint()
    if (screen && measuredRadius !== undefined) {
      overlay.measurement = { point: screen, text: `Raio ${measurementFormat.format(measuredRadius)} u` }
    }
    if (gesture?.kind === 'protractor') {
      const { center, end, degrees } = measureProtractor(gesture.instrument, gesture.target, gesture.snap)
      if (distance(center, end) > 0) {
        overlay.previewObjects = [this.createShape('protractor-preview', 'line', [center, end], gesture.style, gesture.parentId)]
      }
      if (screen) overlay.measurement = { point: screen, text: `${measurementFormat.format(degrees)}°` }
    }
    if (this.polygon && this.activeTool() === 'polygon' && !this.pointerEffect) {
      const { points, hover, style, parentId } = this.polygon
      overlay.polygon = { points, ...style, ...(hover ? { hover } : {}), ...(parentId ? { parentId } : {}) }
    }
    const cropPage = gesture?.kind === 'crop' ? gesture.preview : this.cropPage()
    if (cropPage) {
      const { corners, handles } = this.pageCropGeometry(cropPage)
      overlay.cropOutline = corners
      overlay.cropHandles = handles
    }
    if (bounds) overlay.selection = { bounds, canRotate: !selected.some((object) => object.type === 'frame') }
    if (gesture?.kind === 'region') overlay.region = this.regionFor(gesture)
    if (!this.presentation && !this.pointerEffect && (gesture?.kind === 'erase' || this.activeTool() === 'erase') && this.eraserPoint) {
      overlay.eraser = { point: this.eraserPoint, radius: eraserPixels / this.camera.zoom }
    }
    const pointer = this.canvasPointer()
    if (pointer) overlay.pointer = pointer
    return Object.keys(overlay).length ? overlay : undefined
  }

  private canvasPointer(): CanvasPointer | undefined {
    if (!this.presentation && !this.pointerEffect) return undefined
    const point = this.pointerScreenPoint()
    if (!point) return undefined

    if (this.pointerEffect && this.gesture?.kind !== 'pan') return { point, kind: this.pointerEffect, ...this.style }
    const tool = this.activeTool()
    const panning = this.gesture?.kind === 'pan' || this.spaceHeld || tool === 'hand'
    const kind = panning ? 'hand' : tool === 'erase' ? 'eraser' : tool === 'pen' || tool === 'highlight' ? 'pen' :
      tool === 'text' || tool === 'equation' ? 'text' : 'crosshair'
    const highlight = kind === 'pen' && tool === 'highlight'
    const color = highlight ? '#ffcf35' : this.style.color
    const size = kind === 'eraser' ? eraserPixels : highlight ? Math.max(14, this.style.size * 3) : this.style.size
    const parentId = this.background === 'dark' ? this.pdfAt(screenToWorld(point, this.camera, this.renderer.viewport)) : undefined
    return { point, kind, color, size, ...(parentId ? { parentId } : {}) }
  }

  private consumeSamples(gesture: InkGesture): number {
    const earliestSample = gesture.samples[0]?.timeStamp ?? Infinity
    for (const sample of gesture.samples) {
      gesture.input.add(sample.point, sample.timeStamp, sample.camera, sample.viewport, sample.route)
    }
    gesture.samples.length = 0
    return earliestSample
  }

  private resize = (): void => {
    const rect = this.options.liveCanvas.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return
    if (this.renderer.resize(rect.width, rect.height, window.devicePixelRatio)) {
      this.liveDirty = true
      this.invalidateScene()
    }
  }

  private pointerDown = (event: PointerEvent): void => {
    if (this.documentChangePending) return
    window.getSelection()?.removeAllRanges()
    if (event.button === pointerButtons.middle) {
      event.preventDefault()
      return
    }
    if (event.button !== pointerButtons.primary && event.button !== pointerButtons.secondary) return
    const isTouch = event.pointerType === 'touch'
    if (this.gesture && (!isTouch || !this.touches.has(this.gesture.pointerId))) return

    const canvas = this.options.liveCanvas
    this.lastPointer = { x: event.clientX, y: event.clientY }
    const rect = canvas.getBoundingClientRect()
    const point = eventPoint(event, rect)
    event.preventDefault()
    if (!isTouch && document.activeElement !== canvas) canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(event.pointerId)

    if (isTouch) {
      this.touches.set(event.pointerId, point)
      if (this.touches.size > 1) {
        this.cancelGesture()
        return
      }
    }

    const tool = this.activeTool()
    const world = screenToWorld(point, this.camera, this.renderer.viewport)
    const url = !this.pointerEffect && !this.spaceHeld && shouldOpenLink(event.button, event.ctrlKey, this.presentation)
      ? this.urlAt(world) : undefined
    if (shouldStartPan(event.button, event.ctrlKey, this.spaceHeld, tool === 'hand')) {
      this.gesture = { kind: 'pan', pointerId: event.pointerId, last: point, button: event.button,
        ...(url ? { link: { url, start: point } } : {}) }
    } else if (url) {
      this.gesture = { kind: 'link', pointerId: event.pointerId, url, start: point, event, tool }
    } else {
      this.beginToolGesture(tool, event, rect, world)
    }
    if (this.presentation || this.pointerEffect) this.refreshLive()
    this.updateCursor()
  }

  private beginToolGesture(tool: BoardTool, event: PointerEvent, rect: DOMRect, world: Point): void {
    const protractor = tool === 'pen' && !ignoresSolidInstruments(event) ? this.protractorAt(world) : undefined
    if (this.pointerEffect) {
      this.refreshLive()
      return
    } else if (tool === 'erase') {
      const gesture: EraseGesture = { kind: 'erase', pointerId: event.pointerId, last: world, affected: new Map() }
      this.gesture = gesture
      this.eraseAlong(gesture, world)
    } else if (tool === 'select' || tool === 'lasso' || tool === 'frame') {
      this.beginSelection(tool, event.pointerId, world, shouldExtendSelection(event), event.pointerType !== 'touch')
    } else if (tool === 'compass' || tool === 'compass-arc') {
      this.beginCompass(tool, event.pointerId, world)
    } else if (protractor) {
      const center = worldProtractorCenter(protractor)
      this.gesture = { kind: 'protractor', pointerId: event.pointerId, instrument: protractor, target: center,
        snap: !pointerConstrained(event), style: { color: this.style.color, size: this.style.size / this.camera.zoom },
        parentId: this.pdfAt(center) }
      this.refreshLive()
    } else if (tool === 'text' || tool === 'equation' || tool === 'polygon') {
      const kind = tool === 'text' ? 'textClick' : tool === 'equation' ? 'equationClick' : 'polygonClick'
      this.gesture = { kind, pointerId: event.pointerId, start: world }
    } else if (tool === 'line' || tool === 'arrow' || tool === 'rectangle' || tool === 'ellipse') {
      this.gesture = { kind: 'shape', shape: tool, pointerId: event.pointerId, start: world, end: world,
        constrained: pointerConstrained(event), style: { color: this.style.color, size: this.style.size / this.camera.zoom },
        parentId: this.pdfAt(world) }
      this.refreshLive()
    } else {
      const highlighting = tool === 'highlight'
      const boundaries = this.options.scene.all().filter((object): object is InstrumentObject =>
        object.type === 'instrument' && object.props.kind !== 'compass').map(solidBoundary)
      const input = new StrokeInput({
        color: highlighting ? '#ffcf35' : this.style.color,
        size: (highlighting ? Math.max(14, this.style.size * 3) : this.style.size) / this.camera.zoom,
        stabilizer: this.stabilizer,
        simulatePressure: event.pointerType === 'mouse',
        ...(highlighting ? { opacity: 0.35 } : {}),
      }, boundaries)
      const parentId = this.pdfAt(projectSolidPoint(world, boundaries, !this.solidInstruments || ignoresSolidInstruments(event)))
      const gesture: InkGesture = { kind: 'ink', pointerId: event.pointerId, input, samples: [], boundaries,
        ...(parentId ? { parentId } : {}),
        ...(tool === 'pen' && this.shapeRecognition && event.pointerType === 'mouse' ? {
          recognition: { camera: this.camera, viewport: this.renderer.viewport,
            style: { color: this.style.color, size: this.style.size / this.camera.zoom }, points: [] },
        } : {}) }
      this.enqueueSample(gesture, event, rect)
      this.gesture = gesture
    }
  }

  private pointerMove = (event: PointerEvent): void => {
    this.lastPointer = { x: event.clientX, y: event.clientY }
    if (this.presentation || this.pointerEffect || this.compassDraft) this.refreshLive()
    const hoverEraser = !this.gesture && !this.pointerEffect && this.activeTool() === 'erase' && event.pointerType !== 'touch'
    const hoverPolygon = !this.gesture && !this.pointerEffect && this.activeTool() === 'polygon' ? this.polygon : undefined
    const hoverLink = !this.gesture && !this.pointerEffect && (this.activeTool() === 'select' || this.activeTool() === 'lasso')
    if (!hoverLink) this.options.liveCanvas.removeAttribute('title')
    if (this.gesture?.pointerId !== event.pointerId && !this.touches.has(event.pointerId) && !hoverEraser && !hoverPolygon && !hoverLink) return
    const rect = this.options.liveCanvas.getBoundingClientRect()
    const point = eventPoint(event, rect)
    const world = screenToWorld(point, this.camera, this.renderer.viewport)
    if (hoverLink) {
      this.updateCursor()
      const page = this.cropPage()
      const edge = this.cropEdgeAt(world)
      if (page && edge && event.pointerType !== 'touch') {
        this.options.liveCanvas.style.cursor = this.cropCursor(page, edge)
        this.options.liveCanvas.title = 'Arraste a borda para recortar'
      } else {
        const address = this.urlAt(world)
        if (address) this.options.liveCanvas.title = address
        else this.options.liveCanvas.removeAttribute('title')
      }
    }
    if (hoverEraser) {
      this.eraserPoint = world
      this.refreshLive()
    }
    if (hoverPolygon) {
      const last = hoverPolygon.points.at(-1)!
      hoverPolygon.hover = pointerConstrained(event) ? snapAngle(last, world) : world
      this.refreshLive()
    }

    if (this.touches.has(event.pointerId)) {
      if (this.touches.size > 1) {
        this.pinch(event.pointerId, point)
        return
      }
      this.touches.set(event.pointerId, point)
    }

    if (this.gesture?.pointerId !== event.pointerId) return
    if (this.gesture.kind === 'link') {
      const pending = this.gesture
      if (distance(point, pending.start) >= 5) {
        this.gesture = undefined
        this.beginToolGesture(pending.tool, pending.event, rect, screenToWorld(pending.start, this.camera, this.renderer.viewport))
        this.pointerMove(event)
      }
      return
    }
    if (this.gesture.kind === 'pan') {
      if (this.gesture.button === pointerButtons.secondary && (event.buttons & secondaryButtonMask) === 0) {
        this.endRightPan()
        return
      }
      if (this.gesture.link) {
        if (distance(point, this.gesture.link.start) < 5) return
        this.gesture.link = undefined
      }
      const previous = this.gesture.last
      this.gesture.last = point
      this.setCamera(panBy(this.camera, point.x - previous.x, point.y - previous.y))
    } else if (this.gesture.kind === 'crop') {
      this.updateCrop(this.gesture, world)
    } else if (this.gesture.kind === 'ink') {
      const coalesced = event.getCoalescedEvents?.()
      for (const sample of coalesced?.length ? coalesced : [event]) {
        this.enqueueSample(this.gesture, sample, rect)
      }
    } else if (this.gesture.kind === 'shape') {
      this.gesture.end = world
      this.gesture.constrained = pointerConstrained(event)
      this.refreshLive()
    } else if (this.gesture.kind === 'compass-radius' || this.gesture.kind === 'compass-sweep') {
      this.updateCompass(this.gesture, world)
    } else if (this.gesture.kind === 'protractor') {
      this.gesture.target = world
      this.gesture.snap = !pointerConstrained(event)
      this.refreshLive()
    } else if (this.gesture.kind !== 'textClick' && this.gesture.kind !== 'equationClick' && this.gesture.kind !== 'polygonClick') {
      this.updateEdit(this.gesture, world, pointerConstrained(event))
    }
  }

  private enqueueSample(gesture: InkGesture, event: PointerEvent, rect: DOMRect): void {
    const screen = eventPoint(event, rect)
    const viewport = this.renderer.viewport
    const hysteresis = 4 / this.camera.zoom
    const route: StrokeRoute | undefined = this.solidInstruments && gesture.boundaries.length && !ignoresSolidInstruments(event)
      ? (point, previous) => traceAroundSolids(point, gesture.boundaries, previous, false, hysteresis) : undefined
    const recognition = gesture.recognition
    if (recognition) {
      if (recognition.camera !== this.camera || recognition.viewport !== viewport) this.discardRecognition()
      else {
        const world = screenToWorld(screen, this.camera, viewport)
        const positions = route?.(world, recognition.end) ?? [world]
        if (route) recognition.constrained = true
        recognition.end = positions.at(-1)
        for (const point of positions) recognition.points.push(worldToScreen(point, this.camera, viewport))
        if (!recognition.anchor || distance(recognition.anchor, screen) > shapeHoldRadius) {
          recognition.anchor = screen
          window.clearTimeout(recognition.timer)
          if (recognition.result) {
            recognition.result = undefined
            this.refreshLive()
          }
          recognition.timer = window.setTimeout(() => {
            if (this.gesture !== gesture || gesture.recognition !== recognition) return
            recognition.result = recognizeShape(recognition.points)
            if (recognition.constrained && !this.recognizedObject(gesture, 'recognition-preview')) recognition.result = undefined
            this.refreshLive()
          }, shapeHoldMs)
        }
      }
    }
    const pressure = event.pressure > 0 && event.pointerType !== 'mouse' ? event.pressure : undefined
    gesture.samples.push({
      point: pressure === undefined ? screen : { ...screen, pressure },
      timeStamp: event.timeStamp,
      camera: this.camera,
      viewport,
      route,
    })
    this.requestFrame()
  }

  private pinch(pointerId: number, point: Point): void {
    const [first, second] = this.touches.values()
    this.touches.set(pointerId, point)
    const [nextFirst, nextSecond] = this.touches.values()
    if (!first || !second || !nextFirst || !nextSecond) return

    const before = midpoint(first, second)
    const after = midpoint(nextFirst, nextSecond)
    const oldDistance = distance(first, second)
    const zoom = oldDistance > 0 ? distance(nextFirst, nextSecond) / oldDistance : 1
    const zoomed = zoomAt(this.camera, before, this.renderer.viewport, zoom)
    this.setCamera(panBy(zoomed, after.x - before.x, after.y - before.y))
  }

  private pointerUp = (event: PointerEvent): void => {
    this.touches.delete(event.pointerId)
    if (this.gesture?.pointerId !== event.pointerId) return

    const gesture = this.gesture
    const rect = this.options.liveCanvas.getBoundingClientRect()
    const screen = eventPoint(event, rect)
    const world = screenToWorld(screen, this.camera, this.renderer.viewport)
    if (gesture.kind === 'ink') {
      this.enqueueSample(gesture, event, rect)
      this.completedGestures.push(gesture)
    } else if (gesture.kind === 'shape') {
      gesture.end = world
      gesture.constrained = pointerConstrained(event)
      const shape = this.dragShape(gesture, crypto.randomUUID())
      if (shape) this.applyChanges([{ after: shape }])
    } else if (gesture.kind === 'compass-radius' || gesture.kind === 'compass-sweep') {
      this.updateCompass(gesture, world)
      this.finishCompass(gesture)
    } else if (gesture.kind === 'protractor') {
      const { center, end } = measureProtractor(gesture.instrument, world, !pointerConstrained(event))
      if (distance(center, end) * this.camera.zoom >= 3) {
        this.applyChanges([{ after: this.createShape(crypto.randomUUID(), 'line', [center, end], gesture.style, gesture.parentId) }])
      }
    } else if (gesture.kind === 'polygonClick' || gesture.kind === 'textClick' || gesture.kind === 'equationClick') {
      if (distance(world, gesture.start) <= 6 / this.camera.zoom) {
        if (gesture.kind === 'polygonClick') this.addPolygonPoint(world, pointerConstrained(event))
        else {
          const requested = gesture.kind === 'equationClick' ? 'equation' : 'text'
          const object = this.editableAt(world)
          if (object && (object.type === 'text' || object.type === 'equation' || object.type === 'richText')) this.editExisting(object)
          else this.openNewEditor(requested, world, screen)
        }
      }
    } else if (gesture.kind === 'pan' || gesture.kind === 'link') {
      const link = gesture.kind === 'pan' ? gesture.link : gesture
      if (link && distance(screen, link.start) < 5 && this.urlAt(world) === link.url) {
        window.open(link.url, '_blank', 'noopener,noreferrer')
      } else if (gesture.kind === 'pan' && link && distance(screen, link.start) >= 5) {
        this.setCamera(panBy(this.camera, screen.x - gesture.last.x, screen.y - gesture.last.y))
      }
    } else if (gesture.kind === 'crop') {
      this.updateCrop(gesture, world)
      const scene = this.options.scene
      if (gesture.preview !== gesture.page && scene.get(gesture.page.id) === gesture.page) {
        this.applyChanges([{ before: gesture.page, after: gesture.preview },
          ...cropPdfFrameChanges(gesture.frames.filter((frame) => scene.get(frame.id) === frame), gesture.page, gesture.preview)])
      }
    } else {
      this.updateEdit(gesture, world, pointerConstrained(event))
      this.commitEdit(gesture)
    }
    this.cancelGesture()
  }

  private pointerCancel = (event: PointerEvent): void => {
    this.touches.delete(event.pointerId)
    if (this.gesture?.pointerId === event.pointerId) this.cancelGesture()
  }

  private preventMiddleClick = (event: MouseEvent): void => {
    if (event.button === pointerButtons.middle) event.preventDefault()
  }

  private endRightPan = (event?: MouseEvent): void => {
    if ((event && event.button !== pointerButtons.secondary) || this.gesture?.kind !== 'pan' || this.gesture.button !== pointerButtons.secondary) return
    this.releasePointers()
    this.cancelGesture()
  }

  private cancelGesture(): void {
    if (this.gesture?.kind === 'ink') window.clearTimeout(this.gesture.recognition?.timer)
    if (this.gesture?.kind === 'transform' || this.gesture?.kind === 'crop' || this.gesture?.kind === 'erase' ||
      this.gesture?.kind === 'compass-radius' && this.gesture.guide) this.invalidateScene()
    this.gesture = undefined
    this.preview = undefined
    this.liveDirty = true
    this.updateCursor()
    this.requestFrame()
  }

  private pointerLeave = (): void => {
    this.lastPointer = undefined
    if (this.presentation || this.pointerEffect) this.refreshLive()
    if (this.gesture?.kind !== 'erase' && this.eraserPoint) {
      this.eraserPoint = undefined
      this.refreshLive()
    }
    if (this.polygon?.hover) {
      this.polygon.hover = undefined
      this.refreshLive()
    }
  }

  private doubleClick = (event: MouseEvent): void => {
    if (event.button !== pointerButtons.primary || this.pointerEffect || event.ctrlKey || this.presentation) return
    const tool = this.activeTool()
    if (tool === 'polygon') {
      if (acceptsPointer('finish-polygon', event.button)) this.finishPolygon()
    } else if (tool === 'select' || tool === 'lasso') {
      const rect = this.options.liveCanvas.getBoundingClientRect()
      const screen = eventPoint(event, rect)
      const world = screenToWorld(screen, this.camera, this.renderer.viewport)
      const guide = this.options.scene.search(boundsFromPoints([world]))
        .some((candidate) => candidate.type === 'instrument' && !candidate.locked && hitObject(candidate, world, 0))
      if (guide) return
      const object = this.editableAt(world)
      if (!object) return
      const action = object.type === 'plot' ? 'edit-plot' : object.type === 'solid' ? 'edit-solid' : 'edit-text'
      if (acceptsPointer(action, event.button)) this.editExisting(object)
    }
  }

  private wheel = (event: WheelEvent): void => {
    if (!shouldZoomWithWheel(this.zoomRequiresCtrl, event)) return
    event.preventDefault()
    if (this.gesture && this.gesture.kind !== 'pan') return

    const viewport = this.renderer.viewport
    const point = eventPoint(event, this.options.liveCanvas.getBoundingClientRect())
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 :
      event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? viewport.height : 1
    const step = Math.max(-1, Math.min(1, -event.deltaY * unit * 0.002))
    this.setCamera(zoomAt(this.camera, point, viewport, Math.exp(step)))
  }

  private keyDown = (event: KeyboardEvent): void => {
    if (this.documentChangePending) return
    const action = findShortcut(event, 'controller')
    if (!action) return
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable ||
      target.closest('input, textarea, select, button, a, [role="button"], [data-board-editor], dialog[open]'))) return

    if (action === 'hold-pan') this.spaceHeld = true
    else if (action === 'hold-eraser') this.eraserHeld = true
    else if (action === 'constrain-shape' && this.gesture?.kind === 'shape') this.gesture.constrained = true
    else if (action === 'constrain-shape' && this.gesture?.kind === 'protractor') this.gesture.snap = false
    else if (action === 'finish-polygon' && !this.pointerEffect && this.activeTool() === 'polygon' && this.polygon) this.finishPolygon()
    else if (action === 'cancel-gesture' && (this.gesture || this.selection.size || this.lockedCropId || this.polygon || this.compassDraft)) {
      this.polygon = undefined
      this.setCompassDraft(undefined)
      this.cancelGesture()
      this.clearSelection()
    } else return

    event.preventDefault()
    this.refreshLive()
    this.updateCursor()
  }

  private keyUp = (event: KeyboardEvent): void => {
    const action = findShortcut(event, 'controller', 'keyup')
    if (action === 'constrain-shape' && this.gesture?.kind === 'shape') {
      this.gesture.constrained = pointerConstrained(event)
      this.refreshLive()
    }
    if (action === 'constrain-shape' && this.gesture?.kind === 'protractor') {
      this.gesture.snap = !pointerConstrained(event)
      this.refreshLive()
    }
    if (action === 'hold-pan') {
      this.spaceHeld = false
      this.updateCursor()
      if (this.presentation) this.refreshLive()
    }
    if (action === 'hold-eraser') {
      this.eraserHeld = false
      this.refreshLive()
      this.updateCursor()
    }
  }

  private blur = (): void => {
    this.spaceHeld = false
    this.eraserHeld = false
    this.eraserPoint = undefined
    this.lastPointer = undefined
    this.setCompassDraft(undefined)
    this.releasePointers()
    this.cancelGesture()
  }

  private releasePointers(): void {
    const ids = new Set(this.touches.keys())
    if (this.gesture) ids.add(this.gesture.pointerId)
    for (const id of ids) {
      if (this.options.liveCanvas.hasPointerCapture(id)) this.options.liveCanvas.releasePointerCapture(id)
    }
    this.touches.clear()
  }

  private updateCursor(): void {
    this.options.liveCanvas.style.cursor = this.gesture?.kind === 'pan' ? 'grabbing' :
      this.presentation || this.pointerEffect ? 'none' :
      this.gesture?.kind === 'crop' ? this.cropCursor(this.gesture.page, this.gesture.edge) :
      (this.activeTool() === 'hand' || this.spaceHeld) && this.gesture?.kind !== 'ink' ? 'grab' :
        this.activeTool() === 'text' || this.activeTool() === 'equation' ? 'text' : 'crosshair'
  }

  private activeTool(): BoardTool {
    return this.eraserHeld ? 'erase' : this.tool
  }

  private setCompassDraft(draft: CompassDraft | undefined): void {
    if (this.compassDraft === draft) return
    if (this.compassDraft?.guide || draft?.guide) this.invalidateScene()
    this.compassDraft = draft
    this.options.onCompassStepChange?.(draft ? 'sweep' : 'radius')
    this.refreshLive()
  }

  private compassGuideSource(): InstrumentObject | undefined {
    return this.gesture?.kind === 'compass-radius' ? this.gesture.guide : this.compassDraft?.guide
  }

  private beginCompass(tool: 'compass' | 'compass-arc', pointerId: number, point: Point): void {
    if (tool === 'compass-arc' && this.compassDraft) {
      const draft = this.compassDraft
      const angle = distance(draft.center, point) >= this.compassDeadZone(draft) ? compassAngle(draft.center, point) : draft.startAngle
      this.gesture = { kind: 'compass-sweep', pointerId, draft, progress: { angle, sweep: 0 } }
    } else {
      const guide = this.options.scene.all().filter((object): object is InstrumentObject =>
        object.type === 'instrument' && object.props.kind === 'compass' && !object.locked).at(-1)
      this.gesture = { kind: 'compass-radius', pointerId, arc: tool === 'compass-arc', center: point, end: point, guide,
        rememberedRadius: this.lockCompassRadius ? this.lastCompassRadius : undefined,
        style: { color: this.style.color, size: this.style.size / this.camera.zoom }, parentId: this.pdfAt(point) }
      if (guide) this.invalidateScene()
    }
    this.refreshLive()
  }

  private compassDeadZone(draft: CompassDraft): number {
    return Math.min(compassMinRadiusPixels / this.camera.zoom, draft.radius / 4)
  }

  private updateCompass(gesture: CompassRadiusGesture | CompassSweepGesture, point: Point): void {
    if (gesture.kind === 'compass-radius') gesture.end = point
    else if (distance(gesture.draft.center, point) >= this.compassDeadZone(gesture.draft)) {
      gesture.progress = sweepCompass(gesture.progress, compassAngle(gesture.draft.center, point))
    }
    this.refreshLive()
  }

  private measureCompass(gesture: CompassRadiusGesture): CompassDraft | undefined {
    const { center, end, style, parentId, guide } = gesture
    const radius = compassRadius(distance(center, end), compassMinRadiusPixels / this.camera.zoom, gesture.rememberedRadius)
    if (radius === undefined) return undefined
    return { center, radius, startAngle: compassAngle(center, end), style, parentId, guide }
  }

  private compassGuide(draft: CompassDraft, angle: number, id: string): InstrumentObject {
    const { width, height } = instrumentDimensions('compass')
    const { pivot, tip } = compassFeet(width, height)
    return {
      id, type: 'instrument', locked: false, zIndex: draft.guide?.zIndex ?? this.options.scene.nextZIndex() + 1,
      transform: compassTransform(draft.center, draft.radius, angle, pivot, tip),
      props: { kind: 'compass', width, height },
    }
  }

  private compassFigure(draft: CompassDraft, id: string, sweep?: number): ShapeObject | undefined {
    const { center, radius, startAngle, style, parentId } = draft
    if (sweep !== undefined) {
      if (Math.abs(sweep) * radius < 2 / this.camera.zoom) return undefined
      return this.createShape(id, 'arc', shapeArcPoints(center, radius, startAngle, sweep), style, parentId)
    }
    return this.createShape(id, 'ellipse', [
      { x: center.x - radius, y: center.y - radius },
      { x: center.x + radius, y: center.y + radius },
    ], style, parentId)
  }

  private compassPreview(gesture: Gesture | undefined): readonly BoardObject[] | undefined {
    const tool = this.activeTool()
    if (this.pointerEffect || (tool !== 'compass' && tool !== 'compass-arc')) return undefined
    const draft = gesture?.kind === 'compass-radius' ? this.measureCompass(gesture) : this.compassDraft
    if (!draft) return undefined
    const sweep = gesture?.kind === 'compass-sweep' ? gesture.progress.sweep : 0
    const guide = this.compassGuide(draft, draft.startAngle + sweep, 'compass-guide-preview')
    const figure = this.compassFigure(draft, 'compass-shape-preview', tool === 'compass-arc' ? sweep : undefined)
    return figure ? [figure, guide] : [guide]
  }

  private finishCompass(gesture: CompassRadiusGesture | CompassSweepGesture): void {
    const draft = gesture.kind === 'compass-radius' ? this.measureCompass(gesture) : gesture.draft
    if (!draft) return
    if (gesture.kind === 'compass-radius' && gesture.arc) {
      this.setCompassDraft(draft)
      return
    }
    const sweep = gesture.kind === 'compass-sweep' ? gesture.progress.sweep : undefined
    const figure = this.compassFigure(draft, crypto.randomUUID(), sweep)
    if (!figure) return
    this.lastCompassRadius = draft.radius
    const before = draft.guide && this.options.scene.get(draft.guide.id) === draft.guide ? draft.guide : undefined
    const after = this.compassGuide(draft, draft.startAngle + (sweep ?? 0), before?.id ?? crypto.randomUUID())
    this.applyChanges([{ after: figure }, { before, after }])
    this.setCompassDraft(undefined)
  }

  private protractorAt(point: Point): InstrumentObject | undefined {
    const radius = protractorCenterPixels / this.camera.zoom
    return this.options.scene.search(expandBounds(boundsFromPoints([point]), radius))
      .filter((object): object is InstrumentObject => object.type === 'instrument' && object.props.kind === 'protractor' &&
        distance(worldProtractorCenter(object), point) <= radius).at(-1)
  }

  private dragShape(gesture: ShapeGesture, id: string): ShapeObject | undefined {
    const points = dragShapePoints(gesture.shape, gesture.start, gesture.end, gesture.constrained)
    if (!isDrawableShape(gesture.shape, points, 1.5 / this.camera.zoom)) return undefined
    return this.createShape(id, gesture.shape, points, gesture.style, gesture.parentId)
  }

  private recognizedObject(gesture: InkGesture, id: string): ShapeObject | undefined {
    const recognition = gesture.recognition
    if (!recognition?.result) return
    const { kind, points, angle } = recognition.result
    const world = points.map((point) => screenToWorld(point, recognition.camera, recognition.viewport))
    let shape = this.createShape(id, kind, world, recognition.style, gesture.parentId)
    if (angle) {
      const cos = Math.cos(angle), sin = Math.sin(angle)
      const rotation = this.around(midpoint(world[0], world[1]), [cos, sin, -sin, cos, 0, 0])
      shape = { ...shape, transform: multiplyTransforms(rotation, shape.transform) }
    }
    if (!recognition.constrained) return shape
    const clear = hitContours(shape).every(({ points, closed }) => {
      const world = points.map((point) => transformPoint(shape.transform, point))
      return world.every((start, index) => {
        const end = world[index + 1] ?? (closed ? world[0] : undefined)
        return !end || !gesture.boundaries.some((boundary) => segmentEntersSolid(start, end, boundary))
      })
    })
    return clear ? shape : undefined
  }

  private createShape(id: string, kind: ShapeKind, points: readonly Point[], style: BrushStyle, parentId?: string): ShapeObject {
    const origin = points[0]!
    const attached = this.availablePdf(parentId)
    return {
      id, type: 'shape', locked: false, zIndex: this.options.scene.nextZIndex(),
      transform: translation(origin.x, origin.y),
      props: { kind, ...style, points: points.map(({ x, y }) => ({ x: x - origin.x, y: y - origin.y })) },
      ...(attached ? { parentId: attached } : {}),
    }
  }

  private addPolygonPoint(point: Point, constrained: boolean): void {
    if (!this.polygon) {
      this.polygon = { points: [point], hover: undefined,
        style: { color: this.style.color, size: this.style.size / this.camera.zoom }, parentId: this.pdfAt(point) }
      this.refreshLive()
      return
    }

    const { points } = this.polygon
    if (points.length >= 3 && distance(points[0]!, point) <= 5 / this.camera.zoom) {
      this.finishPolygon()
      return
    }
    const last = points.at(-1)!
    this.polygon.points = appendVertex(points, constrained ? snapAngle(last, point) : point, 4 / this.camera.zoom)
    this.polygon.hover = undefined
    this.refreshLive()
  }

  private finishPolygon(): void {
    const polygon = this.polygon
    if (!polygon || polygon.points.length < 3) return

    const object = this.createShape(crypto.randomUUID(), 'polygon', polygon.points, polygon.style, polygon.parentId)
    this.polygon = undefined
    this.applyChanges([{ after: object }])
    this.refreshLive()
  }

  private editableAt(point: Point): EditableText | PlotObject | SolidObject | undefined {
    const candidates = this.options.scene.search(boundsFromPoints([point]))
    for (let i = candidates.length - 1; i >= 0; i--) {
      const candidate = candidates[i]!
      if ((candidate.type === 'text' || candidate.type === 'equation' || candidate.type === 'richText' ||
        candidate.type === 'plot' || candidate.type === 'solid') &&
        !candidate.locked && hitObject(candidate, point, 0)) return candidate
      if (candidate.type === 'pdfPage' && hitObject(candidate, point, 0)) break
    }
    return undefined
  }

  private editExisting(object: EditableText | PlotObject | SolidObject, mode?: RichEditRequest['mode']): void {
    if (object.type === 'solid') {
      this.options.onSolidEdit?.(object)
      return
    }
    if (object.type === 'plot') {
      this.options.onPlotEdit?.(object)
      return
    }
    const point = { x: object.transform[4], y: object.transform[5] }
    const screen = worldToScreen(point, this.camera, this.renderer.viewport)
    this.options.onRichEdit?.({ point, screen, object, mode: mode ?? (object.type === 'equation' ? 'equation' : 'text') })
  }

  private openNewEditor(type: 'text' | 'equation', point: Point, screen: Point): void {
    const parentId = this.pdfAt(point)
    this.options.onRichEdit?.({ point, screen, parentId, mode: type })
  }

  private urlAt(point: Point): string | undefined {
    const candidates = this.options.scene.search(boundsFromPoints([point]))
    if (candidates.some((object) => object.type === 'instrument' && hitObject(object, point, 0))) return
    for (const object of candidates.slice().reverse()) {
      if (object.type === 'frame' || !hitObject(object, point, 0)) continue
      return object.type === 'richText' ? linkAtWorldPoint(object, point) : undefined
    }
  }

  private pdfAt(point: Point): string | undefined {
    const candidates = this.options.scene.search(boundsFromPoints([point]))
    for (let i = candidates.length - 1; i >= 0; i--) {
      const candidate = candidates[i]!
      if (candidate.type === 'pdfPage' && hitObject(candidate, point, 0)) return candidate.id
    }
    return undefined
  }

  private availablePdf(id: string | undefined): string | undefined {
    return id && this.options.scene.get(id)?.type === 'pdfPage' ? id : undefined
  }

  private clearLockedCrop(): void {
    if (!this.lockedCropId) return
    this.lockedCropId = undefined
    this.refreshLive()
  }

  private cropPage(): PageObject | undefined {
    if (this.activeTool() !== 'select' || this.presentation || this.pointerEffect) return undefined
    const locked = this.lockedCropId && this.options.scene.get(this.lockedCropId)
    if (locked && locked.type === 'pdfPage' && locked.locked) return locked
    const selected = this.getSelection()
    return selected.length === 1 && isPageObject(selected[0]) ? selected[0] : undefined
  }

  private pageCropGeometry(page: PageObject) {
    const { width, height } = page.props
    const corners = rectanglePoints({ minX: 0, minY: 0, maxX: width, maxY: height })
      .map((point) => transformPoint(page.transform, point))
    const sides = [[3, 0], [0, 1], [1, 2], [2, 3]] as const
    const handles = sides.map(([from, to]) => {
      const a = corners[from]!, b = corners[to]!
      return { point: midpoint(a, b), along: { x: b.x - a.x, y: b.y - a.y } }
    })
    return { corners, handles }
  }

  private cropEdgeAt(point: Point): CropEdge | undefined {
    const page = this.cropPage()
    if (!page || this.spaceHeld) return undefined
    let best = 10 / this.camera.zoom
    let edge: CropEdge | undefined
    this.pageCropGeometry(page).handles.forEach((handle, index) => {
      const d = distance(point, handle.point)
      if (d < best) { best = d; edge = CROP_EDGES[index] }
    })
    return edge
  }

  private cropCursor(page: PageObject, edge: CropEdge): string {
    const [a, b, c, d] = page.transform
    const angle = edge === 'left' || edge === 'right' ? Math.atan2(b, a) : Math.atan2(d, c)
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(angle / (Math.PI / 4)) % 4) + 4) % 4]!
  }

  private updateCrop(gesture: CropGesture, world: Point): void {
    const page = gesture.page
    const preview = distance(gesture.start, world) <= 1 / this.camera.zoom ? page :
      dragPageEdge(page, gesture.edge, { x: world.x - gesture.start.x, y: world.y - gesture.start.y }, this.camera.zoom)
    gesture.preview = preview
    gesture.replacements.clear()
    if (preview !== page) {
      gesture.replacements.set(page.id, preview)
      for (const { after } of cropPdfFrameChanges(gesture.frames, page, preview)) {
        if (after) gesture.replacements.set(after.id, after)
      }
    }
    this.liveDirty = true
    this.invalidateScene()
  }

  private beginSelection(tool: 'select' | 'lasso' | 'frame', pointerId: number, start: Point, extend: boolean, canCrop: boolean): void {
    if (tool === 'select') {
      const page = canCrop && !extend ? this.cropPage() : undefined
      const edge = page && this.cropEdgeAt(start)
      const mode = this.handleAt(start)
      // The blue corners keep resizing/rotating; amber edge handles crop.
      if (page && edge && !mode) {
        const frames = page.type === 'pdfPage' ? this.options.scene.all()
          .filter((object): object is FrameObject => isImportedPageFrame(object, page)) : []
        this.gesture = { kind: 'crop', start, pointerId, edge, page, frames, preview: page, replacements: new Map() }
        return
      }
      if (mode) {
        this.gesture = { kind: 'transform', pointerId, start, mode, objects: this.selectedWithChildren() }
        return
      }

      const radius = 6 / this.camera.zoom
      const candidates = this.options.scene.search(expandBounds(boundsFromPoints([start]), radius))
      let clicked: BoardObject | undefined
      for (let index = candidates.length - 1; index >= 0; index--) {
        const candidate = candidates[index]!
        const isGuide = candidate.type === 'instrument'
        if (candidate.locked || (clicked && !isGuide) || !hitObject(candidate, start, radius)) continue
        clicked = candidate
        if (isGuide) break
      }
      if (!extend && canCrop) {
        let lockedPage: PageObject | undefined
        for (let index = candidates.length - 1; index >= 0; index--) {
          const object = candidates[index]!
          if (object.type !== 'pdfPage' || !object.locked || !hitObject(object, start, 0)) continue
          lockedPage = object
          break
        }
        // A locked page remains immovable; selecting its paper exposes only crop handles.
        if (lockedPage && (!clicked || isImportedPageFrame(clicked, lockedPage))) {
          this.clearSelection()
          this.lockedCropId = lockedPage.id
          this.refreshLive()
          return
        }
      }
      if (clicked) {
        this.clearLockedCrop()
        const selected = this.getSelection()
        const alreadySelected = this.selection.has(clicked.id)
        if (extend && alreadySelected) {
          this.selectObjects(selected.filter((object) => object.id !== clicked.id))
          return
        }
        if (!alreadySelected) this.selectObjects(extend ? [...selected, clicked] : [clicked])
        this.gesture = { kind: 'transform', pointerId, start, mode: { type: 'move' }, objects: this.selectedWithChildren() }
        return
      }
    }

    if (!extend) this.clearSelection()
    const mode = tool === 'select' ? 'rectangle' : tool
    this.gesture = { kind: 'region', pointerId, mode, start, last: start, points: [start], extend }
    this.refreshLive()
  }

  private handleAt(point: Point): TransformMode | undefined {
    const selection = this.getSelection()
    const bounds = combinedBounds(selection)
    if (!bounds) return undefined

    const handles = selectionHandles(bounds, this.camera.zoom, !selection.some((object) => object.type === 'frame'))
    const index = handles.findIndex((handle) => distance(handle, point) <= 8 / this.camera.zoom)
    if (index < 0) return undefined
    if (index === 4) return { type: 'rotate', center: midpoint(handles[0]!, handles[2]!) }
    return { type: 'resize', corner: handles[index]!, origin: handles[(index + 2) % 4]! }
  }

  private eraseAlong(gesture: EraseGesture, next: Point): void {
    const radius = eraserPixels / this.camera.zoom
    const bounds = expandBounds(boundsFromPoints([gesture.last, next]), radius)
    const candidates = this.options.scene.search(bounds)
    let changed = false
    for (const object of candidates) {
      if (object.type === 'stroke' && !object.locked && !gesture.affected.has(object.id) &&
        hitInk(object, gesture.last, next, radius)) {
        gesture.affected.set(object.id, object)
        changed = true
      }
    }
    if (changed) this.invalidateScene()
    gesture.last = next
    this.eraserPoint = next
    this.refreshLive()
  }

  private updateEdit(gesture: EraseGesture | RegionGesture | TransformGesture, world: Point, constrained: boolean): void {
    if (gesture.kind === 'erase') {
      this.eraseAlong(gesture, world)
      return
    }
    if (gesture.kind === 'region') {
      gesture.last = world
      if (gesture.mode === 'lasso' && distance(world, gesture.points.at(-1)!) >= 2 / this.camera.zoom) {
        gesture.points.push(world)
      }
      this.refreshLive()
      return
    }

    if (distance(world, gesture.start) > 1 / this.camera.zoom) {
      const matrix = this.gestureTransform(gesture, world, constrained)
      const needsHide = gesture.preview === undefined
      gesture.preview = gesture.objects.map((object) => ({ ...object, transform: multiplyTransforms(matrix, object.transform) }))
      if (needsHide) this.invalidateScene()
    } else if (gesture.preview) {
      delete gesture.preview
      this.invalidateScene()
    }
    this.refreshLive()
  }

  private gestureTransform(gesture: TransformGesture, end: Point, constrained: boolean): Affine {
    const { mode, start } = gesture
    if (mode.type === 'move') return translation(end.x - start.x, end.y - start.y)
    if (mode.type === 'rotate') {
      const angleFrom = (point: Point) => Math.atan2(point.y - mode.center.y, point.x - mode.center.x)
      const angle = angleFrom(end) - angleFrom(start)
      const step = Math.PI / 12
      const adjusted = constrained ? Math.round(angle / step) * step : angle
      const cos = Math.cos(adjusted), sin = Math.sin(adjusted)
      return this.around(mode.center, [cos, sin, -sin, cos, 0, 0])
    }

    const width = mode.corner.x - mode.origin.x, height = mode.corner.y - mode.origin.y
    const minSize = 1 / this.camera.zoom
    let xScale = width === 0 ? 1 : Math.max(minSize / Math.abs(width), 1 + (end.x - start.x) / width)
    let yScale = height === 0 ? 1 : Math.max(minSize / Math.abs(height), 1 + (end.y - start.y) / height)
    if (constrained || gesture.objects.some((object) =>
      object.type === 'instrument' || object.type === 'solid' || (object.type === 'frame' && this.selection.has(object.id)) ||
      (object.type === 'plot' && object.props.settings.lockAspect))) {
      xScale = yScale = Math.max(xScale, yScale)
    }
    return this.around(mode.origin, [xScale, 0, 0, yScale, 0, 0])
  }

  private around(origin: Point, matrix: Affine): Affine {
    return multiplyTransforms(translation(origin.x, origin.y),
      multiplyTransforms(matrix, translation(-origin.x, -origin.y)))
  }

  private regionFor(gesture: RegionGesture): readonly Point[] {
    if (gesture.mode === 'lasso') return [...gesture.points, gesture.last]
    return rectanglePoints(gesture.mode === 'frame' ? fittingFrame(gesture.start, gesture.last) :
      boundsFromPoints([gesture.start, gesture.last]))
  }

  private commitEdit(gesture: EraseGesture | RegionGesture | TransformGesture): void {
    const scene = this.options.scene
    if (gesture.kind === 'erase') {
      this.applyChanges([...gesture.affected.values()].filter((before) => scene.get(before.id) === before).map((before) => ({ before })))
      return
    }
    if (gesture.kind === 'transform') {
      if (gesture.preview && gesture.objects.every((before) => scene.get(before.id) === before)) {
        this.applyChanges(gesture.preview.map((after, index) => ({ before: gesture.objects[index]!, after })))
        this.options.onSelectionChange?.(this.getSelection())
      }
      return
    }

    const region = this.regionFor(gesture)
    const bounds = boundsFromPoints(region)
    if (gesture.mode === 'frame') {
      if ((bounds.maxX - bounds.minX) * this.camera.zoom < 9) return
      const order = this.nextFrameOrder()
      const parentId = this.pdfAt(gesture.start)
      const frame: FrameObject = {
        id: crypto.randomUUID(), type: 'frame', locked: false, zIndex: scene.nextZIndex(),
        transform: translation(bounds.minX, bounds.minY),
        props: { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY, name: `Quadro ${order + 1}`, order },
        ...(parentId ? { parentId } : {}),
      }
      this.applyChanges([{ after: frame }])
      return
    }

    if (region.length < 3 || Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * this.camera.zoom < 3) return
    const selected = gesture.extend ? this.getSelection().slice() : []
    const alreadySelected = new Set(selected.map((object) => object.id))
    selected.push(...scene.search(bounds).filter((object) => !object.locked && !alreadySelected.has(object.id) && regionIntersects(object, region)))
    this.selectObjects(selected)
  }
}
