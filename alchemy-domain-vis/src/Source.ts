/**
 * The `source` strategy: read the model's TypeScript with oxc-parser.
 *
 * It finds, for every Domain class, where it is declared and its doc
 * comment, and, inside each `toLayer(...)` handler, what the handler does:
 * - `new SomeCommand(...)`  → the policy or saga sends that command
 * - `yield* SomeSaga`       → the policy starts (or signals) that saga
 * - `yield* SomeSystem`     → it calls that external system; `system.op(...)` names the operation
 * - `Activity.make({ name })` around any of these labels the edge with the saga step
 *
 * It's a syntactic reading: it sees every branch, taken or not, and it does
 * not follow helpers defined in other files. See `explore.ts` for the other
 * way round.
 */
import * as fs from "node:fs"
import * as path from "node:path"

import { parseSync } from "oxc-parser"

import { addExternal } from "./Extract.ts"
import { addEdge, type Builder, nodeId, type NodeKind } from "./Graph.ts"

// oxc's ESTree nodes are walked structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Ast = any

const DOMAIN_KINDS: Record<string, NodeKind> = {
  Aggregate: "aggregate",
  Command: "command",
  Event: "event",
  Rejection: "rejection",
  Decision: "decision",
  Policy: "policy",
  Saga: "saga",
  View: "view",
  Projection: "projection",
  Stream: "stream",
  Query: "query",
  ExternalSystem: "external",
  Api: "api"
}

interface ClassInfo {
  readonly className: string
  readonly kind: NodeKind
  /** The name it's declared under (`Domain.Event("MoneyDeposited")`), or for a decision, the command class it decides. */
  readonly declared: string
  readonly file: string
  readonly line: number
  readonly doc?: string
}

export interface SourceOptions {
  /** The file the model is declared in. Its relative imports are followed. */
  readonly entry: string
  /** More files to read, such as the Apis. */
  readonly extra?: ReadonlyArray<string>
}

export interface SourceResult {
  readonly files: ReadonlyArray<string>
  readonly handlers: number
}

const RESOLVE_EXT = ["", ".ts", ".tsx", ".mts", "/index.ts"]

const resolveImport = (from: string, spec: string): string | undefined => {
  if (!spec.startsWith(".")) return undefined
  const base = path.resolve(path.dirname(from), spec)
  const candidates = [...RESOLVE_EXT.map((e) => base + e), base.replace(/\.js$/, ".ts")]
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile())
}

const lineOf = (code: string, offset: number) => code.slice(0, offset).split("\n").length

/** Every child node of an ESTree node. */
const children = function* (node: Ast): Generator<Ast> {
  for (const key in node) {
    if (key === "parent") continue
    const v = node[key]
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c.type === "string") yield c
    } else if (v && typeof v.type === "string") yield v
  }
}

const cleanDoc = (raw: string) =>
  raw
    .replace(/^\*/, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\*\s?/, ""))
    .join("\n")
    .trim()
    .replace(/\n(?!\n)/g, " ")

interface Parsed {
  readonly file: string
  readonly code: string
  readonly program: Ast
  readonly comments: ReadonlyArray<{ type: string; value: string; start: number; end: number }>
  /** Local name → the name it was exported under. */
  readonly imports: Map<string, string>
}

const parseFile = (file: string): Parsed => {
  const code = fs.readFileSync(file, "utf8")
  const result = parseSync(file, code)
  const imports = new Map<string, string>()
  for (const stmt of result.program.body) {
    if (stmt.type !== "ImportDeclaration") continue
    for (const s of stmt.specifiers ?? []) {
      if (s.type === "ImportSpecifier")
        imports.set(s.local.name, s.imported.type === "Identifier" ? s.imported.name : String(s.imported.value))
    }
  }
  return { file, code, program: result.program, comments: result.comments, imports }
}

/** Read every file reachable from `entry` through relative imports. */
const readAll = (entry: string, extra: ReadonlyArray<string>): Parsed[] => {
  const seen = new Map<string, Parsed>()
  const queue = [path.resolve(entry), ...extra.map((f) => path.resolve(f))]
  while (queue.length) {
    const file = queue.shift()!
    if (seen.has(file) || !fs.existsSync(file)) continue
    const parsed = parseFile(file)
    seen.set(file, parsed)
    for (const stmt of parsed.program.body) {
      const spec =
        (stmt.type === "ImportDeclaration" ||
          stmt.type === "ExportNamedDeclaration" ||
          stmt.type === "ExportAllDeclaration") &&
        stmt.source?.value
      if (typeof spec !== "string" || (stmt.type === "ImportDeclaration" && stmt.importKind === "type")) continue
      const next = resolveImport(file, spec)
      if (next) queue.push(next)
    }
  }
  return [...seen.values()]
}

