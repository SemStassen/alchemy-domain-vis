/**
 * The side panel: a sticky's details, the list of stories, or a story being
 * played. A view function of the Board's Model, so it has no state of its own.
 *
 * @module
 */
import type { Html } from "effect/ui/html"

import type { Edge, Graph, Node, NodeKind } from "../Graph.ts"
import type { Layout } from "./Layout.ts"
import { BoardMessage, type BoardModel } from "./Model.ts"

const KIND_LABEL: Record<NodeKind, string> = {
  command: "Command",
  aggregate: "Aggregate",
  decision: "Decision",
  event: "Event",
  rejection: "Rejection",
  policy: "Policy",
  saga: "Saga",
  view: "View",
  projection: "Projection",
  stream: "Stream",
  query: "Query",
  external: "External system",
  api: "Api"
}

const OUT: Record<Edge["kind"], string> = {
  exposes: "exposes",
  handles: "handles",
  records: "records",
  rejects: "rejects with",
  triggers: "triggers",
  sends: "sends",
  starts: "starts",
  calls: "calls",
  feeds: "feeds",
  emits: "emits"
}

const IN: Record<Edge["kind"], string> = {
  exposes: "exposed by",
  handles: "handled by",
  records: "recorded by",
  rejects: "rejection of",
  triggers: "triggered by",
  sends: "sent by",
  starts: "started by",
  calls: "called by",
  feeds: "fed by",
  emits: "emitted by"
}

export interface PanelOptions {
  readonly model: BoardModel
  readonly graph: Graph
  readonly layout: Layout
  readonly root: string | null
  readonly editorLinks: boolean
  readonly steps: ReadonlyArray<ReadonlyArray<string>>
}

const Swatch = <M>(h: Html.H<M>, kind: NodeKind) => h.i.class("swatch", kind).attr("aria-hidden", "true")

const Link = (h: Html.H<BoardMessage>, verb: string, edge: Edge, other: Node) =>
  h.button
    .key(`${verb}:${other.id}`)
    .class("link")
    .on("click", BoardMessage.ClickedLink({ ref: other.id }))
    .children(
      Swatch(h, other.kind),
      h.span(
        h.em(verb),
        " ",
        other.name,
        edge.label === undefined ? null : h.span.class("muted").children(` (${edge.label})`)
      ),
      edge.origins.includes("declared") ? null : edge.origins.map((o) => h.span.key(o).class("origin", o).children(o))
    )

const Site = (h: Html.H<BoardMessage>, node: Node, root: string | null, editorLinks: boolean) => {
  if (!node.site) return null
  const { file, line } = node.site
  const shown = root !== null && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file
  return h.p
    .class("site")
    .children(
      editorLinks
        ? h.a.attr("href", `vscode://file/${encodeURI(file)}:${line}`).children(`${shown}:${line}`)
        : `${shown}:${line}`
    )
}

const StickyDetails = (h: Html.H<BoardMessage>, options: PanelOptions, id: string) => {
  const sticky = options.layout.byId.get(id)
  const node = sticky && options.graph.nodes.find((n) => n.id === sticky.ref)
  if (!sticky || !node) return []
  const named = (ref: string) => options.graph.nodes.find((n) => n.id === ref)
  const ins = options.graph.edges.flatMap((e) => (e.to === node.id ? [[e, named(e.from)] as const] : []))
  const outs = options.graph.edges.flatMap((e) => (e.from === node.id ? [[e, named(e.to)] as const] : []))
  const details = Object.entries(node.details ?? {}).filter(([, v]) => v !== "")
  const found = [...ins, ...outs].some(([e]) => !e.origins.includes("declared"))
  const handling = sticky.command === undefined ? undefined : named(sticky.command)
  return [
    h.header(
      h.p
        .class("kind")
        .children(Swatch(h, node.kind), KIND_LABEL[node.kind], handling ? ` · handling ${handling.name}` : ""),
      h.h2.attr("id", "panel-title").children(node.name)
    ),
    Site(h, node, options.root, options.editorLinks),
    node.description === undefined ? null : h.p(node.description),
    details.length === 0
      ? null
      : h.section(
          h.h3("Declared"),
          h.dl(details.flatMap(([k, v]) => [h.dt.key(`t:${k}`).children(k), h.dd.key(`d:${k}`).children(v)]))
        ),
    ins.length === 0
      ? null
      : h.section(
          h.h3("Comes from"),
          h.div.class("links").children(ins.map(([e, n]) => (n ? Link(h, IN[e.kind], e, n) : null)))
        ),
    outs.length === 0
      ? null
      : h.section(
          h.h3("Leads to"),
          h.div.class("links").children(outs.map(([e, n]) => (n ? Link(h, OUT[e.kind], e, n) : null)))
        ),
    found
      ? h.p
          .class("note")
          .children(
            "Tags show how an arrow the declarations don't state was found: ",
            h.b("source"),
            " = read from a toLayer handler, ",
            h.b("explore"),
            " = seen while Alchemy's Explore ran command sequences."
          )
      : null
  ]
}

