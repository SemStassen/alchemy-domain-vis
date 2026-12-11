# Fixtures

Real Domain models from the [Alchemy](https://github.com/alchemy-run/alchemy)
repository, copied unchanged so the tests run against the shapes Alchemy
actually writes:

- `bank/`: `examples/cloudflare-domain/packages/domain/src`
- `issues/`: `examples/cloudflare-ai-issues/src` (the model is `Board/Board.model.ts`)

© Sam Goodwin and the Alchemy contributors, under the Apache License 2.0.

They aren't type-checked with this repo's stricter `tsconfig`; the tests load
them by path.
