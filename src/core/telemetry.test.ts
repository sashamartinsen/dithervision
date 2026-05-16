import { describe, expect, test } from 'vitest'
import { makeTelemetryLine, relationLabel } from './telemetry'

describe('telemetry helpers', () => {
  test('generates deterministic telemetry for injected time and frame', () => {
    const lines = makeTelemetryLine(
      { x: 12, y: 20, w: 30, h: 40, score: 77 },
      2,
      10,
      new Date('2026-05-16T08:09:10.011Z'),
    )

    expect(lines).toHaveLength(4)
    expect(lines.join(' ')).toContain('77%')
  })

  test('maps relation labels by seed', () => {
    expect(relationLabel(0)).toBe('SYNC')
    expect(relationLabel(9)).toBe('CARRIER')
    expect(relationLabel(10)).toBe('SYNC')
  })
})
