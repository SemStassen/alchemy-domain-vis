#!/usr/bin/env node
/**
 * alchemy-domain-vis <model.ts> [options]
 *
 * Loads the model file (TypeScript, through tsx), finds its Domain.Model and
 * its Apis, and writes the board as one HTML file.
 */
import { spawn } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

import { register } from "tsx/esm/api"

import { board } from "./index.ts"

const HELP = `alchemy-domain-vis <model-file> [options]

See an Alchemy Domain model as an event storming wall.

Options
  -o, --out <file>      Where to write the board         (default: <Model>.board.html)
      --json <file>     Also write the graph as JSON
  -e, --export <name>   Which exported Domain.Model      (default: the first one)
  -a, --api <file>      A file that exports Apis; repeatable
                        (default: every *.api.ts next to or under the model file)
  -x, --explore         Also run Alchemy's Explore: arrows it sees and playable stories
                        (needs the Apis and @effect/platform-node; takes a while)
      --depth <n>       Caller commands per Explore sequence  (default: 2)
      --no-source       Don't read toLayer handlers
      --no-editor-links Show file paths without vscode:// links (for boards you host)
      --open            Open the board when it's written
  -h, --help
`

// oxlint-disable-next-line typescript/no-explicit-any
type Any = any

const main = async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      json: { type: "string" },
      export: { type: "string", short: "e" },
      api: { type: "string", short: "a", multiple: true },
      explore: { type: "boolean", short: "x" },
      depth: { type: "string" },
      "no-source": { type: "boolean" },
      "no-editor-links": { type: "boolean" },
      open: { type: "boolean" },
      help: { type: "boolean", short: "h" }
    }
  })
  if (values.help || positionals.length !== 1) {
    process.stdout.write(HELP)
    process.exit(values.help ? 0 : 1)
  }
  const file = path.resolve(positionals[0]!)
  if (!fs.existsSync(file)) throw new Error(`No such file: ${file}`)

  // One module graph for everything: Explore matches the model's classes by identity
  // against the files it loads itself, so the model must not be loaded in a namespace of its own.
  register()
  const load = (f: string): Promise<Record<string, Any>> => import(pathToFileURL(f).href)

  const mod = await load(file)
  const models = Object.entries(mod).filter(([, v]) => v?.kind === "Model")
  const picked = values.export
    ? models.find(([k, v]) => k === values.export || v.modelName === values.export)
    : models[0]
  if (!picked) throw new Error(`No exported Domain.Model${values.export ? ` named ${values.export}` : ""} in ${file}`)
  const model = picked[1]

  const nearby = findFiles(path.dirname(file))
  const apiFiles = values.api?.map((f) => path.resolve(f)) ?? nearby.filter((f) => /\.api\.[cm]?tsx?$/.test(f))
  const apis: Any[] = []
  for (const f of apiFiles) {
    for (const v of Object.values(await load(f))) if (typeof v?.apiName === "string" && !apis.includes(v)) apis.push(v)
  }
  // An Api serves one model: keep the ones whose commands this model has.
  const commands = new Set((model.commands ?? []).map((c: Any) => c.tag))
  const ours = apis.filter((a) => (a.commands ?? []).some((c: Any) => commands.has(c.tag)))

  const strategies: Array<"source" | "explore"> = []
  if (!values["no-source"]) strategies.push("source")
  if (values.explore) strategies.push("explore")

  const log = (s: string) => process.stderr.write(s + "\n")
  log(
    `${model.modelName}: ${ours.length ? `apis ${ours.map((a) => a.apiName).join(", ")}` : "no apis found"}; reading with ${strategies.join(" + ") || "declarations only"}${values.explore ? " (Explore can take a minute)" : ""}…`
  )

  const { graph, html } = await board(model, {
    source: file,
    apis: ours,
    // Handlers can live in files the model doesn't import (an `IssueWork.live.ts`), so read the whole folder.
    files: nearby,
    strategies,
    explore: { depth: Number(values.depth ?? 2) },
    root: process.cwd()
  })

  const out = path.resolve(values.out ?? `${model.modelName}.board.html`)
  fs.writeFileSync(out, html)
  if (values.json) fs.writeFileSync(path.resolve(values.json), JSON.stringify(graph, null, 2) + "\n")
  for (const n of graph.notes) log(`  ${n.origin}: ${n.text}`)
  log(
    `Wrote ${path.relative(process.cwd(), out)}: ${graph.nodes.length} nodes, ${graph.edges.length} arrows, ${graph.stories.length} stories.`
  )
  if (values.open) {
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open"
    spawn(cmd, [out], { stdio: "ignore", detached: true, shell: process.platform === "win32" }).unref()
  }
}

/** TypeScript files in a folder and below it, skipping node_modules, tests and declaration files. */
const findFiles = (dir: string): string[] => {
  const found: string[] = []
  const walk = (d: string, depth: number) => {
    if (depth > 6) return
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".") || e.name === "test" || e.name === "dist") continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p, depth + 1)
      else if (/\.[cm]?tsx?$/.test(e.name) && !/\.(d|test|spec)\.[cm]?tsx?$/.test(e.name)) found.push(p)
      if (found.length > 3000) return
    }
  }
  walk(dir, 0)
  return found
}

main().then(
  // Explore leaves the solver's workers running; the board is written, so stop here.
  () => process.exit(0),
  (error) => {
    process.stderr.write(`alchemy-domain-vis: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  }
)
