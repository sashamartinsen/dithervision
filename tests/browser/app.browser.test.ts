import { expect, test } from 'vitest'
import { render } from 'vitest-browser-svelte'
import App from '../../src/App.svelte'

test('renders the camera controls with default values', async () => {
  const screen = render(App)

  await expect.element(screen.getByRole('heading', { name: /dither cam/i })).toBeInTheDocument()
  await expect.element(screen.getByRole('button', { name: /start camera/i })).toBeInTheDocument()
  await expect.element(screen.getByLabelText(/dark color/i)).toBeInTheDocument()
  await expect
    .element(screen.getByText(/camera offline|gpu renderer ready|needs HTTPS|getUserMedia/i))
    .toBeInTheDocument()
})

test('collapses and expands the HUD', async () => {
  const screen = render(App)

  await screen.getByRole('button', { name: /collapse controls/i }).click()
  await expect.element(screen.getByRole('button', { name: /open controls/i })).toBeInTheDocument()
  await screen.getByRole('button', { name: /open controls/i }).click()
  await expect.element(screen.getByRole('button', { name: /start camera/i })).toBeInTheDocument()
})
