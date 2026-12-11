/**
 * The board's browser entry: decode the graph the page embeds and mount the
 * wall. Bundled into one script that `render` inlines into the page.
 *
 * @module
 */
import { Effect, Layer, Schema } from "effect"
import { BrowserHost } from "effect/ui/html"

import { Board } from "./Board.ts"
import { BoardProps } from "./Model.ts"

const embedded = (id: string): unknown => JSON.parse(document.getElementById(id)?.textContent ?? "null")

const props = Schema.decodeUnknownSync(BoardProps)(embedded("board-props"))

BrowserHost.mount(Board, props, document.getElementById("board")!).pipe(Layer.launch, Effect.runFork)
