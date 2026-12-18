import { type HourglassState, RING_STEPS } from "../model/signals.ts"

/** The icon's side, in pixels: one canvas, scaled down by the browser. */
export const ICON_SIZE = 32

/** The colors the icon is drawn with, read from the theme's variables. */
export interface HourglassColors {
  readonly fill: string
  readonly ink: string
}

const FALLBACK: HourglassColors = { fill: "#ea580c", ink: "#ffffff" }

/**
 * The theme's waiting colors as the page has them now (`--color-waiting-dot` on its fill,
 * `--color-on-waiting` for the number and the ring); a fixed pair where a variable is missing.
 */
export const hourglassColorsOf = (root: HTMLElement): HourglassColors => {
  const style = getComputedStyle(root)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    fill: read("--color-waiting-dot", FALLBACK.fill),
    ink: read("--color-on-waiting", FALLBACK.ink),
  }
}

/**
 * Draws the hourglass: an orange disc over the whole frame (a corner badge would not read at 16
 * pixels), the number in bold, and, when Claude stops for want of an answer, a ring on its edge
 * that empties clockwise to the stop, a track behind it showing what is gone.
 */
export const drawHourglass = (
  context: CanvasRenderingContext2D,
  state: HourglassState,
  colors: HourglassColors,
): void => {
  const middle = ICON_SIZE / 2
  context.clearRect(0, 0, ICON_SIZE, ICON_SIZE)
  context.fillStyle = colors.fill
  context.beginPath()
  context.arc(middle, middle, middle, 0, Math.PI * 2)
  context.fill()
  if (state.steps !== null) {
    const radius = middle - 2.5
    context.lineWidth = 3
    context.lineCap = "butt"
    context.strokeStyle = colors.ink
    context.globalAlpha = 0.3
    context.beginPath()
    context.arc(middle, middle, radius, 0, Math.PI * 2)
    context.stroke()
    context.globalAlpha = 1
    if (state.steps > 0) {
      const start = -Math.PI / 2
      context.beginPath()
      context.arc(middle, middle, radius, start, start + (state.steps / RING_STEPS) * Math.PI * 2)
      context.stroke()
    }
  }
  context.fillStyle = colors.ink
  context.font = `700 ${state.label.length > 1 ? 15 : 19}px system-ui, sans-serif`
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillText(state.label, middle, middle + 1)
}
