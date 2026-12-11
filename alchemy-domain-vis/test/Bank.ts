// The Bank example from Alchemy's repo, read with the declarations and the source strategy.
import { fileURLToPath } from "node:url"

import { extract, type Graph, readSource } from "../src/index.ts"

// Loaded by path, so the fixtures aren't type-checked with this repo's stricter settings.
const load = (file: string): Promise<Record<string, unknown>> => import(new URL(file, import.meta.url).href)
const { Bank } = await load("./fixtures/bank/Bank.model.ts")
const { CustomerApi } = await load("./fixtures/bank/CustomerApi.api.ts")
const { SupportApi } = await load("./fixtures/bank/SupportApi.api.ts")

export const entry = fileURLToPath(new URL("./fixtures/bank/Bank.model.ts", import.meta.url))
export const apis = [CustomerApi, SupportApi]
export { Bank }

export const bankGraph = (): Graph => {
  const graph = extract(Bank, { apis })
  readSource(graph, { entry })
  return graph
}

/** The bank with one story, as `explore` would add it. */
export const bankWithStory = (): Graph => ({
  ...bankGraph(),
  stories: [
    {
      name: "A new customer gets a main account",
      origin: "explore",
      steps: [
        { nodes: ["command:RegisterCustomer"], text: "A caller sends RegisterCustomer" },
        { nodes: ["event:CustomerRegistered", "event:UsernameClaimed"], text: "CustomerRegistered, UsernameClaimed" },
        { nodes: ["policy:MainAccountProvisioning"], text: "MainAccountProvisioning sends OpenAccount" },
        { nodes: ["command:OpenAccount"], text: "OpenAccount" },
        { nodes: ["rejection:AlreadyOpen"], text: "OpenAccount is rejected: AlreadyOpen" }
      ]
    }
  ]
})
