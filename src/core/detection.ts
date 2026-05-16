import { luminance } from './color'
import type { DetectionBox, DetectionMode } from './types'

function byte(data: Uint8ClampedArray, index: number): number {
  return data[index] ?? 0
}

export function makeEdgeMap(srcData: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const gray = new Uint8ClampedArray(width * height)
  const edge = new Uint8ClampedArray(width * height)

  for (let index = 0, point = 0; index < srcData.length; index += 4, point += 1) {
    gray[point] = 0.299 * byte(srcData, index) + 0.587 * byte(srcData, index + 1) + 0.114 * byte(srcData, index + 2)
  }

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const point = y * width + x
      const gx =
        -byte(gray, point - width - 1) -
        2 * byte(gray, point - 1) -
        byte(gray, point + width - 1) +
        byte(gray, point - width + 1) +
        2 * byte(gray, point + 1) +
        byte(gray, point + width + 1)
      const gy =
        -byte(gray, point - width - 1) -
        2 * byte(gray, point - width) -
        byte(gray, point - width + 1) +
        byte(gray, point + width - 1) +
        2 * byte(gray, point + width) +
        byte(gray, point + width + 1)

      edge[point] = Math.sqrt(gx * gx + gy * gy) > 82 ? 255 : 0
    }
  }

  return edge
}

export function makeDetectionMap(
  srcData: Uint8ClampedArray,
  width: number,
  height: number,
  mode: DetectionMode,
  contrast: number,
  brightness: number,
): Uint8ClampedArray {
  if (mode === 'edges') return makeEdgeMap(srcData, width, height)

  const map = new Uint8ClampedArray(width * height)
  const gray = new Uint8ClampedArray(width * height)

  for (let index = 0, point = 0; index < srcData.length; index += 4, point += 1) {
    gray[point] = luminance(
      byte(srcData, index),
      byte(srcData, index + 1),
      byte(srcData, index + 2),
      contrast,
      brightness,
    )
  }

  if (mode === 'bright') {
    for (let point = 0; point < gray.length; point += 1) {
      if (byte(gray, point) > 168) map[point] = 255
    }
    return map
  }

  if (mode === 'dark') {
    for (let point = 0; point < gray.length; point += 1) {
      if (byte(gray, point) < 82) map[point] = 255
    }
    return map
  }

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const point = y * width + x
      const center = byte(gray, point)
      const avg =
        (byte(gray, point - 1) +
          byte(gray, point + 1) +
          byte(gray, point - width) +
          byte(gray, point + width) +
          byte(gray, point - width - 1) +
          byte(gray, point - width + 1) +
          byte(gray, point + width - 1) +
          byte(gray, point + width + 1)) /
        8

      if (Math.abs(center - avg) > 34) map[point] = 255
    }
  }

  return map
}

export function findEdgeBoxes(
  edge: Uint8ClampedArray,
  width: number,
  height: number,
  pixelSize = 3,
  mode: DetectionMode = 'edges',
): DetectionBox[] {
  const cell = Math.max(5, Math.round(4 + pixelSize * 2))
  const cols = Math.floor(width / cell)
  const rows = Math.floor(height / cell)
  const active = new Uint8Array(cols * rows)
  const visited = new Uint8Array(cols * rows)
  const boxes: DetectionBox[] = []

  for (let cy = 0; cy < rows; cy += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      let count = 0
      for (let y = cy * cell; y < Math.min((cy + 1) * cell, height); y += 1) {
        for (let x = cx * cell; x < Math.min((cx + 1) * cell, width); x += 1) {
          if (edge[y * width + x]) count += 1
        }
      }
      const density = mode === 'bright' ? 0.16 : mode === 'dark' ? 0.14 : mode === 'contrast' ? 0.075 : 0.045
      const threshold = Math.max(3, Math.round(cell * cell * density))
      if (count > threshold) active[cy * cols + cx] = 1
    }
  }

  const stack: Array<[number, number]> = []
  for (let cy = 0; cy < rows; cy += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      const start = cy * cols + cx
      if (!active[start] || visited[start]) continue

      let minX = cx
      let maxX = cx
      let minY = cy
      let maxY = cy
      let area = 0
      visited[start] = 1
      stack.push([cx, cy])

      while (stack.length > 0) {
        const current = stack.pop()
        if (!current) break
        const [x, y] = current
        area += 1
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)

        const neighbours: Array<[number, number]> = [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ]

        for (const [nx, ny] of neighbours) {
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
          const index = ny * cols + nx
          if (active[index] && !visited[index]) {
            visited[index] = 1
            stack.push([nx, ny])
          }
        }
      }

      const boxWidth = (maxX - minX + 1) * cell
      const boxHeight = (maxY - minY + 1) * cell
      const minBox = mode === 'bright' || mode === 'dark' ? Math.max(16, pixelSize * 7) : Math.max(10, pixelSize * 5)

      if (area >= 1 && boxWidth > minBox && boxHeight > minBox) {
        boxes.push({
          x: minX * cell,
          y: minY * cell,
          w: boxWidth,
          h: boxHeight,
          score: Math.min(99, Math.round(42 + area * 1.7)),
        })
      }
    }
  }

  return boxes.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 80)
}

export function applyObjectDensity(boxes: DetectionBox[], density: number): DetectionBox[] {
  const targetCount = Math.round((40 * Math.max(0, density)) / 100)
  if (targetCount <= 0) return []
  return boxes.slice(0, Math.min(targetCount, boxes.length))
}
