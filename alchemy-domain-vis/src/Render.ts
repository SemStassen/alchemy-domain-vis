/**
 * Turn a graph into one self-contained HTML page: the Effect UI board's
 * script and CSS are inlined, the graph is embedded as JSON. Open it from
 * disk, commit it, or serve it; it loads nothing but an optional web font.
 *
 * @module
 */
import * as fs from "node:fs"

import type { Graph } from "./Graph.ts"

/** The first of `candidates` (relative to this module) that exists, read. */
const asset = (candidates: ReadonlyArray<string>): string => {
  for (const rel of candidates) {
    const url = new URL(rel, import.meta.url)
    if (fs.existsSync(url)) return fs.readFileSync(url, "utf8")
  }
  throw new Error(
    `alchemy-domain-vis: the board bundle is missing (looked for ${candidates.join(", ")}). Run \`pnpm build\` first.`
  )
}

/** JSON that is safe inside `<script type="application/json">`. */
const embed = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c")

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export interface RenderOptions {
  /** Shown paths are made relative to this folder, usually the project root. */
  readonly root?: string | undefined
  /** Link each declaration to `vscode://file/…`, for boards opened locally. @default true */
  readonly editorLinks?: boolean | undefined
}

export const render = (graph: Graph, options: RenderOptions = {}): string => {
  // From src/ when run with tsx, from dist/ once built.
  const script = asset(["../dist/board/board.js", "./board/board.js"])
  const css = asset(["./board/board.css", "../src/board/board.css"])
  const props = { graph, root: options.root ?? null, editorLinks: options.editorLinks ?? true }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(graph.model)} · domain wall</title>
<meta name="generator" content="alchemy-domain-vis">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Kalam:wght@400;700&family=Inter:wght@400;500;600;700&display=swap">
<style>${css}</style>
</head>
<body>
<div id="board"></div>
<script type="application/json" id="board-props">${embed(props)}</script>
<script>${script.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>
`
}
