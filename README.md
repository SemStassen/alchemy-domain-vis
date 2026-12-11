# alchemy-domain-vis

**See an Alchemy Domain model as an event storming wall.**

[![npm](https://img.shields.io/npm/v/alchemy-domain-vis?style=flat-square&color=f29a3a&label=alchemy-domain-vis)](https://www.npmjs.com/package/alchemy-domain-vis)
[![check](https://img.shields.io/github/actions/workflow/status/SemStassen/alchemy-domain-vis/check.yml?branch=main&style=flat-square&label=check)](https://github.com/SemStassen/alchemy-domain-vis/actions/workflows/check.yml)
[![license](https://img.shields.io/badge/license-Apache%202.0-f29a3a?style=flat-square)](https://github.com/SemStassen/alchemy-domain-vis/blob/main/LICENSE)

Point it at your [`Domain.Model`](https://alchemy.run/domain) and get the wall
you'd build in an event storming workshop: commands, aggregates, events,
policies, sagas and read models as sticky notes, on an infinite canvas. Click a
sticky for its declaration, doc comment and connections, or play a story to
watch it cross the wall.

![Alchemy's Bank example, with the TransferExecution policy selected](docs/screenshot.png)

[**Open the live demo**](https://semstassen.github.io/alchemy-domain-vis/): the
Bank example from Alchemy's repo.

## Get started

```sh
npx alchemy-domain-vis src/Bank.model.ts --open
```

It writes one self-contained HTML file. Commit it, attach it to a pull request,
or open it from disk.

## What's on the wall

| Sticky                      | Alchemy                                                               |
| --------------------------- | --------------------------------------------------------------------- |
| Blue                        | `Domain.Command`                                                      |
| Yellow, beside each command | the `Domain.Aggregate` that handles it (striped: a `Domain.Decision`) |
| Red tags under it           | the command's `rejects`                                               |
| Orange                      | `Domain.Event`                                                        |
| Lilac                       | `Domain.Policy` (darker and framed: `Domain.Saga`)                    |
| Green                       | `Domain.View`, `Domain.Projection`, `Domain.Stream`                   |
| Pink                        | a `Domain.ExternalSystem` a policy or saga calls                      |
| Small yellow                | the `Domain.Api` callers send a command through                       |

Time runs left to right. Each aggregate gets a lane, and read models share one
at the bottom.

## How it reads a model

Most of the wall comes from the model's declarations. Every Domain class carries
its definition at runtime: a command's `events` and `rejects`, a policy's `from`
and `on`, a view's `evolve` and `emit`.

What a declaration doesn't say is what a policy or saga _does_: which commands
it sends, which saga it starts, which external system it calls. That lives in
its `toLayer` handler. Two strategies find it, and every arrow remembers which
one found it:

- **`source`** (on by default) reads the handlers with
  [oxc-parser](https://oxc.rs): `new SomeCommand(…)`, `yield* SomeSaga`,
  `yield* SomeSystem` and `system.op(…)`, with saga steps as labels. It sees
  every branch, but it's syntactic: it doesn't follow helpers in other files.
- **`explore`** (`--explore`) runs Alchemy's own `Explore.report`, which
  executes every sequence of up to `--depth` caller commands through your Apis
  and follows the reactions. Every arrow it adds really happened, and its
  sequences become playable **stories**. It only sees what's reachable within
  the depth.

On the Bank example, `source` finds all 11 handler arrows; `explore` confirms 4
of them at depth 2 and adds 22 stories. Toggle each in the toolbar to compare.

## The board

The board is an [Effect UI](https://ui.effect.website) app (`effect/ui`).
Panning, zooming, pinching, selection, search and stories are all pure `update`,
and layout and camera are pure functions, so the whole board is tested with
`Story` and `HtmlScene`, without a browser.

Drag to pan, Ctrl/⌘ + scroll or pinch to zoom, `/` to search, `0` to fit, Esc to
close the panel, ← → to step through a story.

## Packages

| Package                                           | Description                        |
| ------------------------------------------------- | ---------------------------------- |
| [`alchemy-domain-vis`](alchemy-domain-vis#readme) | The CLI, the library and the board |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)
