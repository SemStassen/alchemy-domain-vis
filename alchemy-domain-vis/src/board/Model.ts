/**
 * The board's props, Model and messages.
 *
 * @module
 */
import { Schema } from "effect"
import { UiSchema } from "effect/ui"

import { Graph, NodeKind, Origin } from "../Graph.ts"
import * as Camera from "./Camera.ts"
import type { Wire } from "./Layout.ts"

export const BoardProps = Schema.Struct({
  graph: Graph,
  /** Shown paths are relative to this folder. */
  root: Schema.NullOr(Schema.String),
  /** Link declarations to `vscode://file/…`. */
  editorLinks: Schema.Boolean
})
export type BoardProps = typeof BoardProps.Type

const Press = Schema.Struct({ id: Schema.Number, x: Schema.Number, y: Schema.Number })

export const PanelState = Schema.Literals(["closed", "sticky", "stories", "story"])

export const BoardModel = Schema.Struct({
  camera: Camera.Camera,
  /** Where the camera is easing to, frame by frame. */
  target: Schema.NullOr(Camera.Camera),
  viewport: Schema.NullOr(Camera.Viewport),
  presses: Schema.Array(Press),
  /** How far the pointer travelled since it went down: a short press is a click. */
  travelled: Schema.Number,
  /** The sticky the current press started on. */
  pressedOn: Schema.NullOr(Schema.String),
  pinch: Schema.NullOr(Schema.Struct({ distance: Schema.Number, k: Schema.Number })),
  selected: Schema.NullOr(Schema.String),
  panel: PanelState,
  hidden: Schema.Array(NodeKind),
  origins: Schema.Array(Origin),
  wiring: Schema.Boolean,
  story: Schema.NullOr(Schema.Struct({ index: Schema.Number, step: Schema.Number })),
  query: Schema.String
})
export type BoardModel = typeof BoardModel.Type

export const BoardMessage = UiSchema.TaggedEnum({
  /** `on`: the sticky the press started on, if any. */
  PressedBoard: { pointerId: Schema.Number, x: Schema.Number, y: Schema.Number, on: Schema.NullOr(Schema.String) },
  MovedPointer: { pointerId: Schema.Number, x: Schema.Number, y: Schema.Number },
  ReleasedPointer: { pointerId: Schema.Number, x: Schema.Number, y: Schema.Number },
  CancelledPointer: { pointerId: Schema.Number },
  Wheeled: { dx: Schema.Number, dy: Schema.Number, x: Schema.Number, y: Schema.Number, zoom: Schema.Boolean },
  ResizedViewport: { width: Schema.Number, height: Schema.Number },
  TickedFrame: { delta: Schema.Number },
  ClickedSticky: { id: Schema.String },
  ClickedLink: { ref: Schema.String },
  ClickedZoomIn: {},
  ClickedZoomOut: {},
  ClickedFit: {},
  ToggledKind: { kind: NodeKind, pressed: Schema.Boolean },
  ToggledOrigin: { origin: Origin, pressed: Schema.Boolean },
  ToggledWiring: { pressed: Schema.Boolean },
  ClickedStories: {},
  ChoseStory: { index: Schema.Number },
  SteppedStory: { step: Schema.Number },
  ClosedPanel: {},
  UpdatedQuery: { query: Schema.String },
  SubmittedSearch: {},
  PressedSlash: {},
  PressedEscape: {},
  PressedFit: {},
  PressedNext: {},
  PressedPrevious: {}
})
export type BoardMessage = typeof BoardMessage.Type

export const visibleWire = (model: Pick<BoardModel, "origins">) => (wire: Wire) =>
  wire.edge === undefined || wire.edge.origins.some((o) => model.origins.includes(o))

export const initialModel: BoardModel = {
  camera: Camera.identity,
  target: null,
  viewport: null,
  presses: [],
  travelled: 0,
  pressedOn: null,
  pinch: null,
  selected: null,
  panel: "closed",
  hidden: [],
  origins: ["declared", "source", "explore"],
  wiring: false,
  story: null,
  query: ""
}
