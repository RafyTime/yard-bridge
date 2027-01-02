# Development reference

See the [README](../README.md#developing) for local setup and isolated verification.

## Toolchain and CI

- `vp check` checks formatting and JS/TS lint. ESLint still checks Svelte templates
  and navigation. Use `vp run check` for frontend, Convex, and service-worker types.
  The frontend check generates Paraglide modules before running Svelte diagnostics.
- `vp test run` covers unit tests, isolated Convex functions, and browser component
  tests. Use `vp test run --project convex` for backend tests only.
- `vp run test:e2e` builds the static site and runs Playwright. Account flows
  in [auth.e2e.ts](../tests/auth.e2e.ts) run in all four browser projects; lobby,
  Table rules, and Round flows in [game.e2e.ts](../tests/game.e2e.ts) run only in
  desktop Chromium. Both use an in-memory backend with the real client adapter.

The [CI workflow](../.github/workflows/ci.yml) runs these checks on every push
and pull request, fanning browser projects out in parallel with one retry in CI,
a flaky/failed summary, and 7-day trace uploads. Railway handles frontend
deployment separately.

## Convex development

Use an Ireland development deployment to match the project region. Run
`vp exec convex dev` to sync schema and function changes against your
development deployment.

## Game code

Start with the [glossary](../GLOSSARY.md) and [architecture decisions](adr/).
The client uses the `#lib` package alias with explicit file extensions.
