/**
 * The wall: an infinite canvas of stickies with a toolbar, zoom controls and
 * a side panel. One Effect UI component; pan, zoom, selection and stories are
 * all pure `update`, with the pure `Layout` and `Camera` modules doing the
 * maths.
 *
 * @module
 */
import { Component, Mount } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { Toggle } from "effect/ui/kit"

import type { Graph, NodeKind } from "../Graph.ts"
import * as Camera from "./Camera.ts"
import { type Layout, layoutOf, stickyOf, storySteps, trace, type Wire } from "./Layout.ts"
import { BoardMessage, BoardModel, BoardProps, initialModel, visibleWire } from "./Model.ts"
import { Panel } from "./Panel.ts"
import { WatchViewport } from "./Viewport.ts"

/** A press that moved less than this is a click. */
const CLICK = 6

const SearchInput = Html.ref("Board.search", "input")

/** Kinds on the legend, in reading order. The aggregate chip also hides decisions. */
export const LEGEND: ReadonlyArray<readonly [NodeKind, string]> = [
  ["command", "Command"],
  ["aggregate", "Aggregate"],
  ["event", "Event"],
  ["policy", "Policy"],
  ["saga", "Saga"],
  ["view", "View"],
  ["projection", "Projection"],
  ["rejection", "Rejection"],
  ["external", "External system"],
  ["api", "Actor"]
]

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

