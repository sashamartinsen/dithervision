import { hex, linkColor, makePalette } from '../core/color'
import { applyObjectDensity, findEdgeBoxes, makeDetectionMap } from '../core/detection'
import { modeLabel, renderProfileConfig } from '../core/settings'
import { makeTelemetryLine } from '../core/telemetry'
import type { AppSettings, CameraRenderer, CameraStatus, DetectionBox } from '../core/types'

interface RendererOptions {
  video: HTMLVideoElement
  canvas: HTMLCanvasElement
  overlay: HTMLCanvasElement
  settings: AppSettings
  onStatus: (status: CameraStatus) => void
  onFps?: (fps: number) => void
}

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: (now: number) => void) => number
  cancelVideoFrameCallback?: (handle: number) => void
}

interface UniformLocations {
  u_video: WebGLUniformLocation
  u_crop: WebGLUniformLocation
  u_targetSize: WebGLUniformLocation
  u_contrast: WebGLUniformLocation
  u_brightness: WebGLUniformLocation
  u_darkColor: WebGLUniformLocation
  u_lightColor: WebGLUniformLocation
  u_mode: WebGLUniformLocation
}

const vertexShaderSource = `#version 300 es
in vec2 a_position;
in vec2 a_uv;
out vec2 v_uv;

void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

// Pass 1: dither into a low-res framebuffer. The framebuffer is sized canvas/pixelSize, so
// gl_FragCoord.xy is naturally in low-res space and the Bayer index matches the CPU port's
// matrix[y % size][x % size] (legacy/index.html). Pixelation is intrinsic to the low-res
// target + the pass-2 nearest upscale; hue is applied via a CSS filter, not in-shader.
const fragmentShaderSource = `#version 300 es
precision highp float;

uniform sampler2D u_video;
uniform vec4 u_crop;
uniform vec2 u_targetSize;
uniform float u_contrast;
uniform float u_brightness;
uniform vec3 u_darkColor;
uniform vec3 u_lightColor;
uniform int u_mode;

in vec2 v_uv;
out vec4 outColor;

float bayer2(vec2 pixel) {
  int x = int(mod(pixel.x, 2.0));
  int y = int(mod(pixel.y, 2.0));
  if (x == 0 && y == 0) return 0.0;
  if (x == 1 && y == 0) return 2.0;
  if (x == 0 && y == 1) return 3.0;
  return 1.0;
}

