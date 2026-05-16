import { hex, linkColor, makePalette } from '../core/color'
import { applyDither } from '../core/dither'
import { applyObjectDensity, findEdgeBoxes, makeDetectionMap } from '../core/detection'
import { modeLabel } from '../core/settings'
import { makeTelemetryLine, relationLabel } from '../core/telemetry'
import type { AppSettings, CameraRenderer, CameraStatus, DetectionBox, HeatZone, LinkBurst } from '../core/types'

interface RendererOptions {
  video: HTMLVideoElement
  canvas: HTMLCanvasElement
  overlay: HTMLCanvasElement
  settings: AppSettings
  onStatus: (status: CameraStatus) => void
  onFps?: (fps: number) => void
}

export class DitherRenderer implements CameraRenderer {
  readonly rendererKind = 'cpu'
  private readonly video: HTMLVideoElement
  private readonly canvas: HTMLCanvasElement
  private readonly overlay: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly octx: CanvasRenderingContext2D
  private readonly buffer = document.createElement('canvas')
  private readonly bctx: CanvasRenderingContext2D
  private readonly onStatus: (status: CameraStatus) => void
  private readonly onFps: (fps: number) => void
  private fpsFrames = 0
  private fpsWindowStart = 0
  private settings: AppSettings
  private stream: MediaStream | null = null
  private running = false
  private frameRequest = 0
  private frameTick = 0
  private telemetryCache: string[][] = []
  private linkBursts: LinkBurst[] = []
  private linkBurstTick = 0
  private heatZones: HeatZone[] = []
  private overloadUntil = 0

  constructor(options: RendererOptions) {
    const ctx = options.canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    const octx = options.overlay.getContext('2d', { alpha: true, willReadFrequently: true })
    const bctx = this.buffer.getContext('2d', { alpha: false, willReadFrequently: true })

    if (!ctx || !octx || !bctx) {
      throw new Error('Canvas 2D context is unavailable.')
    }

    this.video = options.video
    this.canvas = options.canvas
    this.overlay = options.overlay
    this.ctx = ctx
    this.octx = octx
    this.bctx = bctx
    this.settings = options.settings
    this.onStatus = options.onStatus
    this.onFps = options.onFps ?? (() => {})
    this.resize()
    this.updateHueFilter()
    this.reportInitialStatus()
  }

  updateSettings(nextSettings: AppSettings): void {
    const previous = this.settings
    this.settings = nextSettings

    if (
      previous.links !== nextSettings.links ||
      previous.linkTone !== nextSettings.linkTone ||
      previous.routeStyle !== nextSettings.routeStyle ||
      previous.objectDensity !== nextSettings.objectDensity
    ) {
      this.linkBursts = []
      this.linkBurstTick = 0
    }

    if (
      previous.cyberFx !== nextSettings.cyberFx ||
      previous.objectDensity !== nextSettings.objectDensity ||
      previous.canvasFont !== nextSettings.canvasFont
    ) {
      this.heatZones = []
      this.overloadUntil = 0
    }

    this.updateHueFilter()
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.max(1, Math.floor(window.innerWidth * dpr))
    const height = Math.max(1, Math.floor(window.innerHeight * dpr))
    this.canvas.width = width
    this.canvas.height = height
    this.overlay.width = width
    this.overlay.height = height
  }

  async startCamera(): Promise<boolean> {
    try {
      if (document.fonts) {
        await document.fonts.ready
      }

      this.setStatus('warn', 'checking camera access')

      if (!window.isSecureContext) {
        this.setStatus('error', 'needs HTTPS or localhost')
        return false
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        this.setStatus('error', 'getUserMedia not supported')
        return false
      }

      this.stopStream()
      this.setStatus('warn', 'requesting camera permission')

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: this.settings.camera,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })

      this.video.srcObject = this.stream
      this.video.setAttribute('playsinline', '')
      this.video.setAttribute('muted', '')
      await this.video.play()

