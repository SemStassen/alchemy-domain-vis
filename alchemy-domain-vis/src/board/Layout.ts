/**
 * Where every sticky goes. A pure function of the graph, memoized per graph,
 * so the component can call it from `update` and `view` alike.
 *
 * - Each aggregate gets a lane; read models share one at the bottom.
 * - An aggregate (or decision) note is repeated beside each command it
 *   handles, as on a workshop wall, with the command's rejections hanging
 *   under it as small red tags.
 * - Columns are the longest path through the flow, with cycles broken; a
 *   command callers send is placed after the event that creates its
 *   aggregate.
 * - Each note sits level with what leads into it when it can.
 *
 * @module
 */
import type { Edge, Graph, Node, NodeKind, Story } from "../Graph.ts"

export const READ_MODELS = "Read models"

export interface Sticky {
  /** Unique on the board. A repeated note gets `h:<command>`, `<rejection>@<owner>`, `<external>@<caller>`. */
  readonly id: string
  /** The graph node it shows. */
  readonly ref: string
  readonly kind: NodeKind
  readonly label: string
  readonly subtitle: string
  readonly lane: string
  readonly small: boolean
  /** A rejection tag hanging under its aggregate. */
  readonly tag: boolean
  readonly actors: ReadonlyArray<string>
  /** For a repeated aggregate: the command it handles. */
  readonly command: string | undefined
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly rotate: number
}

export type WireClass = "flow" | "read" | "back"

export interface Wire {
  readonly from: string
  readonly to: string
  readonly edge: Edge | undefined
  readonly kind: WireClass
  readonly path: string
  readonly label: { readonly text: string; readonly x: number; readonly y: number } | undefined
}

export interface Lane {
  readonly name: string
  readonly y: number
  readonly h: number
}

export interface Layout {
  readonly stickies: ReadonlyArray<Sticky>
  readonly byId: ReadonlyMap<string, Sticky>
  readonly wires: ReadonlyArray<Wire>
  readonly lanes: ReadonlyArray<Lane>
  readonly width: number
  readonly height: number
}

export const NOTE = { w: 132, h: 100 } as const
export const SMALL = { w: 112, h: 54 } as const
const TAG_H = 24
const COLUMN = 162
const PAD = 30
const GAP = 16

const ORDER: Record<NodeKind, number> = {
  api: 0,
  command: 0,
  aggregate: 1,
  decision: 1,
  rejection: 2,
  event: 3,
  policy: 4,
  saga: 4,
  external: 5,
  view: 6,
  projection: 6,
  stream: 6,
  query: 6
}

interface Draft {
  id: string
  ref: string
  kind: NodeKind
  label: string
  lane: string
  small: boolean
  tag: boolean
  actors: Array<string>
  command: string | undefined
  owner: string | undefined
  tags: Array<Draft>
  col: number
  dy: number
  x: number
  y: number
  w: number
  h: number
}

interface DraftWire {
  from: string
  to: string
  edge: Edge | undefined
  kind: "flow" | "read" | "tag" | "virtual"
  back: boolean
}

const cache = new WeakMap<Graph, Layout>()

export const layoutOf = (graph: Graph): Layout => {
  const hit = cache.get(graph)
  if (hit) return hit
  const made = build(graph)
  cache.set(graph, made)
  return made
}