export const Board = Html.component({
  name: "Board",
  props: BoardProps,
  model: BoardModel,
  message: BoardMessage
}).make({
  init: () => initialModel,
  update: {
    PressedBoard: ($, { pointerId, x, y, on }) => {
      const presses = [...$.model.presses.filter((p) => p.id !== pointerId), { id: pointerId, x, y }]
      const [a, b] = presses
      return $.evolve({
        presses,
        travelled: 0,
        pressedOn: presses.length === 1 ? on : null,
        target: null,
        pinch: a && b && presses.length === 2 ? { distance: distance(a, b), k: $.model.camera.k } : null
      })
    },
    MovedPointer: ($, { pointerId, x, y }) => {
      const before = $.model.presses.find((p) => p.id === pointerId)
      if (!before) return $.model
      const presses = $.model.presses.map((p) => (p.id === pointerId ? { id: pointerId, x, y } : p))
      const [a, b] = presses
      const pinch = $.model.pinch
      if (pinch && a && b) {
        const factor = (pinch.k * distance(a, b)) / pinch.distance / $.model.camera.k
        return $.evolve({ presses, camera: Camera.zoomAt($.model.camera, factor, (a.x + b.x) / 2, (a.y + b.y) / 2) })
      }
      const dx = x - before.x
      const dy = y - before.y
      return $.evolve({
        presses,
        travelled: $.model.travelled + Math.abs(dx) + Math.abs(dy),
        camera: Camera.pan($.model.camera, dx, dy)
      })
    },
    ReleasedPointer: ($, { pointerId }) => {
      const presses = $.model.presses.filter((p) => p.id !== pointerId)
      const released = { presses, pinch: null }
      if (!$.model.presses.some((p) => p.id === pointerId)) return $.model
      if ($.model.travelled >= CLICK || $.model.presses.length !== 1) return $.evolve(released)
      const hit = $.model.pressedOn
      if (hit !== null) return $.evolve({ ...released, selected: hit, panel: "sticky", story: null })
      // A click on the empty wall clears a selection, but leaves a story playing.
      return $.evolve($.model.story ? released : { ...released, selected: null, panel: "closed" })
    },
    CancelledPointer: ($, { pointerId }) =>
      $.evolve({ presses: $.model.presses.filter((p) => p.id !== pointerId), pinch: null }),
    Wheeled: ($, { dx, dy, x, y, zoom }) =>
      $.evolve({
        target: null,
        camera: zoom
          ? Camera.zoomAt($.model.camera, Math.exp(-dy * 0.0025), x, y)
          : Camera.pan($.model.camera, -dx, -dy)
      }),
    ResizedViewport: ($, viewport) =>
      $.model.viewport === null
        ? $.evolve({ viewport, camera: Camera.fit(layoutOf($.props.graph), viewport) })
        : $.evolve({ viewport }),
    TickedFrame: ($, { delta }) => {
      if ($.model.target === null) return $.model
      const camera = Camera.ease($.model.camera, $.model.target, delta)
      return $.evolve({ camera, target: camera === $.model.target ? null : $.model.target })
    },
    ClickedSticky: ($, { id }) => $.evolve({ selected: id, panel: "sticky", story: null }),
    ClickedLink: ($, { ref }) => {
      const sticky = stickyOf(layoutOf($.props.graph), ref)
      if (!sticky) return $.model
      return $.evolve({
        selected: sticky.id,
        panel: "sticky",
        story: null,
        target: $.model.viewport ? Camera.centerOn($.model.camera, sticky, $.model.viewport, true) : null
      })
    },
    ClickedZoomIn: ($) => $.evolve(zoomed($.model, 1.25)),
    ClickedZoomOut: ($) => $.evolve(zoomed($.model, 0.8)),
    ClickedFit: ($) => $.evolve(fitted($.model, layoutOf($.props.graph))),
    PressedFit: ($) => $.evolve(fitted($.model, layoutOf($.props.graph))),
    ToggledKind: ($, { kind, pressed }) => {
      const kinds: ReadonlyArray<NodeKind> = kind === "aggregate" ? ["aggregate", "decision"] : [kind]
      return $.evolve({
        hidden: pressed ? $.model.hidden.filter((k) => !kinds.includes(k)) : [...$.model.hidden, ...kinds]
      })
    },
    ToggledOrigin: ($, { origin, pressed }) =>
      $.evolve({ origins: pressed ? [...$.model.origins, origin] : $.model.origins.filter((o) => o !== origin) }),
    ToggledWiring: ($, { pressed }) => $.evolve({ wiring: pressed }),
    ClickedStories: ($) =>
      $.model.panel === "stories"
        ? $.evolve({ panel: "closed" })
        : $.evolve({ panel: "stories", story: null, selected: null }),
    ChoseStory: ($, { index }) => $.evolve(stepped($.model, $.props.graph, index, 0)),
    SteppedStory: ($, { step }) =>
      $.model.story ? $.evolve(stepped($.model, $.props.graph, $.model.story.index, step)) : $.model,
    PressedNext: ($) =>
      $.model.story ? $.evolve(stepped($.model, $.props.graph, $.model.story.index, $.model.story.step + 1)) : $.model,
    PressedPrevious: ($) =>
      $.model.story ? $.evolve(stepped($.model, $.props.graph, $.model.story.index, $.model.story.step - 1)) : $.model,
    ClosedPanel: ($) => $.evolve({ panel: "closed", selected: null, story: null }),
    PressedEscape: ($) => $.evolve({ panel: "closed", selected: null, story: null }),
    UpdatedQuery: ($, { query }) => $.evolve({ query }),
    SubmittedSearch: ($) => {
      const q = $.model.query.trim().toLowerCase()
      if (q === "") return $.model
      const stickies = layoutOf($.props.graph).stickies.filter((s) => !s.tag)
      const hit =
        stickies.find((s) => s.label.toLowerCase() === q) ?? stickies.find((s) => s.label.toLowerCase().includes(q))
      if (!hit) return $.model
      return $.evolve({
        selected: hit.id,
        panel: "sticky",
        story: null,
        target: $.model.viewport ? Camera.centerOn($.model.camera, hit, $.model.viewport, true) : null
      })
    },
    PressedSlash: ($) => $.run(HtmlCommand.focus(SearchInput, () => Component.noop))
  },
  subscriptions: ({ model }) => [
    model.target !== null && HtmlSubscription.onAnimationFrame((delta) => BoardMessage.TickedFrame({ delta })),
    HtmlSubscription.keySequences([
      { key: "/", message: BoardMessage.PressedSlash() },
      { key: "0", message: BoardMessage.PressedFit() },
      { key: "Escape", message: BoardMessage.PressedEscape() },
      ...(model.story
        ? [
            { key: "ArrowRight", message: BoardMessage.PressedNext() },
            { key: "ArrowLeft", message: BoardMessage.PressedPrevious() }
          ]
        : [])
    ])
  ],
  view: (h, model) => {
    const graph = h.props.graph
    const layout = layoutOf(graph)
    const visible = visibleWire(model)
    const story = model.story === null ? undefined : graph.stories[model.story.index]
    const steps = story ? storySteps(layout, story) : []
    const lit: ReadonlySet<string> | null = model.story
      ? new Set(steps.slice(0, model.story.step + 1).flat())
      : model.selected
        ? trace(layout, model.selected, visible)
        : null
    const now = new Set(model.story ? (steps[model.story.step] ?? []) : [])
    const q = model.query.trim().toLowerCase()
    const { camera } = model
    const kindHidden = (kind: NodeKind) => model.hidden.includes(kind)
    const pressing = (id: number) => model.presses.some((p) => p.id === id)
    const press = (on: string | null) => (p: Html.PointerPayload) =>
      p.button === 0 ? BoardMessage.PressedBoard({ pointerId: p.pointerId, x: p.x, y: p.y, on }) : undefined
    const moved = (p: Html.PointerPayload) =>
      pressing(p.pointerId) ? BoardMessage.MovedPointer({ pointerId: p.pointerId, x: p.x, y: p.y }) : undefined
    const released = (p: Html.PointerPayload) =>
      pressing(p.pointerId) ? BoardMessage.ReleasedPointer({ pointerId: p.pointerId, x: p.x, y: p.y }) : undefined
    const cancelled = (p: Html.PointerPayload) =>
      pressing(p.pointerId) ? BoardMessage.CancelledPointer({ pointerId: p.pointerId }) : undefined

    return h.div.class("app").children(
      h.div
        .class("viewport", model.presses.length > 0 && "dragging")
        .attr("aria-label", "Domain wall. Drag to pan, Ctrl or ⌘ and scroll to zoom.")
        .style({
          backgroundPosition: `${camera.x}px ${camera.y}px`,
          backgroundSize: `${24 * camera.k}px ${24 * camera.k}px`
        })
        .on("pointerdown", press(null), { capturePointer: true })
        .on("pointermove", moved)
        .on("pointerup", released)
        .on("pointercancel", cancelled)
        .onMount(
          WatchViewport().pipe(
            Mount.map((input) =>
              input._tag === "Wheel"
                ? BoardMessage.Wheeled({ dx: input.dx, dy: input.dy, x: input.x, y: input.y, zoom: input.zoom })
                : BoardMessage.ResizedViewport({ width: input.width, height: input.height })
            )
          )
        )
        .children(
          h.div
            .class("world", model.wiring && "wired")
            .style({
              width: `${layout.width}px`,
              height: `${layout.height}px`,
              transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})`
            })
            .children(
              layout.lanes.map((lane) =>
                h.div
                  .key(`lane:${lane.name}`)
                  .class("lane")
                  .style({ top: `${lane.y}px`, height: `${lane.h}px` })
              ),
              h.svg
                .class("wires")
                .attrs({ width: String(layout.width), height: String(layout.height), "aria-hidden": "true" })
                .children(
                  h.defs(
                    h.marker
                      .attrs({
                        id: "arrow",
                        viewBox: "0 0 10 10",
                        refX: "9",
                        refY: "5",
                        markerWidth: "7",
                        markerHeight: "7",
                        orient: "auto-start-reverse"
                      })
                      .children(h.path.attrs({ d: "M0 0L10 5L0 10z", fill: "currentColor" }))
                  ),
                  layout.wires.map((w, i) => {
                    const from = layout.byId.get(w.from)!
                    const to = layout.byId.get(w.to)!
                    const hidden = !visible(w) || kindHidden(from.kind) || kindHidden(to.kind)
                    const on = lit !== null && lit.has(w.from) && lit.has(w.to)
                    return h.path.key(`w${i}`).attrs({
                      d: w.path,
                      class: [w.kind, originClass(w), hidden && "hidden", lit !== null && (on ? "hot" : "dim")]
                        .filter(Boolean)
                        .join(" "),
                      "marker-end": "url(#arrow)"
                    })
                  }),
                  layout.wires.map((w, i) =>
                    w.label && visible(w)
                      ? h.svgText
                          .key(`l${i}`)
                          .attrs({
                            x: String(w.label.x),
                            y: String(w.label.y),
                            "text-anchor": "middle",
                            class: lit !== null && !(lit.has(w.from) && lit.has(w.to)) ? "dim" : ""
                          })
                          .children(w.label.text)
                      : null
                  )
                ),
              layout.stickies.map((s) =>
                h.button
                  .key(s.id)
                  .class(
                    "sticky",
                    s.kind,
                    s.small && "small",
                    s.tag && "tag",
                    (kindHidden(s.kind) || (s.tag && kindHidden("rejection"))) && "off",
                    lit !== null && !lit.has(s.id) && "dim",
                    model.selected === s.id && "selected",
                    now.has(s.id) && "now",
                    q !== "" && !s.tag && s.label.toLowerCase().includes(q) && "match"
                  )
                  .attr("aria-label", `${s.kind} ${s.label}`)
                  .style({
                    left: `${s.x}px`,
                    top: `${s.y}px`,
                    width: s.tag ? `${s.w}px` : undefined,
                    transform: s.rotate !== 0 ? `rotate(${s.rotate}deg)` : undefined
                  })
                  // A sticky reports its own press, so a short one selects it and a long one pans.
                  .on("pointerdown", press(s.id), { capturePointer: true })
                  .on("pointermove", moved)
                  .on("pointerup", released)
                  .on("pointercancel", cancelled)
                  // A click from the keyboard has no pointer.
                  .on("click", ({ pointerType }) =>
                    pointerType === "" ? BoardMessage.ClickedSticky({ id: s.id }) : undefined
                  )
                  .children(
                    h.span(softBreaks(s.label)),
                    s.tag ? null : h.small(s.subtitle),
                    s.actors.length > 0
                      ? h.span.class("actor", kindHidden("api") && "off").children(s.actors.join(" · "))
                      : null
                  )
              )
            )
        ),
      h.div
        .class("lane-labels")
        .attr("aria-hidden", "true")
        .children(
          layout.lanes.map((lane) =>
            lane.h * camera.k > 60
              ? h.b
                  .key(lane.name)
                  .style({ top: `${camera.y + (lane.y + lane.h / 2) * camera.k}px` })
                  .children(lane.name)
              : null
          )
        ),
      h.nav
        .class("float", "toolbar")
        .attr("aria-label", "Board")
        .children(
          h.h1(graph.model, h.small(`${layout.stickies.length} stickies · ${graph.edges.length} arrows`)),
          h.form
            .attr("role", "search")
            .on("submit", BoardMessage.SubmittedSearch())
            .children(
              h.input
                .ref(SearchInput)
                .attrs({ type: "search", placeholder: "Find a sticky  ( / )", "aria-label": "Find a sticky" })
                .value(model.query)
                .on("input", ({ value }) => BoardMessage.UpdatedQuery({ query: value }))
            ),
          h.div
            .class("legend")
            .attr("role", "group")
            .attr("aria-label", "Show kinds")
            .children(
              LEGEND.filter(([kind]) => kind === "aggregate" || graph.nodes.some((n) => n.kind === kind)).map(
                ([kind, label]) =>
                  Toggle(h, {
                    props: { pressed: !kindHidden(kind) },
                    onToggle: ({ pressed }) => BoardMessage.ToggledKind({ kind, pressed })
                  })
                    .key(`kind:${kind}`)
                    .class("chip", kind)
                    .children(h.i, label)
              )
            ),
          Toggle(h, {
            props: { pressed: model.wiring },
            onToggle: ({ pressed }) => BoardMessage.ToggledWiring({ pressed })
          })
            .class("btn")
            .attr("title", "Arrows into views, projections and streams")
            .children("Read-model wiring"),
          (["source", "explore"] as const).map((origin) =>
            graph.edges.some((e) => e.origins.includes(origin))
              ? Toggle(h, {
                  props: { pressed: model.origins.includes(origin) },
                  onToggle: ({ pressed }) => BoardMessage.ToggledOrigin({ origin, pressed })
                })
                  .key(`origin:${origin}`)
                  .class("btn")
                  .attr(
                    "title",
                    origin === "source" ? "Arrows read from toLayer handlers" : "Arrows seen by Alchemy's Explore"
                  )
                  .children(origin === "source" ? "Source" : "Explore")
              : null
          ),
          h.button
            .class("btn")
            .attr("aria-expanded", model.panel === "stories" || model.panel === "story" ? "true" : "false")
            .on("click", BoardMessage.ClickedStories())
            .children(`Stories (${graph.stories.length})`)
        ),
      h.div
        .class("float", "zoom")
        .children(
          h.button.class("btn").attr("aria-label", "Zoom out").on("click", BoardMessage.ClickedZoomOut()).children("−"),
          h.span(`${Math.round(camera.k * 100)}%`),
          h.button.class("btn").attr("aria-label", "Zoom in").on("click", BoardMessage.ClickedZoomIn()).children("+"),
          h.button.class("btn").attr("title", "Fit (0)").on("click", BoardMessage.ClickedFit()).children("Fit")
        ),
      h.div
        .class("float", "help")
        .children("Drag to pan · Ctrl/⌘ + scroll or pinch to zoom · click a sticky for details · Esc to close"),
      Panel(h, { model, graph, layout, root: h.props.root, editorLinks: h.props.editorLinks, steps })
    )
  }
})

const originClass = (w: Wire) => {
  const origins = w.edge?.origins ?? ["declared"]
  if (origins.includes("declared")) return ""
  if (origins.includes("source") && origins.includes("explore")) return "found-both"
  return origins.includes("explore") ? "found-explore" : "found-source"
}

/** Zero-width spaces between words of a CamelCase name, so a narrow sticky wraps it there. */
const softBreaks = (label: string) => label.replace(/([a-z0-9])([A-Z])/g, "$1\u200b$2")

const zoomed = (model: BoardModel, factor: number) => {
  const viewport = model.viewport ?? { width: 1200, height: 800 }
  return { target: null, camera: Camera.zoomAt(model.camera, factor, viewport.width / 2, viewport.height / 2) }
}

const fitted = (model: BoardModel, layout: Layout) =>
  model.viewport === null ? {} : { target: null, camera: Camera.fit(layout, model.viewport) }

/** Move a story to step `to` (clamped) and ease the camera to what that step lights. */
export const stepped = (model: BoardModel, graph: Graph, index: number, to: number) => {
  const story = graph.stories[index]
  if (!story) return {}
  const layout = layoutOf(graph)
  const steps = storySteps(layout, story)
  const step = Math.max(0, Math.min(steps.length - 1, to))
  const first = steps[step]?.[0]
  const sticky = first === undefined ? undefined : layout.byId.get(first)
  return {
    story: { index, step },
    panel: "story" as const,
    selected: null,
    target: sticky && model.viewport ? Camera.centerOn(model.camera, sticky, model.viewport, true) : model.target
  }
}
