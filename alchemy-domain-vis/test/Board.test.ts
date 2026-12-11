import { assert, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Story } from "effect/ui/testing"
import { describe } from "vite-plus/test"

import { Board } from "../src/board/Board.ts"
import * as Camera from "../src/board/Camera.ts"
import { layoutOf } from "../src/board/Layout.ts"
import { BoardMessage } from "../src/board/Model.ts"
import { WatchViewport } from "../src/board/Viewport.ts"
import { bankWithStory } from "./Bank.ts"

const graph = bankWithStory()
const props = { graph, root: null, editorLinks: false }
const viewport = { width: 1440, height: 900 }

/** Where a sticky is on screen, given the Model's camera. */
const onScreen = (camera: Camera.Camera, id: string) => {
  const s = layoutOf(graph).byId.get(id)!
  return { x: camera.x + (s.x + s.w / 2) * camera.k, y: camera.y + (s.y + s.h / 2) * camera.k }
}

describe("Board", () => {
  it.effect("fits the wall to the viewport when it first learns its size", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(Board, props)
      s.send(BoardMessage.ResizedViewport(viewport))
      assert.deepStrictEqual(s.model.camera, Camera.fit(layoutOf(graph), viewport))
    })
  )

  it.effect("pans by dragging, and a short press on a sticky selects it", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(Board, props)
      s.send(BoardMessage.ResizedViewport(viewport))
      const before = s.model.camera
      s.send(BoardMessage.PressedBoard({ pointerId: 1, x: 500, y: 500, on: null }))
        .send(BoardMessage.MovedPointer({ pointerId: 1, x: 420, y: 470 }))
        .send(BoardMessage.ReleasedPointer({ pointerId: 1, x: 420, y: 470 }))
      assert.deepStrictEqual(s.model.camera, { ...before, x: before.x - 80, y: before.y - 30 })
      assert.isNull(s.model.selected)

      const at = onScreen(s.model.camera, "policy:FraudReview")
      s.send(BoardMessage.PressedBoard({ pointerId: 1, ...at, on: "policy:FraudReview" })).send(
        BoardMessage.ReleasedPointer({ pointerId: 1, ...at })
      )
      assert.strictEqual(s.model.selected, "policy:FraudReview")
      assert.strictEqual(s.model.panel, "sticky")
    })
  )

  it.effect("zooms around the pointer, and pinches with two", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(Board, props)
      s.send(BoardMessage.ResizedViewport(viewport))
      const point = { x: 700, y: 400 }
      const under = Camera.toBoard(s.model.camera, point.x, point.y)
      s.send(BoardMessage.Wheeled({ dx: 0, dy: -200, ...point, zoom: true }))
      const after = Camera.toBoard(s.model.camera, point.x, point.y)
      assert.closeTo(after.x, under.x, 1e-6)
      assert.closeTo(after.y, under.y, 1e-6)

      const k = s.model.camera.k
      s.send(BoardMessage.PressedBoard({ pointerId: 1, x: 600, y: 400, on: null }))
        .send(BoardMessage.PressedBoard({ pointerId: 2, x: 700, y: 400, on: null }))
        .send(BoardMessage.MovedPointer({ pointerId: 2, x: 800, y: 400 }))
      assert.closeTo(s.model.camera.k, k * 2, 1e-6)
    })
  )

  it.effect("finds a sticky by name and eases the camera to it", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(Board, props)
      s.send(BoardMessage.ResizedViewport(viewport))
        .send(BoardMessage.UpdatedQuery({ query: "withdrawmoney" }))
        .send(BoardMessage.SubmittedSearch())
      assert.strictEqual(s.model.selected, "command:WithdrawMoney")
      assert.isNotNull(s.model.target)
      for (let i = 0; i < 200 && s.model.target !== null; i++) s.send(BoardMessage.TickedFrame({ delta: 16 }))
      assert.isNull(s.model.target)
      const at = onScreen(s.model.camera, "command:WithdrawMoney")
      assert.closeTo(at.x, (viewport.width - Camera.PANEL) / 2, 1)
    })
  )

  it.effect("plays a story step by step", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(Board, props)
      s.send(BoardMessage.ResizedViewport(viewport)).send(BoardMessage.ClickedStories())
      assert.strictEqual(s.model.panel, "stories")
      s.send(BoardMessage.ChoseStory({ index: 0 }))
        .send(BoardMessage.PressedNext())
        .send(BoardMessage.PressedNext())
      assert.deepStrictEqual(s.model.story, { index: 0, step: 2 })
      s.send(BoardMessage.SteppedStory({ step: 99 }))
      assert.deepStrictEqual(s.model.story, { index: 0, step: 4 })
      s.send(BoardMessage.PressedEscape())
      assert.isNull(s.model.story)
      assert.strictEqual(s.model.panel, "closed")
    })
  )

  it.effect("hides a kind, and decisions with aggregates", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(Board, props)
      s.send(BoardMessage.ToggledKind({ kind: "aggregate", pressed: false }))
      assert.deepStrictEqual(s.model.hidden, ["aggregate", "decision"])
      s.send(BoardMessage.ToggledKind({ kind: "aggregate", pressed: true }))
      assert.deepStrictEqual(s.model.hidden, [])
    })
  )
})

describe("Board view", () => {
  it.effect("opens a sticky's details on click, and follows its links", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Board, props)
      s.mounted(WatchViewport, { _tag: "Resize", ...viewport })
        .click(HtmlLocator.role("button", { name: "policy MainAccountProvisioning" }))
        .expect(HtmlLocator.role("heading", { name: "MainAccountProvisioning" }))
        .toExist()
        .expect(Locator.text("Whenever a customer registers, open their main account."))
        .toExist()
        .click(HtmlLocator.role("button", { name: /sends OpenAccount/ }))
        .expect(HtmlLocator.role("heading", { name: "OpenAccount" }))
        .toExist()
        .click(HtmlLocator.role("button", { name: "Close panel" }))
        .expect(HtmlLocator.role("heading", { name: "OpenAccount" }))
        .toBeAbsent()
    })
  )

  it.effect("shows how arrows were found", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Board, props)
      s.mounted(WatchViewport, { _tag: "Resize", ...viewport })
        .click(HtmlLocator.role("button", { name: "policy FraudReview" }))
        .expect(HtmlLocator.role("button", { name: /calls FraudCheck \(score\)\s*source/ }))
        .toExist()
    })
  )
})
