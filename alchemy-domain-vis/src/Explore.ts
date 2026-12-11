/**
 * The `explore` strategy: run Alchemy's own `Explore.report` on the model and
 * keep what it saw.
 *
 * `Explore` reads the model's code itself and runs every sequence of up to
 * `depth` commands callers can send through the Apis, following the policies
 * and sagas that react. Every step it records names who sent the command
 * (`by`) and which external systems were asked. So the edges this finds are
 * ones that really happen, and each comes with a story that shows it; but it
 * only sees what is reachable within `depth`, and it needs the Apis.
 *
 * It uses public API only (`@alchemy.run/domain/Explore`), loaded lazily, so
 * the `source` strategy works without it.
 */
import { addExternal } from "./Extract.ts"
import { addEdge, type Builder, nodeId, type StoryStep } from "./Graph.ts"

// oxlint-disable-next-line typescript/no-explicit-any
type Any = any

export interface ExploreOptions {
  /** The model's file: `Explore` reads its code from there. */
  readonly source: string
  /** The Apis whose commands callers send. */
  readonly apis: ReadonlyArray<unknown>
  /** Commands callers send per sequence. @default 2 */
  readonly depth?: number
  /** Sequences to run before stopping. @default 100000 */
  readonly budget?: number
}

const tagOf = (x: Any): string | undefined => (typeof x === "string" ? x : x?._tag)

export const explore = async (graph: Builder, model: unknown, options: ExploreOptions): Promise<Any> => {
  const [Explore, NodeServices, Effect] = await Promise.all([
    import("@alchemy.run/domain/Explore"),
    import("@effect/platform-node/NodeServices").catch(() => {
      throw new Error("The explore strategy needs @effect/platform-node: npm i -D @effect/platform-node")
    }),
    import("effect/Effect")
  ])
  const depth = options.depth ?? 2
  const report: Any = await Effect.runPromise(
    (Explore as Any)
      .report(model, {
        source: options.source,
        apis: options.apis,
        depth,
        budget: options.budget ?? 100_000,
        // The board wants what happens, not every way delivery can go wrong.
        faults: { redeliver: false, reorder: false, rerun: false }
      })
      .pipe((Effect as Any).provide((NodeServices as Any).layer))
  )

  const has = (id: string) => graph.nodes.some((n) => n.id === id)
  const actorOf = (by: string) =>
    has(nodeId("policy", by)) ? nodeId("policy", by) : has(nodeId("saga", by)) ? nodeId("saga", by) : undefined

  const stories: Any[] = [
    ...report.outcomes.map((o: Any) => ({ name: `${o.command} → ${o.tag}`, story: o.story })),
    ...report.endings.map((e: Any) => ({ name: `${e.saga} ${e.ending}`, story: e.story }))
  ].filter((s) => s.story && s.story.length > 0)

  const seen = new Set<string>()
  for (const { name, story } of stories) {
    const steps: StoryStep[] = []
    let reacted = false
    for (const step of story as Any[]) {
      const command = tagOf(step.command)
      if (!command) continue
      const cmdId = nodeId("command", command)
      const by = step.by && actorOf(step.by)
      if (by) {
        reacted = true
        addEdge(graph, by, cmdId, "sends", "explore", step.step)
        steps.push({ nodes: [by], text: `${step.by}${step.step ? ` (${step.step})` : ""} sends ${command}` })
      }
      for (const asked of step.asked ?? []) {
        const [system, op] = String(asked.call).split(".")
        const who = asked.by && actorOf(asked.by)
        if (!system || !who) continue
        const ext = addExternal(graph, system)
        addEdge(graph, who, ext, "calls", "explore", op)
      }
      const outcome = step.outcome
      if (outcome?._tag === "Rejected") {
        const tag = tagOf(outcome.rejection)
        steps.push({ nodes: [cmdId], text: `${by ? "" : "A caller sends "}${command}` })
        if (tag) steps.push({ nodes: [nodeId("rejection", tag)], text: `${command} is rejected: ${tag}` })
      } else {
        const events = [...(outcome?.events ?? []), ...(step.recorded ?? []).flatMap((r: Any) => r.events)]
          .map(tagOf)
          .filter((t: string | undefined): t is string => !!t)
        steps.push({ nodes: [cmdId], text: `${by ? "" : "A caller sends "}${command}` })
        const unique = [...new Set(events)]
        if (unique.length) steps.push({ nodes: unique.map((e) => nodeId("event", e)), text: unique.join(", ") })
      }
    }
    const key = steps.map((s) => s.nodes.join("+")).join(">")
    if (seen.has(key) || steps.length < 3 || (!reacted && story.length < 2)) continue
    seen.add(key)
    graph.stories.push({ name, origin: "explore", steps })
  }
  graph.stories.sort((a, b) => b.steps.length - a.steps.length)
  graph.stories.splice(40)

  const followed = [...(report.followed ?? []), ...(report.sagas ?? [])]
  graph.notes.push({
    origin: "explore",
    text:
      `Ran ${report.sequences} sequences, up to ${depth} caller commands deep. ` +
      `Followed: ${followed.join(", ") || "nothing"}.` +
      (report.idle?.length ? ` Never triggered: ${report.idle.join(", ")}.` : "") +
      (report.unstarted?.length ? ` Never started: ${report.unstarted.join(", ")}.` : "") +
      (report.skipped?.length ? ` Skipped (unreadable): ${report.skipped.map((s: Any) => s.policy).join(", ")}.` : "")
  })
  return report
}
