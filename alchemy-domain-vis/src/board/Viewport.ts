/**
 * What the canvas needs from the browser that element events don't give:
 * wheel input (Effect UI leaves `wheel` out of its event vocabulary because
 * browsers make document listeners for it passive) and the viewport's size.
 *
 * @module
 */
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"

export const ViewportInput = Schema.Union([
  Schema.TaggedStruct("Wheel", {
    dx: Schema.Number,
    dy: Schema.Number,
    x: Schema.Number,
    y: Schema.Number,
    /** Ctrl or ⌘ held, which is also what a trackpad pinch reports. */
    zoom: Schema.Boolean
  }),
  Schema.TaggedStruct("Resize", { width: Schema.Number, height: Schema.Number })
])
export type ViewportInput = typeof ViewportInput.Type

export const WatchViewport = Mount.makeStream("WatchViewport", {}, (node: HTMLElement) =>
  Stream.callback<ViewportInput>(
    Effect.fnUntraced(function* (queue) {
      const onWheel = (event: WheelEvent) => {
        event.preventDefault()
        const scale = event.deltaMode === 1 ? 16 : 1
        Queue.offerUnsafe(queue, {
          _tag: "Wheel",
          dx: event.deltaX * scale,
          dy: event.deltaY * scale,
          x: event.clientX,
          y: event.clientY,
          zoom: event.ctrlKey || event.metaKey
        })
      }
      const resized = () =>
        Queue.offerUnsafe(queue, { _tag: "Resize", width: node.clientWidth, height: node.clientHeight })
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const observer = new ResizeObserver(resized)
          observer.observe(node)
          node.addEventListener("wheel", onWheel, { passive: false })
          resized()
          return observer
        }),
        (observer) =>
          Effect.sync(() => {
            observer.disconnect()
            node.removeEventListener("wheel", onWheel)
          })
      )
    })
  )
)
