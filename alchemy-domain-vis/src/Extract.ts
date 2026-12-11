/**
 * Read a `Domain.Model` class at runtime into a {@link Graph}.
 *
 * Everything here is what the model declares: no source is read and nothing
 * runs. Alchemy's classes carry their definitions as static members
 * (`aggregateName`, `definition`, `events`, `rejects`, …), so this walks them
 * structurally rather than importing Alchemy's types, which keeps it working
 * across Alchemy's betas.
 */
import { addEdge, addNode, empty, type Builder, nodeId, type NodeKind } from "./Graph.ts"

// Alchemy's classes are walked structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Any = any

const list = (x: unknown): Any[] => (x == null ? [] : Array.isArray(x) ? x : [x])

/** The name a Domain class goes by, whatever kind it is. */
export const nameOf = (x: Any): string | undefined => {
  if (x == null) return undefined
  if (typeof x === "string") return x
  const named =
    x.aggregateName ??
    x.viewName ??
    x.decisionName ??
    x.policyName ??
    x.sagaName ??
    x.projectionName ??
    x.streamName ??
    x.systemName ??
    x.queryName ??
    x.apiName ??
    x.modelName ??
    x.tag
  if (typeof named === "string") return named
  // A source given as its service tag: `alchemy/Domain/Aggregate/Account`.
  if (typeof x.key === "string") return x.key.split("/").pop()
  return undefined
}

/** What kind of source a view, policy or projection reads from. */
const sourceKind = (x: Any): NodeKind | undefined => {
  if (x?.aggregateName || (typeof x?.key === "string" && x.key.includes("/Aggregate/"))) return "aggregate"
  if (x?.viewName || (typeof x?.key === "string" && x.key.includes("/View/"))) return "view"
  return undefined
}

const description = (x: Any): string | undefined => {
  const d = x?.annotations?.description
  return typeof d === "string" ? d : undefined
}

const fieldsOf = (x: Any): string | undefined => {
  const fields = x?.fields ?? x?.schema?.fields
  return fields && typeof fields === "object"
    ? Object.keys(fields)
        .filter((k) => k !== "_tag")
        .join(", ")
    : undefined
}

export interface ExtractOptions {
  /**
   * The model's Apis. Each becomes an actor on the commands it lets callers
   * send; without them, nothing says who sends a command no policy sends.
   */
  readonly apis?: ReadonlyArray<unknown>
}

