# AGENTS.md

## Project Configuration

- **Language**: TypeScript
- **Package Manager**: bun
- **Toolchain**: pinned project-local Vite+, ESLint, Playwright, Tailwind CSS, SvelteKit, Paraglide

## Verification

**Onyx CI-first pilot** (evaluate after two real dev rounds before considering Rig):

- Run focused local checks for the files changed (targeted lint, typecheck, or unit/Convex tests; see `docs/development.md#toolchain-and-ci` and `README.md` for commands and runtime pins).
- Delegate heavy gates (full `bun run quality`, static build, and Playwright/browser suites) to GitHub-hosted CI (`.github/workflows/ci.yml`).
- Safe WIP task-branch pushes are pre-authorized to trigger CI: fast-forward pushes to a non-default task branch only.
- All other approval boundaries remain unchanged: ask before opening or merging PRs, pushing to `main`, force-pushing or rewriting history, or touching deployments.

## Agent skills

Offer a [playtest](.agents/skills/playtest/SKILL.md) for multiplayer, touch, or
installed-app changes. Make it a merge gate only if agreed for that PR.

### Issue tracker

Specs, tasks, and wayfinding maps live in GitHub Issues.
Read `docs/agents/issue-tracker.md` before tracker operations.

### Triage labels

Use the five default triage roles. See `docs/agents/triage-labels.md`.

### Domain docs

Use a single root `GLOSSARY.md` and `docs/adr/`.
Read `docs/agents/domain.md` before exploring domain code.

## Convex

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`src/convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->
