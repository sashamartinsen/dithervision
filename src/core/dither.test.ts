import { describe, expect, test } from 'vitest'
import { applyBayer, applyFloyd, applyThreshold, bayer2 } from './dither'
import type { Palette } from './types'

const palette: Palette = [
  [0, 0, 0],
  [255, 255, 255],
]

function imageData(values: number[]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(values.length * 4)
  values.forEach((value, index) => {
    const offset = index * 4
    data[offset] = value
    data[offset + 1] = value
    data[offset + 2] = value
    data[offset + 3] = 255
  })
  return data
}

function redChannel(data: Uint8ClampedArray): number[] {
  const values: number[] = []
  for (let index = 0; index < data.length; index += 4) {
    values.push(data[index])
  }
  return values
}

describe('dither algorithms', () => {
  test('threshold maps dark and light pixels to palette entries', () => {
    const data = imageData([0, 127, 129, 255])
    applyThreshold(data, 1, 0, palette)
    expect(redChannel(data)).toEqual([0, 0, 255, 255])
  })

  test('bayer applies matrix thresholds', () => {
    const data = imageData([64, 64, 64, 64])
    applyBayer(data, 2, 2, bayer2, 2, 1, 0, palette)
    expect(redChannel(data)).toEqual([255, 0, 0, 0])
  })

  test('floyd preserves output as palette-only values', () => {
    const data = imageData([32, 96, 160, 224])
    applyFloyd(data, 2, 2, 1, 0, palette)
    expect(new Set(redChannel(data))).toEqual(new Set([0, 255]))
  })
})
