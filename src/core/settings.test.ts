import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { defaultSettings, loadSettings, renderProfileConfig, resolveRendererKind, saveSettings } from './settings'

describe('render profile settings', () => {
  test('defaults to a balanced GPU-friendly profile', () => {
    const settings = defaultSettings()

    expect(settings.renderProfile).toBe('balanced')
    expect(settings.rendererMode).toBe('auto')
    expect(settings.cyberFx).toBe('0')
  })
})

describe('resolveRendererKind', () => {
  test('floyd always uses the CPU renderer', () => {
    expect(resolveRendererKind('auto', 'floyd', true)).toBe('cpu')
    expect(resolveRendererKind('gpu', 'floyd', true)).toBe('cpu')
    expect(resolveRendererKind('cpu', 'floyd', false)).toBe('cpu')
  })

  test('explicit modes override auto detection (non-floyd)', () => {
    expect(resolveRendererKind('cpu', 'bayer4', true)).toBe('cpu')
    expect(resolveRendererKind('gpu', 'bayer4', false)).toBe('gpu')
  })

  test('auto prefers GPU only when WebGL2 is available', () => {
    expect(resolveRendererKind('auto', 'bayer4', true)).toBe('gpu')
    expect(resolveRendererKind('auto', 'threshold', false)).toBe('cpu')
  })

  test('orders profiles from lowest to highest workload', () => {
    expect(renderProfileConfig.battery.renderFps).toBeLessThan(renderProfileConfig.balanced.renderFps)
    expect(renderProfileConfig.balanced.renderFps).toBeLessThan(renderProfileConfig.quality.renderFps)
    expect(renderProfileConfig.battery.maxDetectionPixels).toBeLessThan(renderProfileConfig.quality.maxDetectionPixels)
  })
})

describe('settings persistence', () => {
  let store: Record<string, string>

  beforeEach(() => {
    store = {}
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => (key in store ? store[key] : null),
        setItem: (key: string, value: string) => {
          store[key] = value
        },
        removeItem: (key: string) => {
          delete store[key]
        },
      },
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage')
  })

  test('round-trips saved settings', () => {
    const next = { ...defaultSettings(), mode: 'threshold' as const, pixelSize: 7, rendererMode: 'cpu' as const }
    saveSettings(next)

    expect(loadSettings()).toEqual(next)
  })

  test('falls back to defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual(defaultSettings())
  })

  test('falls back to defaults on corrupt JSON', () => {
    store['dither-cam:settings:v1'] = '{not valid json'

    expect(loadSettings()).toEqual(defaultSettings())
  })

  test('merges partial blobs over defaults (older builds)', () => {
    store['dither-cam:settings:v1'] = JSON.stringify({ pixelSize: 5 })
    const loaded = loadSettings()

    expect(loaded.pixelSize).toBe(5)
    expect(loaded.rendererMode).toBe(defaultSettings().rendererMode)
  })
})