float bayer4(vec2 pixel) {
  int x = int(mod(pixel.x, 4.0));
  int y = int(mod(pixel.y, 4.0));
  int index = y * 4 + x;
  int values[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return float(values[index]);
}

void main() {
  vec2 uv = u_crop.xy + v_uv * u_crop.zw;
  vec3 color = texture(u_video, uv).rgb;
  float lum = dot(color * 255.0, vec3(0.299, 0.587, 0.114));
  lum = clamp((lum - 128.0) * u_contrast + 128.0 + u_brightness, 0.0, 255.0);

  // gl_FragCoord origin is bottom-left; flip Y so the Bayer lattice is top-left anchored
  // like the CPU port's scanline indexing.
  vec2 p = floor(gl_FragCoord.xy);
  p.y = u_targetSize.y - 1.0 - p.y;

  float threshold = 128.0;
  if (u_mode == 1) {
    threshold = ((bayer2(p) + 0.5) / 4.0) * 255.0;
  } else if (u_mode == 2) {
    threshold = ((bayer4(p) + 0.5) / 16.0) * 255.0;
  }

  outColor = vec4(lum > threshold ? u_lightColor : u_darkColor, 1.0);
}
`

// Pass 2: identity resample of the low-res dither texture to the screen. NEAREST filtering
// on the source texture gives the blocky upscale (legacy imageSmoothingEnabled = false).
const blitFragmentShaderSource = `#version 300 es
precision highp float;

uniform sampler2D u_src;

in vec2 v_uv;
out vec4 outColor;

void main() {
  outColor = texture(u_src, v_uv);
}
`

export function canUseWebGl2(): boolean {
  const canvas = document.createElement('canvas')
  return Boolean(canvas.getContext('webgl2', { alpha: false, antialias: false }))
}

export class GpuDitherRenderer implements CameraRenderer {
  readonly rendererKind = 'gpu'

  private readonly video: FrameCallbackVideo
  private readonly canvas: HTMLCanvasElement
  private readonly overlay: HTMLCanvasElement
  private readonly gl: WebGL2RenderingContext
  private readonly octx: CanvasRenderingContext2D
  private readonly detectionCanvas = document.createElement('canvas')
  private readonly detectionCtx: CanvasRenderingContext2D
  private readonly onStatus: (status: CameraStatus) => void
  private readonly onFps: (fps: number) => void
  private fpsFrames = 0
  private fpsWindowStart = 0
  private readonly program: WebGLProgram
  private readonly blitProgram: WebGLProgram
  private readonly texture: WebGLTexture
  private readonly quadBuffer: WebGLBuffer
  private readonly fbo: WebGLFramebuffer
  private readonly fboTexture: WebGLTexture
  private readonly locations: UniformLocations
  private readonly blitSrc: WebGLUniformLocation
  private fboWidth = 0
  private fboHeight = 0
  private settings: AppSettings
  private stream: MediaStream | null = null
  private running = false
  private rafHandle = 0
  private videoFrameHandle = 0
  private lastStatusAt = 0
  private frameTick = 0
  private boxes: DetectionBox[] = []
  private telemetryCache: string[][] = []

  constructor(options: RendererOptions) {
    const gl = options.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    })
    const octx = options.overlay.getContext('2d', { alpha: true })
    const detectionCtx = this.detectionCanvas.getContext('2d', { alpha: false, willReadFrequently: true })

    if (!gl || !octx || !detectionCtx) {
      throw new Error('WebGL2 or canvas 2D context is unavailable.')
    }

    this.video = options.video
    this.canvas = options.canvas
    this.overlay = options.overlay
    this.gl = gl
    this.octx = octx
    this.detectionCtx = detectionCtx
    this.settings = options.settings
    this.onStatus = options.onStatus
    this.onFps = options.onFps ?? (() => {})
    this.program = this.linkProgram(fragmentShaderSource)
    this.blitProgram = this.linkProgram(blitFragmentShaderSource)
    this.texture = this.createTexture()
    const offscreen = this.createFbo()
    this.fbo = offscreen.framebuffer
    this.fboTexture = offscreen.texture
    this.locations = this.getUniformLocations()
    this.blitSrc = this.uniformLocation(this.blitProgram, 'u_src')
    this.quadBuffer = this.setupGeometry()
    this.resize()
    this.updateHueFilter()
    this.reportInitialStatus()
  }

  updateSettings(nextSettings: AppSettings): void {
    const previous = this.settings
    this.settings = nextSettings

    if (
      previous.objects !== nextSettings.objects ||
      previous.objectDensity !== nextSettings.objectDensity ||
      previous.telemetry !== nextSettings.telemetry ||
      previous.links !== nextSettings.links ||
      previous.cyberFx !== nextSettings.cyberFx ||
      previous.renderProfile !== nextSettings.renderProfile
    ) {
      this.boxes = []
      this.telemetryCache = []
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
    this.gl.viewport(0, 0, width, height)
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
      this.setStatus('ok', 'gpu renderer online')
      this.scheduleFrame()
      return true
    } catch (error) {
      this.setStatus('error', this.cameraErrorMessage(error))
      return false
    }
  }

  stop(): void {
    this.running = false
    if (this.rafHandle) {
      cancelAnimationFrame(this.rafHandle)
      this.rafHandle = 0
    }
    if (this.videoFrameHandle && this.video.cancelVideoFrameCallback) {
      this.video.cancelVideoFrameCallback(this.videoFrameHandle)
      this.videoFrameHandle = 0
    }
    this.stopStream()
  }

  private scheduleFrame(): void {
    if (!this.running) return

    if (this.video.requestVideoFrameCallback) {
      this.videoFrameHandle = this.video.requestVideoFrameCallback((now) => {
        this.videoFrameHandle = 0
        this.draw(now)
      })
      return
    }

    this.rafHandle = requestAnimationFrame((now) => {
      this.rafHandle = 0
      this.draw(now)
    })
  }

  private draw(now: number): void {
    if (!this.running) return

    // The GPU dither pass is cheap, so render every frame like the CPU renderer.
    // renderProfile only throttles the expensive detection pass (see updateDetection).
    if (
      this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      !this.video.videoWidth ||
      !this.video.videoHeight
    ) {
      this.scheduleFrame()
      return
    }

    this.frameTick += 1
    this.renderVideoFrame()
    this.updateDetection()
    this.drawOverlay(now)
    this.updateHueFilter()
    this.updateStatus(now)
    this.recordFps(now)
    this.scheduleFrame()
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

  private renderVideoFrame(): void {
    const gl = this.gl
    const palette = makePalette(this.settings.darkColor, this.settings.lightColor)
    const crop = this.coverCrop()
    const pixelSize = this.settings.pixelSize
    const targetWidth = Math.max(80, Math.floor(this.canvas.width / pixelSize))
    const targetHeight = Math.max(80, Math.floor(this.canvas.height / pixelSize))

    this.ensureFboSize(targetWidth, targetHeight)

    // Upload the current video frame. No per-frame generateMipmap: it is expensive on a
    // video-sized texture and was the dominant cost making the GPU path slower than CPU.
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video)

    // Pass 1: dither into the low-res framebuffer.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.viewport(0, 0, targetWidth, targetHeight)
    gl.useProgram(this.program)
    this.bindQuad(this.program)
    gl.uniform1i(this.locations.u_video, 0)
    gl.uniform4f(this.locations.u_crop, crop.x, crop.y, crop.w, crop.h)
    gl.uniform2f(this.locations.u_targetSize, targetWidth, targetHeight)
    gl.uniform1f(this.locations.u_contrast, this.settings.contrast)
    gl.uniform1f(this.locations.u_brightness, this.settings.brightness)
    gl.uniform3f(this.locations.u_darkColor, palette[0][0] / 255, palette[0][1] / 255, palette[0][2] / 255)
    gl.uniform3f(this.locations.u_lightColor, palette[1][0] / 255, palette[1][1] / 255, palette[1][2] / 255)
    gl.uniform1i(this.locations.u_mode, this.shaderMode())
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    // Pass 2: nearest-neighbour upscale to the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.blitProgram)
    this.bindQuad(this.blitProgram)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.fboTexture)
    gl.uniform1i(this.blitSrc, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
  }

  private updateDetection(): void {
    const overlayEnabled =
      this.settings.objects !== '0' ||
      this.settings.telemetry !== '0' ||
      this.settings.links !== '0' ||
      this.settings.cyberFx !== '0'
    if (!overlayEnabled) {
      this.boxes = []
      return
    }

    // No detection throttle: detection runs every frame when overlays are enabled.
    const profile = renderProfileConfig[this.settings.renderProfile]

    const detectionSize = this.detectionSize(profile.maxDetectionPixels)
    if (this.detectionCanvas.width !== detectionSize.width || this.detectionCanvas.height !== detectionSize.height) {
      this.detectionCanvas.width = detectionSize.width
      this.detectionCanvas.height = detectionSize.height
    }

    const crop = this.videoCoverCrop(detectionSize.width, detectionSize.height)
    this.detectionCtx.drawImage(
      this.video,
      crop.x,
      crop.y,
      crop.w,
      crop.h,
      0,
      0,
      detectionSize.width,
      detectionSize.height,
    )
    const image = this.detectionCtx.getImageData(0, 0, detectionSize.width, detectionSize.height)
    const edge = makeDetectionMap(
      image.data,
      detectionSize.width,
      detectionSize.height,
      'contrast',
      this.settings.contrast,
      this.settings.brightness,
    )
    this.boxes = applyObjectDensity(
      findEdgeBoxes(edge, detectionSize.width, detectionSize.height, this.settings.pixelSize, 'contrast'),
      this.settings.objectDensity,
    )
    this.telemetryCache = this.boxes.map((box, index) => makeTelemetryLine(box, index, this.frameTick))
  }

  private drawOverlay(now: number): void {
    this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height)
    if (!this.boxes.length) return

    const sx = this.overlay.width / this.detectionCanvas.width
    const sy = this.overlay.height / this.detectionCanvas.height
    const uiScale = Math.max(1, this.settings.pixelSize / 3)
    const baseLine = Math.max(1, this.overlay.width / 700) * Math.max(1, this.settings.pixelSize / 2.5)

    this.octx.save()
    this.octx.lineWidth = baseLine
    this.octx.font = this.canvasFont(Math.max(10, Math.floor(this.overlay.width / 70)) * uiScale)
    this.octx.textBaseline = 'top'
    this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.92)
    this.octx.fillStyle = linkColor(this.settings.linkTone, 0.95)

    if (this.settings.cyberFx !== '0') {
      this.drawHeatHints(sx, sy, uiScale, now)
    }

    if (this.settings.objects !== '0' || this.settings.telemetry !== '0') {
      this.boxes.forEach((box, index) => this.drawBox(box, index, sx, sy, uiScale))
    }

    if (this.settings.links !== '0') {
      this.drawSimpleLinks(sx, sy, uiScale)
    }

    this.octx.restore()
  }

  private drawBox(box: DetectionBox, index: number, sx: number, sy: number, uiScale: number): void {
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
      const label = `OBJ_${String(index + 1).padStart(2, '0')}  ${box.score}%`
      this.octx.fillText(label, x + 5 * uiScale, Math.max(0, y - 15 * uiScale))
    }

    if (this.settings.telemetry !== '0' && this.telemetryCache[index]) {
      const lines =
        this.settings.telemetry === '2' ? this.telemetryCache[index] : this.telemetryCache[index].slice(0, 1)
      const tx =
        x + width + 8 * uiScale < this.overlay.width - 150 * uiScale
          ? x + width + 8 * uiScale
          : Math.max(4, x - 122 * uiScale)
      const ty = y + 4 * uiScale
      lines.forEach((line, lineIndex) => this.octx.fillText(line, tx, ty + lineIndex * 12 * uiScale))
    }
  }

  private drawSimpleLinks(sx: number, sy: number, uiScale: number): void {
    const maxLinks = this.settings.links === '1' ? 5 : this.settings.links === '2' ? 12 : 10
    const centers = this.boxes.slice(0, maxLinks + 1).map((box) => ({
      x: (box.x + box.w * 0.5) * sx,
      y: (box.y + box.h * 0.5) * sy,
    }))

    this.octx.save()
    this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.42)
    this.octx.fillStyle = linkColor(this.settings.linkTone, 0.85)
    for (let index = 0; index < centers.length - 1 && index < maxLinks; index += 1) {
      const current = centers[index]
      const next = centers[index + 1]
      if (!current || !next) continue
      this.octx.beginPath()
      this.octx.moveTo(current.x, current.y)
      if (this.settings.routeStyle === 'manhattan') {
        this.octx.lineTo(next.x, current.y)
      }
      this.octx.lineTo(next.x, next.y)
      this.octx.stroke()
      this.octx.fillRect(next.x - 2 * uiScale, next.y - 2 * uiScale, 4 * uiScale, 4 * uiScale)
    }
    this.octx.restore()
  }

  private drawHeatHints(sx: number, sy: number, uiScale: number, now: number): void {
    const limit = this.settings.cyberFx === '2' ? 10 : 5
    this.octx.save()
    this.octx.strokeStyle = linkColor(this.settings.linkTone, 0.13)
    this.octx.fillStyle = linkColor(this.settings.linkTone, 0.55)
    this.boxes.slice(0, limit).forEach((box, index) => {
      const pad = (10 + (index % 3) * 7) * uiScale
      const x = Math.max(0, box.x * sx - pad)
      const y = Math.max(0, box.y * sy - pad)
      const width = box.w * sx + pad * 2
      const height = box.h * sy + pad * 2
      this.octx.strokeRect(x, y, width, height)
      this.octx.fillText(`FIELD:${hex((now + index * 113) & 0xffff, 4)}`, x + 5 * uiScale, y + 5 * uiScale)
    })
    this.octx.restore()
  }

  private updateStatus(now: number): void {
    if (now - this.lastStatusAt < 350) return
    this.lastStatusAt = now
    this.setStatus('ok', `${modeLabel(this.settings.mode)} GPU · ${this.settings.renderProfile}`)
  }

  private detectionSize(maxPixels: number): { width: number; height: number } {
    const aspect = this.overlay.width / this.overlay.height || 16 / 9
    const height = Math.max(80, Math.round(Math.sqrt(maxPixels / aspect)))
    const width = Math.max(80, Math.round(height * aspect))
    return { width, height }
  }

  private coverCrop(): { x: number; y: number; w: number; h: number } {
    const targetRatio = this.canvas.width / this.canvas.height
    const videoRatio = this.video.videoWidth / this.video.videoHeight
    if (videoRatio > targetRatio) {
      const width = targetRatio / videoRatio
      return { x: (1 - width) / 2, y: 0, w: width, h: 1 }
    }
    const height = videoRatio / targetRatio
    return { x: 0, y: (1 - height) / 2, w: 1, h: height }
  }

  private videoCoverCrop(targetWidth: number, targetHeight: number): { x: number; y: number; w: number; h: number } {
    const canvasRatio = targetWidth / targetHeight
    const videoRatio = this.video.videoWidth / this.video.videoHeight
    let x = 0
    let y = 0
    let w = this.video.videoWidth
    let h = this.video.videoHeight

    if (videoRatio > canvasRatio) {
      w = this.video.videoHeight * canvasRatio
      x = (this.video.videoWidth - w) / 2
    } else {
      h = this.video.videoWidth / canvasRatio
      y = (this.video.videoHeight - h) / 2
    }
    return { x, y, w, h }
  }

  private shaderMode(): number {
    if (this.settings.mode === 'threshold') return 0
    if (this.settings.mode === 'bayer2') return 1
    return 2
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

  private setupGeometry(): WebGLBuffer {
    const gl = this.gl
    const data = new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, -1, 1, 0, 1, 1, -1, 1, 0, 1, 1, 1, 1])
    const buffer = gl.createBuffer()
    if (!buffer) throw new Error('Failed to create WebGL buffer.')

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    return buffer
  }

  // No VAOs are used, so attribute pointers are (re)bound per program before each draw.
  private bindQuad(program: WebGLProgram): void {
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer)
    const position = gl.getAttribLocation(program, 'a_position')
    const uv = gl.getAttribLocation(program, 'a_uv')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(uv)
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 16, 8)
  }

  private createTexture(): WebGLTexture {
    const texture = this.gl.createTexture()
    if (!texture) throw new Error('Failed to create WebGL texture.')
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture)
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR)
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR)
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE)
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE)
    return texture
  }

  private linkProgram(fragmentSource: string): WebGLProgram {
    const vertex = this.compileShader(this.gl.VERTEX_SHADER, vertexShaderSource)
    const fragment = this.compileShader(this.gl.FRAGMENT_SHADER, fragmentSource)
    const program = this.gl.createProgram()
    if (!program) throw new Error('Failed to create WebGL program.')

    this.gl.attachShader(program, vertex)
    this.gl.attachShader(program, fragment)
    this.gl.linkProgram(program)

    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
      throw new Error(this.gl.getProgramInfoLog(program) ?? 'Failed to link WebGL program.')
    }
    return program
  }

  private createFbo(): { framebuffer: WebGLFramebuffer; texture: WebGLTexture } {
    const gl = this.gl
    const texture = gl.createTexture()
    const framebuffer = gl.createFramebuffer()
    if (!texture || !framebuffer) throw new Error('Failed to create WebGL framebuffer.')

    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { framebuffer, texture }
  }

  private ensureFboSize(width: number, height: number): void {
    if (this.fboWidth === width && this.fboHeight === height) return
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.fboTexture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    this.fboWidth = width
    this.fboHeight = height
  }

  private updateHueFilter(): void {
    const filter = this.settings.hueShift ? `hue-rotate(${this.settings.hueShift}deg)` : 'none'
    this.canvas.style.filter = filter
    this.overlay.style.filter = filter
  }

  private compileShader(type: number, source: string): WebGLShader {
    const shader = this.gl.createShader(type)
    if (!shader) throw new Error('Failed to create WebGL shader.')
    this.gl.shaderSource(shader, source)
    this.gl.compileShader(shader)
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      throw new Error(this.gl.getShaderInfoLog(shader) ?? 'Failed to compile WebGL shader.')
    }
    return shader
  }

  private uniformLocation(program: WebGLProgram, name: string): WebGLUniformLocation {
    const location = this.gl.getUniformLocation(program, name)
    if (!location) throw new Error(`Missing WebGL uniform: ${name}`)
    return location
  }

  private getUniformLocations(): UniformLocations {
    const uniform = (name: string): WebGLUniformLocation => this.uniformLocation(this.program, name)

    return {
      u_video: uniform('u_video'),
      u_crop: uniform('u_crop'),
      u_targetSize: uniform('u_targetSize'),
      u_contrast: uniform('u_contrast'),
      u_brightness: uniform('u_brightness'),
      u_darkColor: uniform('u_darkColor'),
      u_lightColor: uniform('u_lightColor'),
      u_mode: uniform('u_mode'),
    }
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
    this.setStatus('idle', 'gpu renderer ready')
  }

  private stopStream(): void {
    if (!this.stream) return
    this.stream.getTracks().forEach((track) => track.stop())
    this.stream = null
  }

  private setStatus(level: CameraStatus['level'], message: string): void {
    this.onStatus({ level, message })
  }

  private cameraErrorMessage(error: unknown): string {
    if (!(error instanceof DOMException)) {
      return error instanceof Error ? `Camera error: ${error.message}` : 'Camera error: UnknownError'
    }
    if (error.name === 'NotAllowedError') return 'Camera permission denied'
    if (error.name === 'NotFoundError') return 'No camera found'
    if (error.name === 'NotReadableError') return 'Camera is already used by another app or tab'
    return `Camera error: ${error.name}`
  }
}
