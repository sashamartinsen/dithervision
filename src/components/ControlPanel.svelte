<script lang="ts">
  import {
    cadenceModes,
    cameraModes,
    canvasFonts,
    cyberFxModes,
    ditherModes,
    linkModes,
    linkTones,
    objectModes,
    renderProfiles,
    rendererModes,
    routeStyles,
    telemetryModes,
  } from '../core/settings'
  import type { AppSettings, CameraStatus } from '../core/types'

  interface Props {
    settings: AppSettings
    status: CameraStatus
    fps: number
    isRunning: boolean
    collapsed: boolean
    onChange: <Key extends keyof AppSettings>(key: Key, value: AppSettings[Key]) => void
    onStart: () => void | Promise<void>
    onToggleCollapse: (collapsed: boolean) => void
  }

  const { settings, status, fps, isRunning, collapsed, onChange, onStart, onToggleCollapse }: Props = $props()

  function selectValue(event: Event): string {
    return (event.currentTarget as HTMLSelectElement).value
  }

  function inputValue(event: Event): string {
    return (event.currentTarget as HTMLInputElement).value
  }

  function numberValue(event: Event): number {
    return Number((event.currentTarget as HTMLInputElement).value)
  }
</script>

<section class:collapsed class="hud" aria-label="Dither camera controls">
  {#if collapsed}
    <button class="hud-toggle" aria-label="Open controls" aria-expanded="false" onclick={() => onToggleCollapse(false)}>
      Menu
    </button>
  {:else}
    <div class="topbar">
      <div>
        <p class="eyebrow">Realtime</p>
        <h1>Dither Cam</h1>
      </div>
      <div class="status-group">
        <div class="fps" aria-label="Frames per second">{fps} FPS</div>
        <div class="status" data-level={status.level}>{status.message}</div>
      </div>
    </div>

    <div class="primary-row">
      <label class="color-pair">
        <span>Colors</span>
        <span class="color-inline">
          <input
            aria-label="Dark color"
            type="color"
            value={settings.darkColor}
            oninput={(event) => onChange('darkColor', inputValue(event))}
          />
          <input
            aria-label="Light color"
            type="color"
            value={settings.lightColor}
            oninput={(event) => onChange('lightColor', inputValue(event))}
          />
        </span>
      </label>

      <label>
        <span>Hue</span>
        <input
          type="range"
          min="0"
          max="360"
          step="1"
          value={settings.hueShift}
          oninput={(event) => onChange('hueShift', numberValue(event))}
        />
      </label>
    </div>

    <div class="grid">
      <label>
        <span>Mode</span>
        <select value={settings.mode} onchange={(event) => onChange('mode', selectValue(event) as AppSettings['mode'])}>
          {#each ditherModes as mode (mode.value)}
            <option value={mode.value}>{mode.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Profile</span>
        <select
          value={settings.renderProfile}
          onchange={(event) => onChange('renderProfile', selectValue(event) as AppSettings['renderProfile'])}
        >
          {#each renderProfiles as profile (profile.value)}
            <option value={profile.value}>{profile.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Renderer</span>
        <select
          value={settings.rendererMode}
          onchange={(event) => onChange('rendererMode', selectValue(event) as AppSettings['rendererMode'])}
        >
          {#each rendererModes as renderer (renderer.value)}
            <option value={renderer.value}>{renderer.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Camera</span>
        <select
          value={settings.camera}
          onchange={(event) => onChange('camera', selectValue(event) as AppSettings['camera'])}
        >
          {#each cameraModes as camera (camera.value)}
            <option value={camera.value}>{camera.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Pixel size</span>
        <input
          type="range"
          min="1"
          max="8"
          step="1"
          value={settings.pixelSize}
          oninput={(event) => onChange('pixelSize', numberValue(event))}
        />
      </label>

      <label>
        <span>Contrast</span>
        <input
          type="range"
          min="0.5"
          max="2.5"
          step="0.05"
          value={settings.contrast}
          oninput={(event) => onChange('contrast', numberValue(event))}
        />
      </label>

      <label>
        <span>Brightness</span>
        <input
          type="range"
          min="-80"
          max="80"
          step="1"
          value={settings.brightness}
          oninput={(event) => onChange('brightness', numberValue(event))}
        />
      </label>

      <label>
        <span>Objects</span>
        <select
          value={settings.objects}
          onchange={(event) => onChange('objects', selectValue(event) as AppSettings['objects'])}
        >
          {#each objectModes as mode (mode.value)}
            <option value={mode.value}>{mode.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Density</span>
        <input
          type="range"
          min="0"
          max="200"
          step="2"
          value={settings.objectDensity}
          oninput={(event) => onChange('objectDensity', numberValue(event))}
        />
      </label>

      <label>
        <span>Telemetry</span>
        <select
          value={settings.telemetry}
          onchange={(event) => onChange('telemetry', selectValue(event) as AppSettings['telemetry'])}
        >
          {#each telemetryModes as mode (mode.value)}
            <option value={mode.value}>{mode.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Cadence</span>
        <select
          value={settings.dataCadence}
          onchange={(event) => onChange('dataCadence', selectValue(event) as AppSettings['dataCadence'])}
        >
          {#each cadenceModes as mode (mode.value)}
            <option value={mode.value}>{mode.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Links</span>
        <select
          value={settings.links}
          onchange={(event) => onChange('links', selectValue(event) as AppSettings['links'])}
        >
          {#each linkModes as mode (mode.value)}
            <option value={mode.value}>{mode.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Link tone</span>
        <select
          value={settings.linkTone}
          onchange={(event) => onChange('linkTone', selectValue(event) as AppSettings['linkTone'])}
        >
          {#each linkTones as tone (tone.value)}
            <option value={tone.value}>{tone.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Canvas font</span>
        <select
          value={settings.canvasFont}
          onchange={(event) => onChange('canvasFont', selectValue(event) as AppSettings['canvasFont'])}
        >
          {#each canvasFonts as font (font.value)}
            <option value={font.value}>{font.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Route</span>
        <select
          value={settings.routeStyle}
          onchange={(event) => onChange('routeStyle', selectValue(event) as AppSettings['routeStyle'])}
        >
          {#each routeStyles as style (style.value)}
            <option value={style.value}>{style.label}</option>
          {/each}
        </select>
      </label>

      <label>
        <span>Cyber FX</span>
        <select
          value={settings.cyberFx}
          onchange={(event) => onChange('cyberFx', selectValue(event) as AppSettings['cyberFx'])}
        >
          {#each cyberFxModes as mode (mode.value)}
            <option value={mode.value}>{mode.label}</option>
          {/each}
        </select>
      </label>
    </div>

    <div class="actions">
      <button class="start" type="button" onclick={onStart}>{isRunning ? 'Restart camera' : 'Start camera'}</button>
      <button class="collapse" type="button" aria-label="Collapse controls" onclick={() => onToggleCollapse(true)}
        >Hide</button
      >
    </div>
  {/if}
</section>
