/**
 * The graph a board is drawn from: plain JSON, so it can be written to a
 * file, diffed in a PR, or drawn by something else entirely.
 *
 * The Schemas are what the board decodes; the mutable `Builder` types are what
 * the strategies fill in on the way there.
 *
 * @module
 */
import { Schema } from "effect"

export const NodeKind = Schema.Literals([
  "aggregate",
  "command",
  "event",
  "rejection",
  "decision",
  "policy",
  "saga",
  "view",
  "projection",
  "stream",
  "query",
  "external",
  "api"
])
export type NodeKind = typeof NodeKind.Type

/**
 * - `exposes`: an api lets callers send a command
 * - `handles`: an aggregate or decision implements a command
 * - `records` / `rejects`: what a command can record, or refuse with
 * - `triggers`: an event triggers a policy
 * - `sends` / `starts` / `calls`: what a policy or saga does
 * - `feeds` / `emits`: what read models fold, and record of their own
 */
export const EdgeKind = Schema.Literals([
  "exposes",
  "handles",
  "records",
  "rejects",
  "triggers",
  "sends",
  "starts",
  "calls",
  "feeds",
  "emits"
])
export type EdgeKind = typeof EdgeKind.Type

/**
 * Where an edge was found.
 * - `declared`: read from the model's definitions at runtime
 * - `source`: read from the code of a `toLayer` handler
 * - `explore`: seen while Alchemy's `Explore` ran command sequences
 */
export const Origin = Schema.Literals(["declared", "source", "explore"])
export type Origin = typeof Origin.Type

export const Site = Schema.Struct({ file: Schema.String, line: Schema.Number })
export type Site = typeof Site.Type

export const Node = Schema.Struct({
  /** `kind:Name`, unique in the graph. */
  id: Schema.String,
  kind: NodeKind,
  name: Schema.String,
  /** The aggregate this lives with, when there is one. */
  aggregate: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  site: Schema.optional(Site),
  /** Small facts for the panel: fields, key, operations. */
  details: Schema.optional(Schema.Record(Schema.String, Schema.String))
})
export type Node = typeof Node.Type

export const Edge = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  kind: EdgeKind,
  /** Every way this edge was found. */
  origins: Schema.Array(Origin),
  /** An external system's operation, a saga step. */
  label: Schema.optional(Schema.String)
})
export type Edge = typeof Edge.Type

export const StoryStep = Schema.Struct({
  /** The nodes that light up together at this step. */
  nodes: Schema.Array(Schema.String),
  text: Schema.String
})
export type StoryStep = typeof StoryStep.Type

export const Story = Schema.Struct({
  name: Schema.String,
  origin: Schema.Literal("explore"),
  steps: Schema.Array(StoryStep)
})
export type Story = typeof Story.Type

export const Note = Schema.Struct({ origin: Origin, text: Schema.String })
export type Note = typeof Note.Type

export const Graph = Schema.Struct({
  model: Schema.String,
  nodes: Schema.Array(Node),
  edges: Schema.Array(Edge),
  stories: Schema.Array(Story),
  /** What each strategy said about itself: what it read, skipped or could not follow. */
  notes: Schema.Array(Note)
})
export type Graph = typeof Graph.Type

type Mutable<T> = { -readonly [K in keyof T]: T[K] extends ReadonlyArray<infer A> ? Array<A> : T[K] }

/** A graph being built: the same shape, writable. */
export interface Builder {
  readonly model: string
  readonly nodes: Array<Mutable<Node>>
  readonly edges: Array<Mutable<Edge>>
  readonly stories: Array<Story>
  readonly notes: Array<Note>
}

export const nodeId = (kind: NodeKind, name: string): string => `${kind}:${name}`

export const empty = (model: string): Builder => ({ model, nodes: [], edges: [], stories: [], notes: [] })

/** Add a node once; later calls fill in what the first one lacked. */
export const addNode = (graph: Builder, node: Node): Mutable<Node> => {
  const found = graph.nodes.find((n) => n.id === node.id)
  if (!found) {
    const added: Mutable<Node> = { ...node }
    graph.nodes.push(added)
    return added
  }
  if (found.aggregate === undefined && node.aggregate !== undefined) found.aggregate = node.aggregate
  if (found.description === undefined && node.description !== undefined) found.description = node.description
  if (found.site === undefined && node.site !== undefined) found.site = node.site
  if (node.details) found.details = { ...node.details, ...found.details }
  return found
}

/** Add an edge once per (from, to, kind); merges origins and keeps the first label. */
export const addEdge = (
  graph: Builder,
  from: string,
  to: string,
  kind: EdgeKind,
  origin: Origin,
  label?: string
): void => {
  const found = graph.edges.find((e) => e.from === from && e.to === to && e.kind === kind)
  if (found) {
    if (!found.origins.includes(origin)) found.origins.push(origin)
    if (found.label === undefined && label !== undefined) found.label = label
    return
  }
  graph.edges.push({ from, to, kind, origins: [origin], ...(label === undefined ? {} : { label }) })
}

export const has = (graph: Builder, id: string): boolean => graph.nodes.some((n) => n.id === id)
