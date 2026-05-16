<script lang="ts">
  import { onMount, tick } from 'svelte'
  import ControlPanel from './components/ControlPanel.svelte'
  import { loadSettings, resolveRendererKind, saveSettings } from './core/settings'
  import type { AppSettings, CameraRenderer, CameraStatus, RendererKind } from './core/types'
  import { DitherRenderer } from './renderer/DitherRenderer'
  import { canUseWebGl2, GpuDitherRenderer } from './renderer/GpuDitherRenderer'

  let videoEl: HTMLVideoElement
  // Reassigned when the {#key currentKind} block remounts the canvas, so it must be $state.
  let canvasEl = $state<HTMLCanvasElement>()!
  let overlayEl: HTMLCanvasElement

  let settings = $state(loadSettings())
  let status = $state<CameraStatus>({ level: 'idle', message: 'camera offline' })
  let isRunning = $state(false)
  let hudCollapsed = $state(false)
  let fps = $state(0)
  let renderer: CameraRenderer | null = null
  let webgl2Available = false
  let currentKind = $state<RendererKind>('cpu')

  function rendererOptions() {
    return {
      video: videoEl,
      canvas: canvasEl,
      overlay: overlayEl,
      settings,
      onStatus: (nextStatus: CameraStatus) => {
        status = nextStatus
      },
      onFps: (value: number) => {
        fps = value
      },
    }
  }

  function createRenderer(kind: RendererKind): CameraRenderer {
    return kind === 'gpu' ? new GpuDitherRenderer(rendererOptions()) : new DitherRenderer(rendererOptions())
  }

  onMount(() => {
    let disposed = false
    webgl2Available = canUseWebGl2()
    const handleResize = () => renderer?.resize()

    void (async () => {
      currentKind = resolveRendererKind(settings.rendererMode, settings.mode, webgl2Available)
      // The keyed canvas remounts when currentKind differs from its initial value; wait
      // for the new element to bind before constructing the renderer.
      await tick()
      if (disposed) return
      renderer = createRenderer(currentKind)
      window.addEventListener('resize', handleResize)
    })()

    return () => {
      disposed = true
      window.removeEventListener('resize', handleResize)
      renderer?.stop()
    }
  })

  async function swapRenderer(): Promise<void> {
    const wasRunning = isRunning
    renderer?.stop()
    // currentKind was set by the caller; the keyed <canvas> remounts so a fresh context
    // (webgl2 <-> 2d) can be acquired. Wait for canvasEl to rebind before constructing.
    await tick()
    renderer = createRenderer(currentKind)
    renderer.updateSettings(settings)
    renderer.resize()
    if (wasRunning) {
      void startCamera()
    }
  }

  function updateSetting<Key extends keyof AppSettings>(key: Key, value: AppSettings[Key]): void {
    settings = { ...settings, [key]: value }
    saveSettings(settings)

    const nextKind = resolveRendererKind(settings.rendererMode, settings.mode, webgl2Available)
    if (nextKind !== currentKind) {
      currentKind = nextKind
      void swapRenderer()
      return
    }

    renderer?.updateSettings(settings)

    if (key === 'camera' && isRunning) {
      void startCamera()
    }
  }

  async function startCamera(): Promise<void> {
    if (!renderer) return
    isRunning = await renderer.startCamera()
  }
</script>

<main id="stage">
  <video bind:this={videoEl} autoplay playsinline muted aria-hidden="true"></video>
  {#key currentKind}
    <canvas bind:this={canvasEl} aria-label="Dithered camera output"></canvas>
  {/key}
  <canvas bind:this={overlayEl} class="overlay" aria-hidden="true"></canvas>

  <ControlPanel
    {settings}
    {status}
    {fps}
    {isRunning}
    collapsed={hudCollapsed}
    onChange={updateSetting}
    onStart={startCamera}
    onToggleCollapse={(collapsed: boolean) => {
      hudCollapsed = collapsed
    }}
  />
</main>
