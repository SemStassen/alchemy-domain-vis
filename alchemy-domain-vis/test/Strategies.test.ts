import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

import { describe, expect, it } from "vite-plus/test"

import { extract, type Graph, readSource } from "../src/index.ts"
import { apis, Bank, entry } from "./Bank.ts"

const arrows = (graph: Pick<Graph, "edges">, origin: string) =>
  graph.edges
    .filter((e) => e.origins.some((o) => o === origin))
    .map((e) => `${e.from} ${e.kind} ${e.to}`)
    .sort()

describe("declared", () => {
  const graph = extract(Bank, { apis })

  it("reads every part of the model", () => {
    const count = (kind: string) => graph.nodes.filter((n) => n.kind === kind).length
    expect([count("aggregate"), count("command"), count("policy"), count("saga"), count("view"), count("api")]).toEqual(
      [5, 17, 5, 2, 7, 2]
    )
  })

  it("wires commands, events, rejections and triggers", () => {
    expect(arrows(graph, "declared")).toEqual(
      expect.arrayContaining([
        "decision:RegisterCustomer handles command:RegisterCustomer",
        "command:RegisterCustomer records event:UsernameClaimed",
        "command:WithdrawMoney rejects rejection:InsufficientFunds",
        "event:DailyOutflowExceeded triggers policy:FraudReview",
        "view:DailyOutflow emits event:DailyOutflowExceeded",
        "view:AccountSummary feeds view:CustomerDashboard",
        "api:CustomerApi exposes command:DepositMoney"
      ])
    )
  })

  it("says nothing it can't know from the declarations", () => {
    expect(graph.edges.filter((e) => e.kind === "sends" || e.kind === "calls" || e.kind === "starts")).toEqual([])
  })
})

describe("source", () => {
  const graph = extract(Bank, { apis })
  readSource(graph, { entry })

  it("finds what toLayer handlers send, start and call", () => {
    expect(arrows(graph, "source")).toEqual([
      "policy:FraudReview calls external:FraudCheck",
      "policy:FraudReview sends command:FreezeAccount",
      "policy:MainAccountProvisioning sends command:OpenAccount",
      "policy:SettlementRefund calls external:Payments",
      "policy:TransferApprovalDeadline sends command:ExpireTransfer",
      "policy:TransferExecution starts saga:ExecuteTransfer",
      "saga:ExecuteTransfer sends command:CompleteTransfer",
      "saga:ExecuteTransfer sends command:CreditTransfer",
      "saga:ExecuteTransfer sends command:DebitTransfer",
      "saga:ExecuteTransfer sends command:FailTransfer",
      "saga:ExecuteTransfer sends command:RefundTransfer"
    ])
  })

  it("labels saga steps and external operations", () => {
    const label = (from: string, to: string) => graph.edges.find((e) => e.from === from && e.to === to)?.label
    expect(label("saga:ExecuteTransfer", "command:DebitTransfer")).toBe("debit")
    expect(label("policy:FraudReview", "external:FraudCheck")).toBe("score")
  })

  it("finds declaration sites and doc comments", () => {
    const policy = graph.nodes.find((n) => n.id === "policy:FraudReview")
    expect(policy?.site?.file.endsWith(path.join("Fraud", "FraudReview.policy.ts"))).toBe(true)
    expect(policy?.description).toMatch(/daily outflow/)
  })
})

// Explore runs through the CLI: under vitest's module loader it follows less of
// the model than under node + tsx, which is how the CLI runs.
describe("explore", () => {
  it("keeps the arrows and stories Explore saw", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adv-"))
    const json = path.join(dir, "bank.json")
    execFileSync(
      process.execPath,
      ["--import", "tsx", "src/bin.ts", entry, "--explore", "-o", path.join(dir, "bank.html"), "--json", json],
      { cwd: path.resolve(import.meta.dirname, ".."), stdio: "pipe" }
    )
    const graph: Graph = JSON.parse(fs.readFileSync(json, "utf8"))
    expect(arrows(graph, "explore")).toEqual(
      expect.arrayContaining([
        "policy:MainAccountProvisioning sends command:OpenAccount",
        "policy:TransferApprovalDeadline sends command:ExpireTransfer",
        "saga:ExecuteTransfer sends command:DebitTransfer"
      ])
    )
    const both = graph.edges.find((e) => e.from === "policy:MainAccountProvisioning" && e.to === "command:OpenAccount")
    expect(both?.origins).toEqual(["source", "explore"])
    expect(graph.stories.length).toBeGreaterThan(10)
  }, 180_000)
})