      this.running = true
      this.setStatus('ok', 'camera online')
      this.queueFrame()
      return true
    } catch (error) {
      this.setStatus('error', this.cameraErrorMessage(error))
      return false
    }
  }

  stop(): void {
    this.running = false
    if (this.frameRequest) {
      cancelAnimationFrame(this.frameRequest)
      this.frameRequest = 0
    }
    this.stopStream()
  }

  private reportInitialStatus(): void {
    if (!window.isSecureContext) {
      this.setStatus('warn', 'needs HTTPS or localhost')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.setStatus('error', 'getUserMedia not supported')
      return
    }
    this.setStatus('idle', 'camera offline')
  }

  private stopStream(): void {
    if (!this.stream) return
    this.stream.getTracks().forEach((track) => track.stop())
    this.stream = null
  }

  private queueFrame(): void {
    if (this.frameRequest) return
    this.frameRequest = requestAnimationFrame(() => this.draw())
  }

  private draw(): void {
    this.frameRequest = 0

    if (!this.running) return

    if (
      this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      !this.video.videoWidth ||
      !this.video.videoHeight
    ) {
      this.queueFrame()
      return
    }

    const pixelSize = this.settings.pixelSize
    const targetWidth = Math.max(80, Math.floor(this.canvas.width / pixelSize))
    const targetHeight = Math.max(80, Math.floor(this.canvas.height / pixelSize))

    if (this.buffer.width !== targetWidth || this.buffer.height !== targetHeight) {
      this.buffer.width = targetWidth
      this.buffer.height = targetHeight
    }

    const crop = this.coverCrop(targetWidth, targetHeight)
    this.bctx.drawImage(this.video, crop.x, crop.y, crop.w, crop.h, 0, 0, targetWidth, targetHeight)

    const image = this.bctx.getImageData(0, 0, targetWidth, targetHeight)
    const raw = new Uint8ClampedArray(image.data)
    applyDither(
      this.settings.mode,
      image.data,
      targetWidth,
      targetHeight,
      this.settings.contrast,
      this.settings.brightness,
      makePalette(this.settings.darkColor, this.settings.lightColor),
    )

    this.bctx.putImageData(image, 0, 0)

    this.ctx.imageSmoothingEnabled = false
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.ctx.drawImage(this.buffer, 0, 0, this.canvas.width, this.canvas.height)

    this.frameTick += 1
    this.drawOverlays(raw, targetWidth, targetHeight, pixelSize)
    this.updateHueFilter()
    this.setStatus('ok', `${modeLabel(this.settings.mode)} · ${targetWidth}x${targetHeight}`)
    this.recordFps(performance.now())
    this.queueFrame()
  }

  private recordFps(now: number): void {
    if (this.fpsWindowStart === 0) this.fpsWindowStart = now
    this.fpsFrames += 1
    const elapsed = now - this.fpsWindowStart
    if (elapsed < 500) return
    this.onFps(Math.round((this.fpsFrames * 1000) / elapsed))
    this.fpsFrames = 0
    this.fpsWindowStart = now
  }

  private coverCrop(targetWidth: number, targetHeight: number): { x: number; y: number; w: number; h: number } {
    const videoWidth = this.video.videoWidth
    const videoHeight = this.video.videoHeight
    const canvasRatio = targetWidth / targetHeight
    const videoRatio = videoWidth / videoHeight
    let x = 0
    let y = 0
    let w = videoWidth
    let h = videoHeight

    if (videoRatio > canvasRatio) {
      w = videoHeight * canvasRatio
      x = (videoWidth - w) / 2
    } else {
      h = videoWidth / canvasRatio
      y = (videoHeight - h) / 2
    }

    return { x, y, w, h }
  }

  private drawOverlays(raw: Uint8ClampedArray, width: number, height: number, pixelSize: number): void {
    const hasOverlay =
      this.settings.objects !== '0' ||
      this.settings.telemetry !== '0' ||
      this.settings.links !== '0' ||
      this.settings.cyberFx !== '0'

    if (!hasOverlay) {
      this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height)
      return
    }

    const detectionMode = 'contrast'
    const edge = makeDetectionMap(raw, width, height, detectionMode, this.settings.contrast, this.settings.brightness)
    const boxes = applyObjectDensity(
      findEdgeBoxes(edge, width, height, pixelSize, detectionMode),
      this.settings.objectDensity,
    )

    if (this.shouldOverloadPause()) {
      this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height)
      return
    }

    this.drawVisionOverlay(boxes, width, height, pixelSize)
  }

  private drawVisionOverlay(boxes: DetectionBox[], sourceWidth: number, sourceHeight: number, pixelSize: number): void {
    this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height)

    const showObjects = this.settings.objects !== '0'
    const showTelemetry = this.settings.telemetry !== '0'
    const showLinks = this.settings.links !== '0'
    if (!showObjects && !showTelemetry && !showLinks && this.settings.cyberFx === '0') return

    const sx = this.overlay.width / sourceWidth
    const sy = this.overlay.height / sourceHeight
    const uiScale = Math.max(1, pixelSize / 3)
    const lineScale = Math.max(1, pixelSize / 2.5)
    const baseLine = Math.max(1, this.overlay.width / 700) * lineScale
    const baseFont = Math.max(10, Math.floor(this.overlay.width / 70)) * uiScale

    this.octx.save()
    this.octx.lineWidth = baseLine
    this.octx.font = this.canvasFont(baseFont)
    this.octx.textBaseline = 'top'

    if (showObjects || showTelemetry) {
      this.drawObjectBoxes(boxes, sx, sy, uiScale, showTelemetry)
    }

    if (this.settings.cyberFx !== '0') {
      this.updateHeatZones(boxes, sx, sy, uiScale)
      this.drawHeatZones(uiScale, baseLine)
    }

    if (showLinks) {
      this.drawFrameLinks(boxes, sx, sy, uiScale, baseLine)
    }

    this.octx.restore()
  }

  private drawObjectBoxes(
    boxes: DetectionBox[],
    sx: number,
    sy: number,
    uiScale: number,
    showTelemetry: boolean,
  ): void {
    const telemetry = showTelemetry ? this.refreshTelemetry(boxes) : []
    this.octx.strokeStyle = 'rgba(255, 36, 36, 0.95)'
    this.octx.fillStyle = 'rgba(255, 36, 36, 0.95)'

    boxes.forEach((box, index) => {
      const x = box.x * sx
      const y = box.y * sy
      const width = box.w * sx
      const height = box.h * sy
      const corner = Math.min(22 * uiScale, width * 0.18, height * 0.18)

      this.octx.beginPath()
      this.octx.moveTo(x, y + corner)
      this.octx.lineTo(x, y)
      this.octx.lineTo(x + corner, y)
      this.octx.moveTo(x + width - corner, y)
      this.octx.lineTo(x + width, y)
      this.octx.lineTo(x + width, y + corner)
      this.octx.moveTo(x + width, y + height - corner)
      this.octx.lineTo(x + width, y + height)
      this.octx.lineTo(x + width - corner, y + height)
      this.octx.moveTo(x + corner, y + height)
      this.octx.lineTo(x, y + height)
      this.octx.lineTo(x, y + height - corner)
      this.octx.stroke()

      if (this.settings.objects === '2') {
        this.drawObjectLabel(index, box.score, x, y, width, height, uiScale)
      }

      if (showTelemetry && telemetry[index]) {
        this.drawTelemetryBlock(telemetry[index], x, y, width, uiScale)
      }
    })
  }

  private drawObjectLabel(
    index: number,
    score: number,
    x: number,
    y: number,
    width: number,
    height: number,
    uiScale: number,
  ): void {
    const label = `OBJ_${String(index + 1).padStart(2, '0')}  ${score}%`
    const textWidth = this.octx.measureText(label).width + 10 * uiScale
    const labelHeight = 16 * uiScale
    const labelY = Math.max(0, y - labelHeight - 2 * uiScale)

    this.octx.fillStyle = 'rgba(255, 36, 36, 0.92)'
    this.octx.fillRect(x, labelY, textWidth, labelHeight)
    this.octx.fillStyle = '#050505'
    this.octx.save()
    this.octx.font = this.canvasFont(Math.max(8, Math.floor(this.overlay.width / 120)) * uiScale)
    this.octx.fillText(label, x + 5 * uiScale, labelY + 2 * uiScale)
    this.octx.restore()
    this.octx.fillStyle = 'rgba(255, 36, 36, 0.95)'

    const cross = 8 * uiScale
    this.octx.beginPath()
    this.octx.moveTo(x + width / 2 - cross, y + height / 2)
    this.octx.lineTo(x + width / 2 + cross, y + height / 2)
    this.octx.moveTo(x + width / 2, y + height / 2 - cross)
    this.octx.lineTo(x + width / 2, y + height / 2 + cross)
    this.octx.stroke()
  }

  private drawTelemetryBlock(lines: string[], x: number, y: number, width: number, uiScale: number): void {
    const visibleLines = this.settings.telemetry === '2' ? lines : lines.slice(0, 1)
    const dataWidth = 118 * uiScale
    const tx =
      x + width + 8 * uiScale < this.overlay.width - dataWidth ? x + width + 8 * uiScale : Math.max(4, x - dataWidth)
    const ty = Math.max(4, y + 4 * uiScale)
    const lineHeight = Math.max(11, Math.floor(this.overlay.width / 90)) * uiScale

    this.octx.save()
    this.octx.globalAlpha = 0.92
    this.octx.font = this.canvasFont(Math.max(9, Math.floor(this.overlay.width / 92)) * uiScale)
    this.octx.fillStyle = 'rgba(255, 36, 36, 0.96)'

    visibleLines.forEach((line, lineIndex) => {
      this.octx.fillText(line, tx, ty + lineIndex * lineHeight)
    })

    this.octx.strokeStyle = 'rgba(255, 36, 36, 0.78)'
    this.octx.beginPath()
    this.octx.moveTo(x + width, y + 12)
    this.octx.lineTo(tx - 5 * uiScale, ty + 5 * uiScale)
    this.octx.stroke()
    this.octx.restore()
  }

  private refreshTelemetry(boxes: DetectionBox[]): string[][] {
    const interval = this.settings.dataCadence === '2' ? 8 : this.settings.dataCadence === '1' ? 22 : 90

    if (this.frameTick % interval !== 0 && this.telemetryCache.length === boxes.length) {
      return this.telemetryCache
    }

    this.telemetryCache = boxes.map((box, index) => makeTelemetryLine(box, index, this.frameTick))
    return this.telemetryCache
  }

  private makeLinkBursts(boxes: DetectionBox[], sx: number, sy: number): void {
    if (this.settings.links === '0' || boxes.length < 2) return

    const interval = this.settings.links === '1' ? 90 : this.settings.links === '2' ? 72 : 60
    if (this.linkBurstTick++ % interval !== 0 && this.linkBursts.length > 0) return

    this.linkBursts = []
    const centers = boxes.map((box, index) => ({
      index,
      x: (box.x + box.w * 0.5) * sx,
      y: (box.y + box.h * 0.5) * sy,
      score: box.score,
    }))
    const maxLinks = this.settings.links === '1' ? 5 : this.settings.links === '2' ? 14 : 10

    for (const a of centers) {
      const nearest = centers
        .filter((center) => center.index !== a.index)
        .map((center) => ({ ...center, dist: Math.hypot(center.x - a.x, center.y - a.y) }))
        .sort((left, right) => left.dist - right.dist)
        .slice(0, this.settings.links === '2' ? 2 : 1)

      for (const b of nearest) {
        if (this.linkBursts.length >= maxLinks) break
        if (b.dist > this.overlay.width * 0.62) continue
        const id = ((a.index + 1) * 97 + (b.index + 1) * 193 + this.frameTick * 17) >>> 0
        this.linkBursts.push({
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          dist: b.dist,
          score: Math.min(99, Math.round((a.score + b.score) * 0.5)),
          born: this.frameTick,
          ttl: this.settings.links === '3' ? 96 : 84,
          id,
          kind: this.settings.links,
        })
      }
      if (this.linkBursts.length >= maxLinks) break
    }
  }

  private drawFrameLinks(boxes: DetectionBox[], sx: number, sy: number, uiScale: number, baseLine: number): void {
    this.makeLinkBursts(boxes, sx, sy)
    const alive: LinkBurst[] = []

    this.octx.save()
    this.octx.font = this.canvasFont(Math.max(9, Math.floor(this.overlay.width / 95)) * uiScale)
    this.octx.textBaseline = 'top'

    for (const link of this.linkBursts) {
      const age = this.frameTick - link.born
      if (age > link.ttl) continue
      alive.push(link)

      const life = age / link.ttl
      const alpha = life > 0.9 ? Math.max(0, (1 - life) / 0.1) : 1
      const progress = Math.min(1, Math.max(0, life * 1.35))
      const color = (a: number) => linkColor(this.settings.linkTone, a * alpha)
      const routeStyle =
        this.settings.routeStyle === 'hybrid'
          ? (link.id + this.frameTick) % 3 === 0
            ? 'diagonal'
            : 'manhattan'
          : this.settings.routeStyle
      const pivotFirstX = link.id % 2 === 0
      const px = pivotFirstX ? link.bx : link.ax
      const py = pivotFirstX ? link.ay : link.by
      const labelX = routeStyle === 'manhattan' ? px : (link.ax + link.bx) * 0.5
      const labelY = routeStyle === 'manhattan' ? py : (link.ay + link.by) * 0.5

      this.octx.strokeStyle = color(0.42)
      this.octx.fillStyle = color(0.9)
      this.octx.lineWidth = baseLine * 0.85
      this.octx.beginPath()
      this.octx.moveTo(link.ax, link.ay)
      if (routeStyle === 'manhattan') {
        this.octx.lineTo(px, py)
        this.octx.lineTo(link.bx, link.by)
      } else {
        this.octx.lineTo(link.bx, link.by)
      }
      this.octx.stroke()

      const nodeR = 2.5 * uiScale
      this.octx.fillRect(link.bx - nodeR, link.by - nodeR, nodeR * 2, nodeR * 2)
      if (routeStyle === 'manhattan') {
        this.octx.strokeRect(px - nodeR * 1.8, py - nodeR * 1.8, nodeR * 3.6, nodeR * 3.6)
      }

      const label = `${relationLabel(link.id)}  D:${Math.round(link.dist).toString().padStart(3, '0')}  ${hex(link.id & 0xffff, 4)}`
      this.octx.fillStyle = color(0.92)
      this.octx.fillText(label, labelX + 10 * uiScale, labelY - 6 * uiScale)

      if (this.settings.links === '2' || this.settings.links === '3') {
        this.drawLinkTicks(link, routeStyle, px, py, uiScale, baseLine, alpha)
      }

      if (this.settings.links === '3') {
        this.drawLinkProgress(labelX, labelY, progress, uiScale, alpha)
      }
    }

    this.linkBursts = alive
    this.octx.restore()
  }

  private drawLinkTicks(
    link: LinkBurst,
    routeStyle: 'diagonal' | 'manhattan',
    px: number,
    py: number,
    uiScale: number,
    baseLine: number,
    alpha: number,
  ): void {
    const drawTicks = (x1: number, y1: number, x2: number, y2: number): void => {
      const length = Math.hypot(x2 - x1, y2 - y1)
      const angle = Math.atan2(y2 - y1, x2 - x1)
      const tickStep = Math.max(18 * uiScale, 28)

      this.octx.save()
      this.octx.translate(x1, y1)
      this.octx.rotate(angle)
      for (let tickPosition = tickStep; tickPosition < length; tickPosition += tickStep) {
        const tick = (Math.floor(tickPosition / tickStep) % 3 === 0 ? 8 : 4) * uiScale
        this.octx.beginPath()
        this.octx.moveTo(tickPosition, -tick)
        this.octx.lineTo(tickPosition, tick)
        this.octx.stroke()
      }
      this.octx.restore()
    }

    this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.36 * alpha)
    this.octx.lineWidth = Math.max(1, baseLine * 0.65)

    if (routeStyle === 'manhattan') {
      drawTicks(link.ax, link.ay, px, py)
      drawTicks(px, py, link.bx, link.by)
    } else {
      drawTicks(link.ax, link.ay, link.bx, link.by)
    }
  }

  private drawLinkProgress(x: number, y: number, progress: number, uiScale: number, alpha: number): void {
    const barWidth = 72 * uiScale
    const barHeight = 5 * uiScale
    const barX = x - barWidth * 0.5
    const barY = y + 13 * uiScale
    const steps = 8
    const filled = Math.floor(progress * steps)
    const segmentGap = 1 * uiScale
    const segmentWidth = (barWidth - segmentGap * (steps + 1)) / steps

    this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.55 * alpha)
    this.octx.strokeRect(barX, barY, barWidth, barHeight)
    this.octx.fillStyle = linkColor(this.settings.linkTone, 0.82 * alpha)
    for (let step = 0; step < filled; step += 1) {
      this.octx.fillRect(
        barX + segmentGap + step * (segmentWidth + segmentGap),
        barY + segmentGap,
        segmentWidth,
        barHeight - 2 * segmentGap,
      )
    }

    this.octx.fillText(
      `${Math.floor(progress * 100)
        .toString()
        .padStart(2, '0')}%`,
      barX + barWidth + 5 * uiScale,
      barY - 4 * uiScale,
    )
  }

  private updateHeatZones(boxes: DetectionBox[], sx: number, sy: number, uiScale: number): void {
    if (this.settings.cyberFx === '0') {
      this.heatZones = []
      return
    }

    const interval = this.settings.cyberFx === '2' ? 80 : 110
    if (this.frameTick % interval !== 0 && this.heatZones.length > 0) return

    this.heatZones = boxes.slice(0, this.settings.cyberFx === '2' ? 12 : 6).map((box, index) => {
      const pad = (10 + (index % 3) * 7) * uiScale
      return {
        x: Math.max(0, box.x * sx - pad),
        y: Math.max(0, box.y * sy - pad),
        w: Math.min(this.overlay.width, box.w * sx + pad * 2),
        h: Math.min(this.overlay.height, box.h * sy + pad * 2),
        born: this.frameTick,
        ttl: this.settings.cyberFx === '2' ? 110 : 130,
        seed: index * 113 + this.frameTick,
      }
    })
  }

  private drawHeatZones(uiScale: number, baseLine: number): void {
    const alive: HeatZone[] = []

    this.octx.save()
    this.octx.lineWidth = Math.max(1, baseLine * 0.65)
    this.octx.font = this.canvasFont(Math.max(8, Math.floor(this.overlay.width / 110)) * uiScale)

    for (const zone of this.heatZones) {
      const age = this.frameTick - zone.born
      if (age > zone.ttl) continue
      alive.push(zone)

      const life = age / zone.ttl
      const alpha = life > 0.78 ? (1 - life) / 0.22 : 0.55
      this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.18 * alpha)
      this.octx.fillStyle = linkColor(this.settings.linkTone, 0.035 * alpha)
      this.octx.strokeRect(zone.x, zone.y, zone.w, zone.h)

      this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.12 * alpha)
      const step = 12 * uiScale
      for (let x = zone.x; x < zone.x + zone.w; x += step) {
        this.octx.beginPath()
        this.octx.moveTo(x, zone.y)
        this.octx.lineTo(Math.min(zone.x + zone.w, x + zone.h), zone.y + Math.min(zone.h, zone.x + zone.w - x))
        this.octx.stroke()
      }

      this.octx.fillStyle = linkColor(this.settings.linkTone, 0.62 * alpha)
      this.octx.fillText(
        `FIELD:${hex(zone.seed & 0xffff, 4)}  ${Math.round((1 - life) * 99)}%`,
        zone.x + 5 * uiScale,
        zone.y + 5 * uiScale,
      )
    }

    this.heatZones = alive
    this.octx.restore()
  }

  private shouldOverloadPause(): boolean {
    if (this.settings.cyberFx !== '2') return false
    if (this.frameTick > this.overloadUntil && this.frameTick % 180 === 0) {
      this.overloadUntil = this.frameTick + 8 + Math.floor(Math.random() * 8)
    }
    return this.frameTick < this.overloadUntil
  }

  private canvasFont(sizePx: number, weight = 500): string {
    if (this.settings.canvasFont === 'pixelify') {
      return `${weight} ${sizePx}px 'Pixelify Sans', ui-monospace, monospace`
    }
    if (this.settings.canvasFont === 'chunky') {
      return `700 ${sizePx}px 'Courier New', ui-monospace, monospace`
    }
    return `${sizePx}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
  }

  private updateHueFilter(): void {
    const filter = this.settings.hueShift ? `hue-rotate(${this.settings.hueShift}deg)` : 'none'
    this.canvas.style.filter = filter
    this.overlay.style.filter = filter
  }

  private setStatus(level: CameraStatus['level'], message: string): void {
    this.onStatus({ level, message })
  }

  private cameraErrorMessage(error: unknown): string {
    if (!(error instanceof DOMException)) {
      return error instanceof Error ? `Camera error: ${error.message}` : 'Camera error: UnknownError'
    }

    if (error.name === 'NotAllowedError') {
      return 'Camera permission denied'
    }
    if (error.name === 'NotFoundError') {
      return 'No camera found'
    }
    if (error.name === 'NotReadableError') {
      return 'Camera is already used by another app or tab'
    }
    return `Camera error: ${error.name}`
  }
}
