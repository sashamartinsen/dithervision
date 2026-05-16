import { describe, expect, test } from 'vitest'
import { hexToRgb, luminance, makePalette } from './color'

describe('color helpers', () => {
  test('parses full and shorthand hex colors', () => {
    expect(hexToRgb('#1020ff')).toEqual([16, 32, 255])
    expect(hexToRgb('#abc')).toEqual([170, 187, 204])
  })

  test('falls back to black for invalid hex parts', () => {
    expect(hexToRgb('#zzzzzz')).toEqual([0, 0, 0])
  })

  test('builds dark and light palettes', () => {
    expect(makePalette('#000000', '#ffffff')).toEqual([
      [0, 0, 0],
      [255, 255, 255],
    ])
  })

  test('applies contrast and brightness with byte clamping', () => {
    expect(luminance(255, 255, 255, 2, 80)).toBe(255)
    expect(luminance(0, 0, 0, 2, -80)).toBe(0)
  })
})