const HowRead = (h: Html.H<BoardMessage>, graph: Graph) =>
  graph.notes.length === 0
    ? null
    : h.section(
        h.h3("How this board was read"),
        graph.notes.map((n, i) => h.p.key(`n${i}`).class("note").children(h.b(n.origin), `: ${n.text}`))
      )

const Stories = (h: Html.H<BoardMessage>, graph: Graph) => [
  h.header(
    h.p.class("kind").children(graph.stories.length > 0 ? "Found by Explore" : "None yet"),
    h.h2.attr("id", "panel-title").children("Stories")
  ),
  graph.stories.length > 0
    ? h.p
        .class("muted")
        .children("Command sequences Alchemy's Explore ran on the model. Step through one to watch it cross the wall.")
    : h.p("Stories come from running Alchemy's Explore over the model: run the CLI with ", h.code("--explore"), "."),
  h.div.class("links").children(
    graph.stories.map((s, index) =>
      h.button
        .key(`s${index}`)
        .class("link")
        .on("click", BoardMessage.ChoseStory({ index }))
        .children(h.span(s.name), h.span.class("origin").children(`${s.steps.length} steps`))
    )
  ),
  HowRead(h, graph)
]

const Playing = (h: Html.H<BoardMessage>, graph: Graph, story: { readonly index: number; readonly step: number }) => {
  const s = graph.stories[story.index]
  if (!s) return []
  return [
    h.header(
      h.p.class("kind").children(`Story · step ${story.step + 1} of ${s.steps.length}`),
      h.h2.attr("id", "panel-title").children(s.name)
    ),
    h.div.class("row").children(
      h.button
        .class("btn")
        .attr("aria-label", "Previous step")
        .disabled(story.step === 0)
        .on("click", BoardMessage.SteppedStory({ step: story.step - 1 }))
        .children("←"),
      h.button
        .class("btn")
        .attr("aria-label", "Next step")
        .disabled(story.step === s.steps.length - 1)
        .on("click", BoardMessage.SteppedStory({ step: story.step + 1 }))
        .children("→"),
      h.span.class("grow"),
      h.button.class("btn").on("click", BoardMessage.ClickedStories()).children("All stories")
    ),
    h.ol.class("steps").children(
      s.steps.map((step, i) =>
        h.li
          .key(`p${i}`)
          .class(i === story.step && "current", i < story.step && "done")
          .attr("aria-current", i === story.step ? "step" : undefined)
          .on("click", BoardMessage.SteppedStory({ step: i }))
          .children(step.text)
      )
    )
  ]
}

export const Panel = (h: Html.H<BoardMessage>, options: PanelOptions) => {
  const { model, graph } = options
  const open = model.panel !== "closed"
  const body =
    model.panel === "sticky" && model.selected !== null
      ? StickyDetails(h, options, model.selected)
      : model.panel === "stories" || (model.panel === "story" && model.story === null)
        ? Stories(h, graph)
        : model.panel === "story" && model.story !== null
          ? Playing(h, graph, model.story)
          : []
  return h.aside
    .class("panel", open && "open")
    .attrs({ "aria-labelledby": "panel-title", "aria-hidden": open ? undefined : "true" })
    .children(
      h.button
        .class("btn", "close")
        .attr("aria-label", "Close panel")
        .on("click", BoardMessage.ClosedPanel())
        .children("✕"),
      h.div.class("body").children(body)
    )
}
