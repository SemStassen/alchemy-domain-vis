# Changesets

Every pull request that changes the published package adds a changeset:

```sh
pnpm changeset
```

Pick the bump, describe the change from a user's point of view, and commit the
generated file with your change. On `main`, the release workflow opens a
"version packages" pull request; merging it publishes to npm.
