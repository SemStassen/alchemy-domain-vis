/**
 * alchemy-domain-vis: see an Alchemy Domain model as an event storming wall.
 *
 * ```ts
 * import { board } from "alchemy-domain-vis";
 * import { Bank } from "./src/Bank.model.ts";
 *
 * const { html, graph } = await board(Bank, { source: "./src/Bank.model.ts" });
 * ```
 */
import * as path from "node:path"

import { explore, type ExploreOptions } from "./Explore.ts"
import { extract } from "./Extract.ts"
import type { Builder } from "./Graph.ts"
import { render, type RenderOptions } from "./Render.ts"
import { readSource } from "./Source.ts"

export * from "./Graph.ts"
export { extract, nameOf, type ExtractOptions } from "./Extract.ts"
export { readSource, type SourceOptions } from "./Source.ts"
export { explore, type ExploreOptions } from "./Explore.ts"
export { render, type RenderOptions } from "./Render.ts"

export interface BoardOptions extends RenderOptions {
  /**
   * The file the model is declared in. Needed for the `source` and `explore`
   * strategies; without it the board shows only what the model declares.
   */
  readonly source?: string
  /** The model's Apis: actors on the board, and what `explore` sends. */
  readonly apis?: ReadonlyArray<unknown>
  /** More files for the `source` strategy to read, such as the Apis'. */
  readonly files?: ReadonlyArray<string>
  /**
   * How the arrows a model doesn't declare (what policies and sagas send,
   * start and call) are found. Both can run; each arrow remembers which found it.
   * @default ["source"]
   */
  readonly strategies?: ReadonlyArray<"source" | "explore">
  readonly explore?: Omit<ExploreOptions, "source" | "apis">
}

/** Read a model into a graph with the chosen strategies, and render the board. */
export const board = async (
  model: unknown,
  options: BoardOptions = {}
): Promise<{ readonly graph: Builder; readonly html: string }> => {
  const graph = extract(model, { apis: options.apis ?? [] })
  const strategies = options.strategies ?? ["source"]
  if (options.source && strategies.includes("source"))
    readSource(graph, { entry: options.source, extra: options.files ?? [] })
  if (strategies.includes("explore")) {
    if (!options.source) throw new Error("The explore strategy needs the model's source file.")
    if (!options.apis?.length) throw new Error("The explore strategy needs the model's Apis.")
    await explore(graph, model, { source: options.source, apis: options.apis, ...options.explore })
  }
  const root = options.root ?? (options.source ? path.dirname(path.resolve(options.source)) : undefined)
  return { graph, html: render(graph, { ...options, ...(root ? { root } : {}) }) }
}