/** `class X extends Domain.Kind("Name", …)` in a file, with the doc comment above it. */
const classesOf = (p: Parsed): ClassInfo[] => {
  const found: ClassInfo[] = []
  for (const stmt of p.program.body) {
    const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
    if (decl?.type !== "ClassDeclaration" || !decl.id) continue
    const sup = decl.superClass
    if (sup?.type !== "CallExpression") continue
    const callee = sup.callee
    const kindName =
      callee.type === "MemberExpression"
        ? callee.property?.name
        : callee.type === "Identifier"
          ? callee.name
          : undefined
    const kind = kindName && DOMAIN_KINDS[kindName]
    if (!kind) continue
    const arg = sup.arguments?.[0]
    const declared =
      arg?.type === "Literal" && typeof arg.value === "string"
        ? arg.value
        : arg?.type === "Identifier"
          ? (p.imports.get(arg.name) ?? arg.name)
          : decl.id.name
    const before = p.comments.filter((c) => c.end <= stmt.start && /^\s*$/.test(p.code.slice(c.end, stmt.start)))
    const doc = before.at(-1)
    found.push({
      className: decl.id.name,
      kind,
      declared,
      file: p.file,
      line: lineOf(p.code, stmt.start),
      ...(doc && doc.type === "Block" && doc.value.startsWith("*") ? { doc: cleanDoc(doc.value) } : {})
    })
  }
  return found
}

/**
 * Read the source of a model and add what it says to `graph`: declaration
 * sites, doc comments, and the edges inside `toLayer` handlers.
 */
export const readSource = (graph: Builder, options: SourceOptions): SourceResult => {
  const files = readAll(options.entry, options.extra ?? [])
  const classes = new Map<string, ClassInfo>()
  for (const p of files) for (const c of classesOf(p)) classes.set(c.className, c)

  /** The graph node a class is, by class name. */
  const nodeOf = (className: string): string | undefined => {
    const c = classes.get(className)
    if (!c) return undefined
    // A decision is named after the command it decides.
    const name = c.kind === "decision" ? (classes.get(c.declared)?.declared ?? c.declared) : c.declared
    return nodeId(c.kind, name)
  }

  // Sites and doc comments, for every node the graph has (run again at the end for external systems found on the way).
  const annotate = () => {
    for (const c of classes.values()) {
      const id = nodeOf(c.className)
      const node = id && graph.nodes.find((n) => n.id === id)
      if (!node) continue
      node.site ??= { file: c.file, line: c.line }
      if (c.doc) node.description ??= c.doc
    }
  }
  annotate()

  let handlers = 0
  for (const p of files) {
    const resolve = (local: string) => p.imports.get(local) ?? local

    const visit = (node: Ast, owner: string | undefined, vars: Map<string, string>, step: string | undefined) => {
      // `X.toLayer(...)`: everything below belongs to X.
      if (
        node.type === "CallExpression" &&
        node.callee?.type === "MemberExpression" &&
        node.callee.property?.name === "toLayer" &&
        node.callee.object?.type === "Identifier"
      ) {
        const id = nodeOf(resolve(node.callee.object.name))
        if (id && (id.startsWith("policy:") || id.startsWith("saga:"))) {
          handlers++
          const scope = new Map<string, string>()
          for (const a of node.arguments) visit(a, id, scope, undefined)
          return
        }
      }

      if (owner) {
        // `Activity.make({ name: "debit", … })` labels what happens inside it.
        if (
          node.type === "CallExpression" &&
          node.callee?.type === "MemberExpression" &&
          node.callee.property?.name === "make" &&
          node.callee.object?.name === "Activity"
        ) {
          const named = node.arguments?.[0]?.properties?.find((pr: Ast) => pr.key?.name === "name")
          if (named?.value?.type === "Literal") step = String(named.value.value)
        }

        // `const payments = yield* Payments`
        if (
          node.type === "VariableDeclarator" &&
          node.id?.type === "Identifier" &&
          node.init?.type === "YieldExpression" &&
          node.init.argument?.type === "Identifier"
        ) {
          vars.set(node.id.name, resolve(node.init.argument.name))
        }

        // `yield* Payments` used in place.
        if (node.type === "YieldExpression" && node.delegate && node.argument?.type === "Identifier") {
          const target = nodeOf(resolve(node.argument.name))
          if (target?.startsWith("external:")) {
            addExternal(graph, classes.get(resolve(node.argument.name))!.declared)
            addEdge(graph, owner, target, "calls", "source")
          }
          if (target?.startsWith("saga:") && owner.startsWith("policy:"))
            addEdge(graph, owner, target, "starts", "source")
        }

        // `new SomeCommand(...)`
        if (node.type === "NewExpression" && node.callee?.type === "Identifier") {
          const target = nodeOf(resolve(node.callee.name))
          if (target?.startsWith("command:") && graph.nodes.some((n) => n.id === target))
            addEdge(graph, owner, target, "sends", "source", step)
        }

        // `payments.refund(...)`, `executions.get(source).signal(...)`
        if (node.type === "CallExpression" && node.callee?.type === "MemberExpression") {
          let obj = node.callee.object
          while (obj?.type === "CallExpression" && obj.callee?.type === "MemberExpression") obj = obj.callee.object
          const bound = obj?.type === "Identifier" ? vars.get(obj.name) : undefined
          const target = bound && nodeOf(bound)
          const op = node.callee.property?.name
          if (target?.startsWith("external:")) {
            addExternal(graph, classes.get(bound!)!.declared)
            addEdge(graph, owner, target, "calls", "source", op)
          }
          if (target?.startsWith("saga:") && owner.startsWith("policy:") && (op === "start" || op === "signal"))
            addEdge(graph, owner, target, "starts", "source", op)
        }
      }

      for (const c of children(node)) visit(c, owner, vars, step)
    }

    visit(p.program, undefined, new Map(), undefined)
  }

  annotate()
  graph.notes.push({
    origin: "source",
    text: `Read ${files.length} files and ${handlers} toLayer handlers.`
  })
  return { files: files.map((p) => p.file), handlers }
}