/** The model as declared: aggregates, commands, events, rejections, decisions, policies, sagas, views, projections, streams. */
export const extract = (model: unknown, options: ExtractOptions = {}): Builder => {
  const M = model as Any
  if (M?.kind !== "Model") throw new Error(`Not a Domain.Model: ${String(nameOf(M) ?? M)}`)
  const graph = empty(M.modelName)
  const defs = M.definitions ?? {}

  /** Which aggregate folds each event. */
  const eventHome = new Map<string, string>()
  for (const agg of list(M.aggregates)) {
    const name = nameOf(agg)!
    const events = list(agg.definition?.events).map((e: Any) => e.tag as string)
    addNode(graph, {
      id: nodeId("aggregate", name),
      kind: "aggregate",
      name,
      aggregate: name,
      description: description(agg),
      details: {
        events: events.join(", "),
        ...(agg.definition?.invariants ? { invariants: Object.keys(agg.definition.invariants).join(", ") } : {})
      }
    })
    for (const e of list(agg.definition?.events)) if (!eventHome.has(e.tag)) eventHome.set(e.tag, name)
  }

  const addEvent = (e: Any, home?: string) => {
    const name = nameOf(e)!
    const fields = fieldsOf(e)
    addNode(graph, {
      id: nodeId("event", name),
      kind: "event",
      name,
      aggregate: eventHome.get(name) ?? home,
      description: description(e),
      ...(fields ? { details: { fields } } : {})
    })
    return nodeId("event", name)
  }

  const addCommand = (cmd: Any, handler: string, handlerKind: "aggregate" | "decision", home: string) => {
    const name = cmd.tag as string
    const fields = fieldsOf(cmd)
    addNode(graph, {
      id: nodeId("command", name),
      kind: "command",
      name,
      aggregate: home,
      description: description(cmd),
      details: { [handlerKind]: handler, ...(fields ? { input: fields } : {}) }
    })
    const cmdId = nodeId("command", name)
    addEdge(graph, nodeId(handlerKind, handler), cmdId, "handles", "declared")
    for (const e of list(cmd.events)) addEdge(graph, cmdId, addEvent(e, home), "records", "declared")
    for (const r of list(cmd.rejects)) {
      const rid = nodeId("rejection", r.tag)
      addNode(graph, { id: rid, kind: "rejection", name: r.tag, description: description(r) })
      addEdge(graph, cmdId, rid, "rejects", "declared")
    }
  }

  for (const agg of list(M.aggregates)) {
    const name = nameOf(agg)!
    for (const cmd of list(agg.definition?.commands)) addCommand(cmd, name, "aggregate", name)
  }

  for (const dec of list(M.decisions ?? defs.decisions)) {
    const name = nameOf(dec) ?? dec.command?.tag
    const reads = Object.entries(dec.definition?.reads ?? {}).map(([k, v]) => `${k}: ${nameOf(v)}`)
    const home = nameOf(Object.values(dec.definition?.reads ?? {})[0]) ?? ""
    addNode(graph, {
      id: nodeId("decision", name),
      kind: "decision",
      name,
      aggregate: home,
      description: description(dec),
      details: { reads: reads.join(", ") }
    })
    addCommand(dec.command, name, "decision", home)
  }

  /** A view-like reader: its sources, and the events and views it folds. */
  const reads = (id: string, def: Any) => {
    const sources = list(def?.from)
    const handled = [
      ...Object.keys(def?.evolve ?? {}),
      ...Object.keys(def?.emit ?? {}),
      ...list(def?.on).map((e: Any) => nameOf(e))
    ]
    for (const key of new Set(handled)) {
      if (!key) continue
      const fromView = sources.find((s) => sourceKind(s) === "view" && nameOf(s) === key)
      if (fromView) addEdge(graph, nodeId("view", key), id, "feeds", "declared")
      else addEdge(graph, addEvent({ tag: key }), id, "feeds", "declared")
    }
    return sources
  }

  const viewsDone = new Set<string>()
  for (const view of list(defs.views ?? M.views)) {
    const name = nameOf(view)!
    if (viewsDone.has(name)) continue
    viewsDone.add(name)
    const id = nodeId("view", name)
    addNode(graph, {
      id,
      kind: "view",
      name,
      description: description(view),
      details: {
        from: list(view.definition?.from).map(nameOf).join(", "),
        key: nameOf(view.definition?.key) ?? ""
      }
    })
    reads(id, view.definition)
    for (const e of list(view.definition?.events)) {
      const eid = nodeId("event", e.tag)
      addNode(graph, {
        id: eid,
        kind: "event",
        name: e.tag,
        description: description(e),
        details: { "emitted by": name }
      })
      addEdge(graph, id, eid, "emits", "declared")
    }
  }

  for (const p of list(defs.projections)) {
    const name = nameOf(p)!
    const id = nodeId("projection", name)
    addNode(graph, {
      id,
      kind: "projection",
      name,
      description: description(p),
      details: { from: list(p.definition?.from).map(nameOf).join(", ") }
    })
    reads(id, p.definition)
    for (const s of list(p.definition?.writes)) addEdge(graph, id, nodeId("stream", nameOf(s)!), "feeds", "declared")
  }

  for (const s of list(defs.streams ?? M.streams)) {
    const name = nameOf(s)!
    const id = nodeId("stream", name)
    addNode(graph, { id, kind: "stream", name, description: description(s) })
    reads(id, s.definition)
  }

  for (const p of list(defs.policies)) {
    const name = nameOf(p)!
    const id = nodeId("policy", name)
    const from = list(p.definition?.from)
    addNode(graph, {
      id,
      kind: "policy",
      name,
      description: description(p),
      details: {
        from: from.map(nameOf).join(", "),
        ...(p.definition?.key ? { key: nameOf(p.definition.key) ?? "" } : {})
      }
    })
    for (const e of list(p.definition?.on)) addEdge(graph, addEvent(e), id, "triggers", "declared")
  }

  for (const s of list(M.sagas)) {
    const name = nameOf(s)!
    const id = nodeId("saga", name)
    addNode(graph, {
      id,
      kind: "saga",
      name,
      description: description(s),
      details: { input: Object.keys(s.definition?.input ?? {}).join(", ") }
    })
    for (const r of list(s.definition?.rejects)) {
      const rid = nodeId("rejection", r.tag)
      addNode(graph, { id: rid, kind: "rejection", name: r.tag, description: description(r) })
      addEdge(graph, id, rid, "rejects", "declared")
    }
  }

  for (const api of options.apis ?? []) {
    const A = api as Any
    const name = nameOf(A)
    if (!name) continue
    const id = nodeId("api", name)
    addNode(graph, { id, kind: "api", name, description: description(A) })
    for (const c of list(A.commands)) {
      const cid = nodeId("command", c.tag)
      if (graph.nodes.some((n) => n.id === cid)) addEdge(graph, id, cid, "exposes", "declared")
    }
  }

  // An external system is only known once a strategy finds a call to it;
  // until then the declared graph has none.
  return graph
}

/** Add an external system node, from a class the strategies found. */
export const addExternal = (graph: Builder, system: Any | string): string => {
  const name = nameOf(system)!
  const ops = typeof system === "object" && system?.ops ? Object.keys(system.ops).join(", ") : undefined
  addNode(graph, {
    id: nodeId("external", name),
    kind: "external",
    name,
    ...(ops ? { details: { operations: ops } } : {})
  })
  return nodeId("external", name)
}
