# Yard Bridge

Yard Bridge is a phone-friendly web app for playing the Odessa yard Bridge card
game with friends. Create a private table, invite players, and pick up where you
left off.

[Open Yard Bridge](https://yard-bridge.rafy.dev) to see the current playtest build.

To play with friends, sign in with an email code, create a private table, and
share the lobby link. Friends sign in and request a seat for you to approve.

This checkout supports two to four players, turn play with special-card effects,
and scoring across rounds through the final standings. The hosted playtest may
be on an earlier build.

<p align="center">
  <img src="docs/screenshots/round-table.png" alt="Active round table showing a player choosing a suit for a Jack" width="240" />
  <img src="docs/screenshots/round-result.png" alt="Round result sheet with everyone’s scores and cards, and the vote to continue" width="240" />
  <img src="docs/screenshots/final-ranking.png" alt="Final ranking sheet after the game ends" width="240" />
</p>

## Project map

- [App routes](src/routes/) and [game UI](src/lib/components/)
- [Convex backend](src/convex/) and [game terminology](GLOSSARY.md)
- [Architecture decisions](docs/adr/) and [architecture reviews](docs/architecture-reviews/)
- [GitHub Issues](https://github.com/RafyTime/yard-bridge/issues) for specs and tasks
- [Deployment and operations](docs/deployment.md) and [development reference](docs/development.md)

## Developing

Use Vite+ (`vp`), Bun from [package.json](package.json), and Node from [.node-version](.node-version).

1. Install the locked dependencies with `vp install --frozen-lockfile`.
2. Copy [.env.example](.env.example) to `.env.local` and set `PUBLIC_CONVEX_URL`
   to your Convex development URL.
3. Run `vp dev` and open the local URL it prints. The home page should show email
   sign-in.

For backend changes, get access to the Yard Bridge Convex project before running
`vp exec convex dev` against your development deployment. Frontend work can use
an existing backend URL. [Run the isolated checks](#quality-checks-and-ci) if you
don't have project access.

## Quality checks and CI

After installing dependencies, run the same checks locally with a dummy backend
URL. Backend tests run in memory.

```sh
vp run test:install
PUBLIC_CONVEX_URL=https://ci.invalid vp run --no-cache quality
```

See the [development reference](docs/development.md#toolchain-and-ci) for which
checks to run while editing.
