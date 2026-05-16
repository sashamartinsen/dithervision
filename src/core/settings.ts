import type {
  AppSettings,
  CadenceMode,
  CanvasFontPreset,
  CyberFxMode,
  DitherMode,
  FacingMode,
  LinkMode,
  LinkTone,
  ObjectOverlayMode,
  RenderProfile,
  RendererKind,
  RendererMode,
  RouteStyle,
  TelemetryMode,
} from './types'

export const ditherModes: Array<{ value: DitherMode; label: string }> = [
  { value: 'floyd', label: 'Floyd-Steinberg' },
  { value: 'bayer2', label: 'Bayer 2x2' },
  { value: 'bayer4', label: 'Bayer 4x4' },
  { value: 'threshold', label: 'Hard Threshold' },
]

export const renderProfiles: Array<{ value: RenderProfile; label: string }> = [
  { value: 'battery', label: 'Battery' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'quality', label: 'Quality' },
]

export const rendererModes: Array<{ value: RendererMode; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'cpu', label: 'CPU' },
  { value: 'gpu', label: 'GPU' },
]

/**
 * Resolves which renderer implementation to use. Floyd–Steinberg is error diffusion and
 * cannot run in a single-pass fragment shader, so it always falls back to the faithful
 * CPU renderer even when GPU is explicitly requested. 'auto' prefers GPU when WebGL2 is
 * available and the mode is GPU-capable.
 */
export function resolveRendererKind(
  rendererMode: RendererMode,
  mode: DitherMode,
  webgl2Available: boolean,
): RendererKind {
  if (mode === 'floyd') return 'cpu'
  if (rendererMode === 'cpu') return 'cpu'
  if (rendererMode === 'gpu') return 'gpu'
  return webgl2Available ? 'gpu' : 'cpu'
}

export const renderProfileConfig: Record<
  RenderProfile,
  { renderFps: number; detectionFps: number; maxDetectionPixels: number }
> = {
  battery: { renderFps: 15, detectionFps: 4, maxDetectionPixels: 48_000 },
  balanced: { renderFps: 24, detectionFps: 6, maxDetectionPixels: 76_800 },
  quality: { renderFps: 30, detectionFps: 10, maxDetectionPixels: 120_000 },
}

export const cameraModes: Array<{ value: FacingMode; label: string }> = [
  { value: 'environment', label: 'Back' },
  { value: 'user', label: 'Front' },
]

export const objectModes: Array<{ value: ObjectOverlayMode; label: string }> = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Red Boxes' },
  { value: '2', label: 'Full HUD' },
]

export const telemetryModes: Array<{ value: TelemetryMode; label: string }> = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Some' },
  { value: '2', label: 'Heavy' },
]

export const cadenceModes: Array<{ value: CadenceMode; label: string }> = [
  { value: '0', label: 'Slow' },
  { value: '1', label: 'Normal' },
  { value: '2', label: 'Fast' },
]

export const linkModes: Array<{ value: LinkMode; label: string }> = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Sparse' },
  { value: '2', label: 'Network' },
  { value: '3', label: 'Rulers + Bars' },
]

export const linkTones: Array<{ value: LinkTone; label: string }> = [
  { value: 'red', label: 'Red' },
  { value: 'cyan', label: 'Cyan' },
  { value: 'acid', label: 'Acid' },
]

export const canvasFonts: Array<{ value: CanvasFontPreset; label: string }> = [
  { value: 'mono', label: 'System Mono' },
  { value: 'pixelify', label: 'Pixelify Sans' },
  { value: 'chunky', label: 'Chunky Mono' },
]

export const routeStyles: Array<{ value: RouteStyle; label: string }> = [
  { value: 'diagonal', label: 'Diagonal' },
  { value: 'manhattan', label: 'Manhattan' },
  { value: 'hybrid', label: 'Hybrid' },
]

export const cyberFxModes: Array<{ value: CyberFxMode; label: string }> = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Controlled' },
  { value: '2', label: 'Overload' },
]

export function defaultSettings(): AppSettings {
  return {
    mode: 'bayer4',
    renderProfile: 'balanced',
    rendererMode: 'auto',
    camera: 'environment',
    pixelSize: 3,
    contrast: 1.25,
    brightness: 0,
    darkColor: '#000000',
    lightColor: '#ffffff',
    hueShift: 0,
    objects: '0',
    objectDensity: 100,
    telemetry: '1',
    dataCadence: '1',
    links: '0',
    linkTone: 'red',
    canvasFont: 'pixelify',
    routeStyle: 'manhattan',
    cyberFx: '0',
  }
}

export function modeLabel(mode: DitherMode): string {
  return ditherModes.find((item) => item.value === mode)?.label ?? mode
}

const SETTINGS_STORAGE_KEY = 'dither-cam:settings:v1'

/**
 * Loads persisted settings, merged over the current defaults so newly added keys (or
 * blobs saved by an older build) always resolve to a valid value. Any failure (no
 * localStorage, missing entry, malformed JSON) falls back to defaults.
 */
export function loadSettings(): AppSettings {
  const base = defaultSettings()
  if (typeof localStorage === 'undefined') return base

  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return { ...base, ...parsed }
  } catch {
    // Corrupt or inaccessible storage: fall back to defaults.
    return base
  }
}

export function saveSettings(settings: AppSettings): void {
  if (typeof localStorage === 'undefined') return

  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore quota / private-mode write failures.
  }
}