const build = (graph: Graph): Layout => {
  const node = new Map<string, Node>(graph.nodes.map((n) => [n.id, n]))
  const into = (id: string, kind?: Edge["kind"]) => graph.edges.filter((e) => e.to === id && (!kind || e.kind === kind))
  const outOf = (id: string, kind?: Edge["kind"]) =>
    graph.edges.filter((e) => e.from === id && (!kind || e.kind === kind))
  const aggregates = graph.nodes.filter((n) => n.kind === "aggregate").map((n) => n.name)
  const lanes = [...aggregates, READ_MODELS]

  const drafts = new Map<string, Draft>()
  const draft = (id: string, d: Partial<Draft> & Pick<Draft, "ref" | "kind" | "label">): Draft => {
    const found = drafts.get(id)
    if (found) return found
    const made: Draft = {
      id,
      lane: READ_MODELS,
      small: false,
      tag: false,
      actors: [],
      command: undefined,
      owner: undefined,
      tags: [],
      col: 0,
      dy: 0,
      x: 0,
      y: 0,
      w: NOTE.w,
      h: NOTE.h,
      ...d
    }
    drafts.set(id, made)
    return made
  }
  const wires: Array<DraftWire> = []
  const wire = (from: string, to: string, kind: DraftWire["kind"], edge?: Edge) => {
    if (drafts.has(from) && drafts.has(to)) wires.push({ from, to, kind, edge, back: false })
  }

  for (const c of graph.nodes) {
    if (c.kind !== "command") continue
    const lane = c.aggregate ?? READ_MODELS
    draft(c.id, {
      ref: c.id,
      kind: "command",
      label: c.name,
      lane,
      actors: into(c.id, "exposes").map((e) => (node.get(e.from)?.name ?? e.from).replace(/Api$/, ""))
    })
    const handles = into(c.id, "handles")[0]
    const handler = handles && node.get(handles.from)
    if (handles && handler) {
      draft(`h:${c.name}`, { ref: handler.id, kind: handler.kind, label: handler.name, lane, command: c.id })
      wire(c.id, `h:${c.name}`, "flow", handles)
    }
  }
  for (const e of graph.nodes) {
    if (e.kind !== "event") continue
    const emitted = into(e.id, "emits").length > 0
    const producer = into(e.id, "records")[0]
    const home = e.aggregate ?? (producer && node.get(producer.from)?.aggregate)
    draft(e.id, {
      ref: e.id,
      kind: "event",
      label: e.name,
      lane: emitted ? READ_MODELS : (home ?? READ_MODELS),
      small: emitted
    })
  }
  for (const n of graph.nodes) {
    if (
      n.kind === "view" ||
      n.kind === "projection" ||
      n.kind === "stream" ||
      n.kind === "query" ||
      n.kind === "saga" ||
      n.kind === "policy"
    )
      draft(n.id, { ref: n.id, kind: n.kind, label: n.name })
  }
  for (const e of graph.edges) {
    switch (e.kind) {
      case "records":
        wire(`h:${node.get(e.from)?.name}`, e.to, "flow", e)
        break
      case "rejects": {
        const owner = node.get(e.from)
        if (!owner) break
        const from = owner.kind === "command" ? `h:${owner.name}` : owner.id
        const parent = drafts.get(from)
        if (!parent) break
        const id = `${e.to}@${e.from}`
        const tag = draft(id, {
          ref: e.to,
          kind: "rejection",
          label: node.get(e.to)?.name ?? e.to,
          small: true,
          tag: true,
          owner: from
        })
        parent.tags.push(tag)
        wire(from, id, "tag", e)
        break
      }
      case "triggers":
      case "sends":
      case "starts":
        wire(e.from, e.to, "flow", e)
        break
      case "calls": {
        const id = `${e.to}@${e.from}`
        draft(id, { ref: e.to, kind: "external", label: node.get(e.to)?.name ?? e.to, owner: e.from })
        wire(e.from, id, "flow", e)
        break
      }
      case "feeds":
      case "emits":
        wire(e.from, e.to, "read", e)
        break
      default:
        break
    }
  }

  // What reacts lives where it acts: a saga where its first command goes,
  // a policy where it sends or starts, or else where it's triggered.
  const laneOf = (id: string | undefined) => (id === undefined ? undefined : drafts.get(id)?.lane)
  for (const d of drafts.values()) if (d.kind === "saga") d.lane = laneOf(outOf(d.ref, "sends")[0]?.to) ?? READ_MODELS
  for (const d of drafts.values()) {
    if (d.kind !== "policy") continue
    const acts = outOf(d.ref).find((e) => e.kind === "sends" || e.kind === "starts")
    d.lane = laneOf(acts?.to) ?? laneOf(into(d.ref, "triggers")[0]?.from) ?? READ_MODELS
  }
  for (const d of drafts.values())
    if (d.owner !== undefined && d.kind === "external") d.lane = laneOf(d.owner) ?? READ_MODELS
  for (const d of drafts.values()) if (!lanes.includes(d.lane)) d.lane = READ_MODELS

  // A command callers send comes after the event that creates its aggregate.
  const flow: Array<DraftWire> = [...wires]
  for (const lane of aggregates) {
    const first = node.get(`aggregate:${lane}`)?.details?.["events"]?.split(", ")[0]
    const creator = first ? into(`event:${first}`, "records")[0]?.from : undefined
    if (!first || !creator) continue
    for (const d of drafts.values()) {
      if (d.kind !== "command" || d.lane !== lane || d.id === creator) continue
      if (wires.some((w) => w.to === d.id)) continue
      flow.push({ from: `event:${first}`, to: d.id, kind: "virtual", edge: undefined, back: false })
    }
  }

  // Break cycles: a wire back into the path being walked doesn't push columns.
  const adjacent = new Map<string, Array<DraftWire>>()
  for (const w of flow) adjacent.set(w.from, [...(adjacent.get(w.from) ?? []), w])
  const state = new Map<string, 1 | 2>()
  const walk = (start: string) => {
    const stack: Array<[string, number]> = [[start, 0]]
    state.set(start, 1)
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!
      const out = adjacent.get(top[0]) ?? []
      if (top[1] >= out.length) {
        state.set(top[0], 2)
        stack.pop()
        continue
      }
      const w = out[top[1]++]!
      if (state.get(w.to) === 1) w.back = true
      else if (!state.has(w.to)) {
        state.set(w.to, 1)
        stack.push([w.to, 0])
      }
    }
  }
  const roots = [...drafts.keys()].filter((id) => !flow.some((w) => w.to === id))
  for (const id of [...roots, ...drafts.keys()]) if (!state.has(id)) walk(id)

  for (let pass = 0, changed = true; changed && pass < 400; pass++) {
    changed = false
    for (const w of flow) {
      if (w.back) continue
      const from = drafts.get(w.from)!
      const to = drafts.get(w.to)!
      const col = from.col + (w.kind === "tag" ? 0 : 1)
      if (col > to.col) {
        to.col = col
        changed = true
      }
    }
  }

  // Place: each note level with what leads into it, tags hanging under their owner.
  const leadsInto = new Map<string, Array<string>>()
  for (const w of flow) if (!w.back && w.kind !== "tag") leadsInto.set(w.to, [...(leadsInto.get(w.to) ?? []), w.from])
  const placed = [...drafts.values()].filter((d) => !d.tag)
  /** Taken rows per lane and column: [top, bottom) intervals. */
  const taken = new Map<string, Array<readonly [number, number]>>()
  const bottom = new Map<string, number>(lanes.map((l) => [l, 100]))
  const done = new Set<string>()
  const tall = (x: Draft) => x.h + (x.tags.length > 0 ? 6 + x.tags.length * (TAG_H + 3) : 0)
  const anchor = (d: Draft) => {
    const before = (leadsInto.get(d.id) ?? [])
      .map((id) => drafts.get(id)!)
      .filter((p) => p.lane === d.lane && done.has(p.id))
    return before.length > 0 ? Math.min(...before.map((p) => p.dy)) : undefined
  }
  /** The first row at or below `want` where `[y, y + size)` is free. */
  const fitAt = (key: string, want: number, size: number) => {
    const rows = [...(taken.get(key) ?? [])].sort((a, b) => a[0] - b[0])
    let y = want
    for (const [top, end] of rows) if (y < end + GAP && y + size + GAP > top) y = Math.max(y, end + GAP)
    return y
  }
  // Column by column. Notes level with what leads into them go first, at that row;
  // the rest fill the gaps, so a command's aggregate stays beside it.
  const columnOrder = [...new Set(placed.map((d) => d.col))].sort((a, b) => a - b)
  for (const col of columnOrder) {
    const here = placed.filter((d) => d.col === col)
    for (const d of here) {
      const size = d.small ? SMALL : NOTE
      d.w = size.w
      d.h = size.h
    }
    const order = here
      .map((d) => ({ d, want: anchor(d) }))
      .sort(
        (a, b) =>
          (a.want === undefined ? 1 : 0) - (b.want === undefined ? 1 : 0) ||
          (a.want ?? 0) - (b.want ?? 0) ||
          ORDER[a.d.kind] - ORDER[b.d.kind] ||
          a.d.label.localeCompare(b.d.label)
      )
    for (const { d, want } of order) {
      // A command keeps room for its aggregate and the rejections under it, so the two stay level.
      const handler = d.kind === "command" ? drafts.get(`h:${d.label}`) : undefined
      const full = Math.max(
        tall(d),
        handler ? NOTE.h + (handler.tags.length > 0 ? 6 + handler.tags.length * (TAG_H + 3) : 0) : 0
      )
      const key = `${d.lane}|${d.col}`
      d.dy = fitAt(key, want ?? 0, full)
      taken.set(key, [...(taken.get(key) ?? []), [d.dy, d.dy + full]])
      bottom.set(d.lane, Math.max(bottom.get(d.lane)!, d.dy + full))
      done.add(d.id)
    }
  }
  const laneList: Array<Lane> = []
  let y = 0
  for (const name of lanes) {
    const h = bottom.get(name)! + PAD * 2
    laneList.push({ name, y, h })
    y += h
  }
  const laneY = new Map(laneList.map((l) => [l.name, l.y]))
  const columns = Math.max(0, ...[...drafts.values()].map((d) => d.col)) + 1
  for (const d of placed) {
    d.x = d.col * COLUMN + (COLUMN - d.w) / 2
    d.y = laneY.get(d.lane)! + PAD + d.dy
    d.tags.forEach((t, i) => {
      t.lane = d.lane
      t.w = d.w - 8
      t.h = TAG_H
      t.x = d.x + 4
      t.y = d.y + d.h + 6 + i * (TAG_H + 3)
      t.col = d.col
    })
  }

  const subtitle = (d: Draft): string => {
    switch (d.kind) {
      case "command":
        return d.actors.length > 0
          ? `by ${d.actors.join(", ")}`
          : into(d.ref, "sends").length > 0
            ? "sent by a reaction"
            : ""
      case "event":
        return into(d.ref, "emits").length > 0 ? "emitted by a view" : ""
      case "policy":
        return "whenever…"
      case "rejection":
        return ""
      case "external":
        return "external system"
      default:
        return d.kind
    }
  }

  const stickies: Array<Sticky> = [...drafts.values()].map((d) => ({
    id: d.id,
    ref: d.ref,
    kind: d.kind,
    label: d.label,
    subtitle: subtitle(d),
    lane: d.lane,
    small: d.small,
    tag: d.tag,
    actors: d.actors,
    command: d.command,
    x: d.x,
    y: d.y,
    w: d.w,
    h: d.h,
    rotate: d.tag ? 0 : (((d.label.length * 37 + d.col * 11) % 7) - 3) * 0.45
  }))
  const byId = new Map(stickies.map((s) => [s.id, s]))

  const pathOf = (w: DraftWire): string => {
    const a = byId.get(w.from)!
    const b = byId.get(w.to)!
    if (w.back) {
      const x1 = a.x + a.w / 2
      const x2 = b.x + b.w / 2
      const top = Math.min(a.y, b.y) - 40 - Math.abs(x1 - x2) * 0.08
      return `M${x1} ${a.y}C${x1} ${top},${x2} ${top},${x2} ${b.y - 4}`
    }
    if (b.x <= a.x) {
      return `M${a.x + a.w / 2} ${a.y + a.h}C${a.x + a.w / 2} ${a.y + a.h + 24},${b.x + b.w / 2} ${b.y - 24},${b.x + b.w / 2} ${b.y - 3}`
    }
    const x1 = a.x + a.w
    const y1 = a.y + a.h / 2
    const x2 = b.x - 4
    const y2 = b.y + b.h / 2
    const dx = Math.max(40, (x2 - x1) / 2)
    return `M${x1} ${y1}C${x1 + dx} ${y1},${x2 - dx} ${y2},${x2} ${y2}`
  }

  const drawn: Array<Wire> = wires
    .filter((w) => w.kind !== "tag")
    .map((w) => {
      const a = byId.get(w.from)!
      const b = byId.get(w.to)!
      const label = w.edge?.label
      return {
        from: w.from,
        to: w.to,
        edge: w.edge,
        kind: w.back ? "back" : w.kind === "read" ? "read" : "flow",
        path: pathOf(w),
        label:
          label !== undefined && w.kind !== "read"
            ? { text: label, x: (a.x + a.w + b.x) / 2, y: (a.y + a.h / 2 + b.y + b.h / 2) / 2 - 6 }
            : undefined
      }
    })

  return { stickies, byId, wires: drawn, lanes: laneList, width: columns * COLUMN, height: y }
}

