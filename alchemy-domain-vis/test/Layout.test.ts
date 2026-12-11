import { describe, expect, it } from "vite-plus/test"

import { layoutOf, stickyAt, storySteps, trace } from "../src/board/Layout.ts"
import { bankGraph, bankWithStory } from "./Bank.ts"

describe("layout", () => {
  const graph = bankGraph()
  const layout = layoutOf(graph)
  const notes = layout.stickies.filter((s) => !s.tag)

  it("is memoized per graph", () => {
    expect(layoutOf(graph)).toBe(layout)
  })

  it("keeps every sticky inside its lane", () => {
    for (const s of layout.stickies) {
      const lane = layout.lanes.find((l) => l.name === s.lane)!
      expect(s.y, s.id).toBeGreaterThanOrEqual(lane.y)
      expect(s.y + s.h, s.id).toBeLessThanOrEqual(lane.y + lane.h)
    }
  })

  it("never stacks two stickies on top of each other", () => {
    const overlaps = notes.flatMap((a, i) =>
      notes
        .slice(i + 1)
        .filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
        .map((b) => `${a.id} × ${b.id}`)
    )
    expect(overlaps).toEqual([])
  })

  it("puts an aggregate beside each command, and the command's rejections under it", () => {
    const command = layout.byId.get("command:WithdrawMoney")!
    const handler = layout.byId.get("h:WithdrawMoney")!
    expect(handler.label).toBe("Account")
    expect(handler.x).toBeGreaterThan(command.x)
    expect(handler.y).toBe(command.y)
    const tag = layout.byId.get("rejection:InsufficientFunds@command:WithdrawMoney")!
    expect(tag.tag).toBe(true)
    expect(tag.y).toBeGreaterThan(handler.y + handler.h)
  })

  it("reads left to right: a policy comes after what triggers it and before what it sends", () => {
    const x = (id: string) => layout.byId.get(id)!.x
    expect(x("event:CustomerRegistered")).toBeLessThan(x("policy:MainAccountProvisioning"))
    expect(x("policy:MainAccountProvisioning")).toBeLessThan(x("command:OpenAccount"))
  })

  it("finds the sticky under a point", () => {
    const s = layout.byId.get("policy:FraudReview")!
    expect(stickyAt(layout, s.x + 5, s.y + 5)?.id).toBe("policy:FraudReview")
    expect(stickyAt(layout, -100, -100)).toBeUndefined()
  })

  it("traces a sticky's flow both ways", () => {
    const lit = trace(layout, "policy:MainAccountProvisioning", () => true)
    expect(lit).toContain("event:CustomerRegistered")
    expect(lit).toContain("command:OpenAccount")
    expect(lit).toContain("h:OpenAccount")
    expect(lit).not.toContain("command:WithdrawMoney")
  })

  it("maps story steps to stickies, a rejection to the tag under its command", () => {
    const withStory = bankWithStory()
    const steps = storySteps(layoutOf(withStory), withStory.stories[0]!)
    expect(steps[0]).toEqual(["command:RegisterCustomer", "h:RegisterCustomer"])
    expect(steps[4]).toEqual(["rejection:AlreadyOpen@command:OpenAccount"])
  })
})
