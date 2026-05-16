import { luminance } from './color'
import type { DitherMode, Palette } from './types'

export const bayer2 = [
  [0, 2],
  [3, 1],
] as const

export const bayer4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const

type BayerMatrix = typeof bayer2 | typeof bayer4

function sample(data: Uint8ClampedArray, index: number): number {
  return data[index] ?? 0
}

function setPixel(data: Uint8ClampedArray, index: number, bit: 0 | 1, palette: Palette): void {
  const color = palette[bit]
  data[index] = color[0]
  data[index + 1] = color[1]
  data[index + 2] = color[2]
  data[index + 3] = 255
}

export function applyBayer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  matrix: BayerMatrix,
  size: 2 | 4,
  contrast: number,
  brightness: number,
  palette: Palette,
): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      const lum = luminance(sample(data, index), sample(data, index + 1), sample(data, index + 2), contrast, brightness)
      const threshold = (((matrix[y % size]?.[x % size] ?? 0) + 0.5) / (size * size)) * 255
      setPixel(data, index, lum > threshold ? 1 : 0, palette)
    }
  }
}

export function applyThreshold(data: Uint8ClampedArray, contrast: number, brightness: number, palette: Palette): void {
  for (let index = 0; index < data.length; index += 4) {
    const lum = luminance(sample(data, index), sample(data, index + 1), sample(data, index + 2), contrast, brightness)
    setPixel(data, index, lum > 128 ? 1 : 0, palette)
  }
}

export function applyFloyd(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  contrast: number,
  brightness: number,
  palette: Palette,
): void {
  const gray = new Float32Array(width * height)

  for (let index = 0, point = 0; index < data.length; index += 4, point += 1) {
    gray[point] = luminance(sample(data, index), sample(data, index + 1), sample(data, index + 2), contrast, brightness)
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const point = y * width + x
      const oldValue = gray[point] ?? 0
      const newValue = oldValue < 128 ? 0 : 255
      const error = oldValue - newValue
      gray[point] = newValue

      if (x + 1 < width) gray[point + 1] = (gray[point + 1] ?? 0) + (error * 7) / 16
      if (y + 1 < height) {
        if (x > 0) gray[point + width - 1] = (gray[point + width - 1] ?? 0) + (error * 3) / 16
        gray[point + width] = (gray[point + width] ?? 0) + (error * 5) / 16
        if (x + 1 < width) gray[point + width + 1] = (gray[point + width + 1] ?? 0) + error / 16
      }
    }
  }

  for (let index = 0, point = 0; index < data.length; index += 4, point += 1) {
    setPixel(data, index, (gray[point] ?? 0) < 128 ? 0 : 1, palette)
  }
}

export function applyDither(
  mode: DitherMode,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  contrast: number,
  brightness: number,
  palette: Palette,
): void {
  switch (mode) {
    case 'floyd':
      applyFloyd(data, width, height, contrast, brightness, palette)
      return
    case 'bayer2':
      applyBayer(data, width, height, bayer2, 2, contrast, brightness, palette)
      return
    case 'bayer4':
      applyBayer(data, width, height, bayer4, 4, contrast, brightness, palette)
      return
    case 'threshold':
      applyThreshold(data, contrast, brightness, palette)
      return
  }
}
