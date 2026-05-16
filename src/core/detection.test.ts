import { describe, expect, test } from 'vitest'
import { applyObjectDensity, findEdgeBoxes, makeDetectionMap } from './detection'
import type { DetectionBox } from './types'

function rgba(width: number, height: number, fill = 0): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < data.length; index += 4) {
    data[index] = fill
    data[index + 1] = fill
    data[index + 2] = fill
    data[index + 3] = 255
  }
  return data
}

describe('detection helpers', () => {
  test('marks bright pixels in bright mode', () => {
    const data = rgba(3, 1)
    data[4] = 255
    data[5] = 255
    data[6] = 255
    const map = makeDetectionMap(data, 3, 1, 'bright', 1, 0)
    expect([...map]).toEqual([0, 255, 0])
  })

  test('groups active cells into boxes', () => {
    const edge = new Uint8ClampedArray(32 * 32)
    for (let y = 6; y < 25; y += 1) {
      for (let x = 6; x < 25; x += 1) {
        edge[y * 32 + x] = 255
      }
    }
    const boxes = findEdgeBoxes(edge, 32, 32, 3, 'contrast')
    expect(boxes.length).toBeGreaterThan(0)
    expect(boxes[0].w).toBeGreaterThan(10)
    expect(boxes[0].h).toBeGreaterThan(10)
  })

  test('limits object density', () => {
    const boxes: DetectionBox[] = Array.from({ length: 20 }, (_, index) => ({
      x: index,
      y: index,
      w: 10,
      h: 10,
      score: 50,
    }))

    expect(applyObjectDensity(boxes, 0)).toHaveLength(0)
    expect(applyObjectDensity(boxes, 25)).toHaveLength(10)
    expect(applyObjectDensity(boxes, 200)).toHaveLength(20)
  })
})