/** The sticky under a point in board coordinates, tags first since they sit on top. */
export const stickyAt = (layout: Layout, x: number, y: number): Sticky | undefined => {
  const inside = (s: Sticky) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h
  return layout.stickies.find((s) => s.tag && inside(s)) ?? layout.stickies.find((s) => !s.tag && inside(s))
}

/** The first sticky that shows a graph node. */
export const stickyOf = (layout: Layout, ref: string): Sticky | undefined =>
  layout.byId.get(ref) ?? layout.stickies.find((s) => s.ref === ref)

/** Everything on the flow path through a sticky, both ways, plus its direct read-model neighbours. */
export const trace = (layout: Layout, id: string, visible: (wire: Wire) => boolean): ReadonlySet<string> => {
  const seen = new Set([id])
  for (const forward of [true, false]) {
    const queue = [id]
    while (queue.length > 0) {
      const at = queue.pop()!
      for (const w of layout.wires) {
        if (w.kind !== "flow" || !visible(w)) continue
        const [from, to] = forward ? [w.from, w.to] : [w.to, w.from]
        if (from === at && !seen.has(to)) {
          seen.add(to)
          queue.push(to)
        }
      }
    }
  }
  for (const w of layout.wires) {
    if (w.kind === "read" && (w.from === id || w.to === id)) {
      seen.add(w.from)
      seen.add(w.to)
    }
  }
  // A sticky's rejection tags go where it goes.
  for (const s of layout.stickies)
    if (s.tag && seen.has(s.id.slice(s.id.indexOf("@") + 1).replace(/^command:/, "h:"))) seen.add(s.id)
  return seen
}

/** The stickies each story step lights: a command brings its aggregate, a rejection is the tag under the last command. */
export const storySteps = (layout: Layout, story: Story): ReadonlyArray<ReadonlyArray<string>> => {
  let lastCommand = ""
  return story.steps.map((step) =>
    step.nodes
      .flatMap((ref) => {
        if (ref.startsWith("command:")) {
          lastCommand = ref
          return [ref, `h:${ref.slice("command:".length)}`]
        }
        if (ref.startsWith("rejection:")) return [`${ref}@${lastCommand}`]
        const s = stickyOf(layout, ref)
        return s ? [s.id] : []
      })
      .filter((id) => layout.byId.has(id))
  )
}
