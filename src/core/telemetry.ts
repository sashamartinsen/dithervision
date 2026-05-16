import { bin, hex } from './color'
import type { DetectionBox } from './types'

export function makeTelemetryLine(box: DetectionBox, index: number, frameTick: number, now = new Date()): string[] {
  const stamp = `${hex(now.getHours())}:${hex(now.getMinutes())}:${hex(now.getSeconds())}.${hex(now.getMilliseconds(), 3)}`
  const seed =
    ((box.x * 73856093) ^
      (box.y * 19349663) ^
      (box.w * 83492791) ^
      (box.h * 2654435761) ^
      (index * 1013904223) ^
      (frameTick * 1664525)) >>>
    0
  const mode = Math.abs(seed) % 6
  const cx = Math.round(box.x + box.w * 0.5)
  const cy = Math.round(box.y + box.h * 0.5)
  const lines = [
    `SIG:${hex(seed & 0xffff, 4)}-${hex((seed >>> 16) & 0xffff, 4)}`,
    `ADDR:0x${hex(seed, 8)}`,
    `BIN:${bin(seed & 255)} ${bin((seed >>> 8) & 255)}`,
    `POS:${hex(cx, 3)},${hex(cy, 3)}  V:${box.score}%`,
    `T:${stamp}  SYNC:${hex((seed >>> 5) & 255)}`,
    `HASH:${hex(seed ^ 0xa7c13f, 6)}`,
  ] as const

  if (mode === 0) return [lines[0], lines[3], lines[4], lines[2]]
  if (mode === 1) return [lines[1], lines[4], lines[3], lines[5]]
  if (mode === 2) return [lines[2], lines[3], lines[0], lines[4]]
  if (mode === 3) return [lines[5], lines[4], lines[1], lines[2]]
  if (mode === 4) return [lines[0], lines[2], lines[3], lines[5]]
  return [lines[1], lines[3], lines[4], lines[0]]
}

export function relationLabel(seed: number): string {
  const labels = ['SYNC', 'HOST', 'ECHO', 'NULL', 'LOCK', 'TRACE', 'GHOST', 'VECTOR', 'NOISE', 'CARRIER'] as const
  return labels[Math.abs(seed) % labels.length] ?? labels[0]
}
