import type { Palette, Rgb } from './types'

export function clampByte(value: number): number {
  if (value < 0) return 0
  if (value > 255) return 255
  return value
}

export function hexToRgb(hex: string): Rgb {
  const normalized = hex.trim().replace(/^#/, '')
  const value =
    normalized.length === 3
      ? normalized
          .split('')
          .map((char) => `${char}${char}`)
          .join('')
      : normalized.padEnd(6, '0').slice(0, 6)

  const rgb = [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ].map((part) => (Number.isFinite(part) ? part : 0)) as [number, number, number]

  return rgb
}

export function makePalette(darkColor: string, lightColor: string): Palette {
  return [hexToRgb(darkColor || '#000000'), hexToRgb(lightColor || '#ffffff')]
}

export function luminance(red: number, green: number, blue: number, contrast: number, brightness: number): number {
  let value = 0.299 * red + 0.587 * green + 0.114 * blue
  value = (value - 128) * contrast + 128 + brightness
  return clampByte(value)
}

export function hex(value: number, pad = 2): string {
  return Math.floor(value).toString(16).toUpperCase().padStart(pad, '0')
}

export function bin(value: number, pad = 8): string {
  return Math.floor(value).toString(2).padStart(pad, '0')
}

export function linkColor(tone: 'red' | 'cyan' | 'acid', alpha = 0.8): string {
  if (tone === 'cyan') return `rgba(0, 245, 255, ${alpha})`
  if (tone === 'acid') return `rgba(160, 255, 32, ${alpha})`
  return `rgba(255, 36, 36, ${alpha})`
}
