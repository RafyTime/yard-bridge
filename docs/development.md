# Development reference

See the [README](../README.md#developing) for local setup and isolated verification.

## Toolchain and CI

- `vp check` checks formatting and JS/TS lint. ESLint still checks Svelte templates
  and navigation. Use `vp run check` for frontend, Convex, and service-worker types.
  The frontend check generates Paraglide modules before running Svelte diagnostics.
- `vp test run` covers unit tests, isolated Convex functions, and browser component
  tests. Use `vp test run --project convex` for backend tests only.
- `vp run test:e2e` builds the static site and runs Playwright. The auth and game
  flows in [auth.e2e.ts](../tests/auth.e2e.ts) use an in-memory backend with the
  real client adapter.

The [CI workflow](../.github/workflows/ci.yml) runs these checks and skips the
live smoke test. Railway handles frontend deployment separately.

## Convex development

Use an Ireland development deployment to match the project region. To check a
development connection, open `/demo/convex` in two tabs. Increment the shared
counter in one tab and confirm the other updates and retains the value after reload.
The temporary counter is unauthenticated and is slated for removal before production.

## Game code

Start with the [glossary](../GLOSSARY.md) and [architecture decisions](adr/).
The client uses the `#lib` package alias with explicit file extensions.
