# Dither Cam Agent Guide

## Project Shape

- This is a static Svelte 5 + Vite + TypeScript app. Do not add SSR, routing, or a backend unless the task explicitly asks for it.
- `legacy/index.html` is the preserved pre-migration version. Treat it as reference material, not active app code.
- Keep pure image-processing logic in `src/core`, browser/canvas side effects in `src/renderer`, and Svelte UI in `src/components`.

## Commands

- `npm run dev` starts the local HTTPS-capable browser app host through Vite. Camera access still requires localhost or HTTPS.
- `npm run check` runs Svelte + TypeScript validation.
- `npm run lint` runs ESLint.
- `npm run test` runs pure Vitest unit tests.
- `npm run test:browser` runs browser-mode Svelte tests in Chromium.
- `npm run test:cov` runs Vitest with V8 coverage.
- `npm run build` verifies the production bundle.
- Browser-mode tests open a localhost server and may require running outside restricted sandboxes.

## Code Style

- Follow the project Prettier config: single quotes, no semicolons, trailing commas, 2-space indentation, 120-column print width, LF endings.
- TypeScript is intentionally strict: `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, and `noUnusedParameters` are enabled.
- Prefix intentionally unused variables or parameters with `_`.
- Prefer `const`, arrow callbacks, template literals, and object shorthand.
- Keep `console` usage out of production code unless it is deliberate and temporary.

## Implementation Rules

- Keep dithering and detection functions deterministic and unit-testable.
- Do not put `navigator.mediaDevices`, `requestAnimationFrame`, or canvas context access in `src/core`.
- When changing controls, update `AppSettings` and add a focused test for the new behavior.
- Avoid rewrites of the canvas renderer unless the change requires it; its main job is frame scheduling, camera lifecycle, and drawing.

## Testing Notes

- Unit tests should cover byte-level output for algorithms.
- Test-only TypeScript settings live in `tsconfig.spec.json`; keep app code strict and relax only test ergonomics there.
- Browser tests should mock media APIs when they need camera success paths. Do not require a real webcam in CI.
- If Playwright browsers are unavailable locally, still run `npm run check`, `npm run lint`, `npm run test`, and `npm run build`.
