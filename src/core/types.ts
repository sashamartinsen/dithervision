export type DitherMode = 'floyd' | 'bayer2' | 'bayer4' | 'threshold'
export type FacingMode = 'environment' | 'user'
export type ObjectOverlayMode = '0' | '1' | '2'
export type TelemetryMode = '0' | '1' | '2'
export type CadenceMode = '0' | '1' | '2'
export type LinkMode = '0' | '1' | '2' | '3'
export type LinkTone = 'red' | 'cyan' | 'acid'
export type CanvasFontPreset = 'mono' | 'pixelify' | 'chunky'
export type RouteStyle = 'diagonal' | 'manhattan' | 'hybrid'
export type CyberFxMode = '0' | '1' | '2'
export type DetectionMode = 'edges' | 'bright' | 'dark' | 'contrast'
export type RenderProfile = 'battery' | 'balanced' | 'quality'
export type RendererMode = 'auto' | 'cpu' | 'gpu'
export type RendererKind = 'cpu' | 'gpu'

export type Rgb = readonly [number, number, number]
export type Palette = readonly [Rgb, Rgb]

export interface AppSettings {
  mode: DitherMode
  renderProfile: RenderProfile
  rendererMode: RendererMode
  camera: FacingMode
  pixelSize: number
  contrast: number
  brightness: number
  darkColor: string
  lightColor: string
  hueShift: number
  objects: ObjectOverlayMode
  objectDensity: number
  telemetry: TelemetryMode
  dataCadence: CadenceMode
  links: LinkMode
  linkTone: LinkTone
  canvasFont: CanvasFontPreset
  routeStyle: RouteStyle
  cyberFx: CyberFxMode
}

export interface DetectionBox {
  x: number
  y: number
  w: number
  h: number
  score: number
}

export interface LinkBurst {
  ax: number
  ay: number
  bx: number
  by: number
  dist: number
  score: number
  born: number
  ttl: number
  id: number
  kind: LinkMode
}

export interface HeatZone {
  x: number
  y: number
  w: number
  h: number
  born: number
  ttl: number
  seed: number
}

export type StatusLevel = 'idle' | 'ok' | 'warn' | 'error'

export interface CameraStatus {
  level: StatusLevel
  message: string
}

export interface CameraRenderer {
  readonly rendererKind: RendererKind
  updateSettings(nextSettings: AppSettings): void
  resize(): void
  startCamera(): Promise<boolean>
  stop(): void
}
