/**
 * Pan and zoom as data: where the board's origin sits on screen (`x`, `y`)
 * and how large it's drawn (`k`). Every function here is pure, so the
 * component's `update` stays pure and the tests need no DOM.
 *
 * @module
 */
import { Schema } from "effect"

import type { Layout, Sticky } from "./Layout.ts"

export const Camera = Schema.Struct({ x: Schema.Number, y: Schema.Number, k: Schema.Number })
export type Camera = typeof Camera.Type

export const Viewport = Schema.Struct({ width: Schema.Number, height: Schema.Number })
export type Viewport = typeof Viewport.Type

export const MIN_ZOOM = 0.12
export const MAX_ZOOM = 2.5
/** Room the toolbar takes at the top, and the panel at the side. */
export const TOP = 128
export const PANEL = 400
/** Below this width the panel is a bottom sheet. */
export const NARROW = 700

const clamp = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))

export const identity: Camera = { x: 0, y: 0, k: 1 }

/** Board coordinates of a point on screen. */
export const toBoard = (camera: Camera, x: number, y: number) => ({
  x: (x - camera.x) / camera.k,
  y: (y - camera.y) / camera.k
})

export const pan = (camera: Camera, dx: number, dy: number): Camera => ({
  ...camera,
  x: camera.x + dx,
  y: camera.y + dy
})

/** Zoom by `factor` keeping the point `(x, y)` on screen still. */
export const zoomAt = (camera: Camera, factor: number, x: number, y: number): Camera => {
  const k = clamp(camera.k * factor)
  return { k, x: x - (x - camera.x) * (k / camera.k), y: y - (y - camera.y) * (k / camera.k) }
}

/** The whole board in view, below the toolbar. */
export const fit = (layout: Layout, viewport: Viewport): Camera => {
  const width = viewport.width - 80
  const height = viewport.height - TOP - 70
  const k = clamp(Math.min(1, width / layout.width, height / layout.height))
  return {
    k,
    x: 50 + (width - layout.width * k) / 2,
    y: TOP + Math.max(0, (height - layout.height * k) / 2)
  }
}

/** A sticky in the middle of what the open panel leaves visible, zoomed in enough to read. */
export const centerOn = (camera: Camera, sticky: Sticky, viewport: Viewport, panelOpen: boolean): Camera => {
  const k = Math.min(1.2, Math.max(0.8, camera.k))
  const narrow = viewport.width <= NARROW
  const width = viewport.width - (panelOpen && !narrow ? PANEL : 0)
  const height = viewport.height - (panelOpen && narrow ? viewport.height * 0.62 : 0)
  return {
    k,
    x: width / 2 - (sticky.x + sticky.w / 2) * k,
    y: height / 2 - (sticky.y + sticky.h / 2) * k
  }
}

/** One frame of easing towards `target`. Returns the target once it's close enough. */
export const ease = (camera: Camera, target: Camera, delta: number): Camera => {
  const t = 1 - Math.exp(-Math.min(delta, 50) / 70)
  const next = {
    x: camera.x + (target.x - camera.x) * t,
    y: camera.y + (target.y - camera.y) * t,
    k: camera.k + (target.k - camera.k) * t
  }
  const close =
    Math.abs(next.x - target.x) < 0.5 && Math.abs(next.y - target.y) < 0.5 && Math.abs(next.k - target.k) < 0.002
  return close ? target : next
}
