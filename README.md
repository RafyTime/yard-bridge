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

Specs and tasks live in [GitHub Issues](https://github.com/RafyTime/yard-bridge/issues).
See the [migration index](docs/issue-tracker-migration.md) for former local tracker paths.

Architecture reports live in [docs/architecture-reviews/](docs/architecture-reviews/).
See the [review conventions](docs/agents/domain.md#architecture-reviews).

## Creating a project

The initial app was generated with:

```sh
# recreate this project
bun x sv@0.17.1 create --template minimal --types ts --add prettier eslint vitest="usages:unit,component" playwright tailwindcss="plugins:none" sveltekit-adapter="adapter:static" paraglide="languageTags:en, es, uk+demo:yes" --install bun ./
```

## Developing

Use Bun 1.4.3, pinned in `package.json`, and Node 24.21.0, pinned in
`.node-version` and selected by CI (Vite+ supports Node 24.11 or newer in that release line). `bunfig.toml` retains the existing hoisted dependency layout. Install
dependencies, configure `.env.local` as described below, and start the frontend.
The scripts invoke pinned project-local Vite+ 1.1.0; no global CLI is required:

```sh
bun install --frozen-lockfile
bun run dev

# or start the server and open the app in a new browser tab
bun run dev --open
```

Copy `.env.example` to `.env.local` and replace `PUBLIC_CONVEX_URL` with the public
URL of your Convex development deployment. For backend work, run `bunx convex dev`
in a second terminal and select the existing Yard Bridge project and development
deployment. That command syncs backend changes and generates API types. It is not
needed for frontend-only work against the existing hosted backend.

For a first-time contributor, the project owner must grant access to the Convex
project before the contributor can sync backend changes. Provision new development
deployments in Ireland to match the project region.

## Building

To create a production version of your app:

```sh
bun run build
```

You can preview the production build with `bun run preview`.

The static adapter writes the site to `build/`. Railway serves that directory with
Caddy; it does not run the Vite development or preview server.

## Environment configuration

| Environment               | Frontend configuration                                       | Backend                                                     |
| ------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------- |
| Local development         | Ignored `.env.local`                                         | Your selected Convex development deployment                 |
| Local preview             | `bun run build`, then `bun run preview`                      | URL embedded when the build ran                             |
| CI                        | `PUBLIC_CONVEX_URL=https://ci.invalid`                       | In-memory tests; live smoke test skipped                    |
| Early Railway URL         | Railway service variable `PUBLIC_CONVEX_URL`                 | Development deployment, currently shared with local testing |
| Future preview deployment | Separate Railway environment and its own public URL variable | Isolated Convex development or preview deployment           |
| Future production         | Separate Railway environment with the production public URL  | Separately provisioned Convex production deployment         |

`PUBLIC_CONVEX_URL` is public and embedded at build time. Changing it requires
rebuilding the frontend. `.env.local` and other environment files are ignored;
`.env.example` contains placeholders only. Convex CLI configuration belongs in the
ignored local file. Keep deployment keys and email-provider credentials out of
`PUBLIC_` variables and source control.

Local preview is a way to serve a built frontend, not a separate backend. Railway's
environment name does not determine whether a Convex deployment is development or
production. The current public URL is for early testing and still uses dev data.

## Railway deployment

The owner provisioned the service through the Railway dashboard:

1. Create a project and connect this GitHub repository, using `main` as the deployment branch.
2. Choose EU West, enable Serverless, and enable Wait for CI.
3. Use Railpack with build command `bun run build` and leave the start command empty.
4. Set the service variables below, then deploy.
5. Generate a Railway domain with target port `8080`.

```dotenv
PUBLIC_CONVEX_URL=https://your-development-deployment.convex.cloud
RAILPACK_SPA_OUTPUT_DIR=build
PORT=8080
```

Railpack uses the output-directory variable to configure Caddy for the static
build. This also resolves the initial "No start command detected" error.
See the [Railpack static-site documentation](https://railpack.com/languages/node/)
and [Railway Wait for CI documentation](https://docs.railway.com/deployments/github-autodeploys).

A push to `main` runs GitHub Actions. With Wait for CI enabled, Railway waits for
successful checks before deploying that commit. GitHub CI validates the app;
Railway's GitHub integration handles the frontend deployment. Neither deploys
Convex functions. Backend changes are currently synced explicitly with
`bunx convex dev` to the development deployment.

After a deployment, open the HTTPS URL, try both language routes, reload a nested
route, and check the shared counter from two devices. Install the PWA on a phone.
After closing all app tabs, reopen to check a service-worker update. With Serverless
enabled, also reopen after the service has slept to verify cold-start recovery.

The owner has confirmed the deployed app works, phone PWA installation succeeds,
and counter updates reach the PC immediately. Cold-start recovery and the wider
target-browser matrix remain release checks.

## Remaining provisioning

Foundation infrastructure and real email-code sign-in are working on the shared
development deployment. Remaining provisioning includes isolated preview and
production backends, and private off-site backups with a restore check. Production backend
deployment automation will be added with that environment; the current CI and
Railway integration cover the frontend only. Remove the development counter before
the private production release.

## Email-code sign-in

The hosted app is at `https://yard-bridge.rafy.dev`. Resend sends through the
verified `mail.rafy.dev` subdomain of the Porkbun-registered `rafy.dev` domain.
The owner configured the existing Convex development deployment's sender and key
and confirmed real email-code sign-in works on 29 October 2026. See
[the sender-domain task](https://github.com/RafyTime/yard-bridge/issues/24) for the
remaining account-recovery and key-permission confirmations and future-project
reuse guidance.

The homepage uses Convex Auth 0.0.96 and the client-only Svelte adapter 0.1.4,
which fits the static Railway build. Resend delivers eight-digit codes that expire
after 15 minutes. Convex Auth owns code verification, failed-attempt limits,
sessions, and refresh tokens. The adapter stores tokens in browser local storage.
The default session lifetime and inactivity limit are both 30 days. Clearing site
data or using private browsing can end persistence sooner.

The signed-in view waits for `players.viewer` to read the verified email through
the authenticated backend. The query rejects unsigned requests, missing sessions,
and unverified users. No player identity is accepted as an argument. The temporary
counter remains at `/demo/convex`.

Provision these variables on the **intended Convex test deployment**, not in
Railway or in `PUBLIC_` frontend variables:

| Variable          | Value                                                                        |
| ----------------- | ---------------------------------------------------------------------------- |
| `AUTH_RESEND_KEY` | Resend API key with permission to send from the verified domain              |
| `AUTH_EMAIL_FROM` | Sender such as `Yard Bridge <signin@your-domain>`                            |
| `SITE_URL`        | Frontend origin, such as `http://localhost:5173` or the Railway HTTPS origin |
| `JWT_PRIVATE_KEY` | Private signing key generated below                                          |
| `JWKS`            | Matching public verification keys generated below                            |

Generate a key pair locally without printing it into chat:

```sh
bun scripts/generate-auth-keys.mjs > .env.auth.local
```

Copy the two values into that deployment's Convex dashboard environment settings.
The surrounding quotes on `JWT_PRIVATE_KEY` delimit the dotenv value; do not include
them in the dashboard value. `.env.auth.local` is ignored. Delete it after saving
the keys securely. Generate keys once per deployment; replacing an existing pair
invalidates its access tokens. Convex supplies `CONVEX_SITE_URL` automatically.

After the owner authorizes the target, sync with `bunx convex dev --once` and test
against its public URL. The current development backend is shared with Railway,
so a sync changes that testing channel too. Local verification below does not sync it.

Open the homepage, request a code, enter it, reload, close and reopen the app,
then sign out. Try an incorrect code and one older than 15 minutes. Repeat on
Pixel Chrome and Firefox-family browsers, iPhone Safari and Chrome, including the
installed PWA. Check inbox delivery and the configured sender. Record the hosted
result in task 02 before extending authentication to Seats.

`src/convex/auth.test.ts` tests public auth commands and protected identity reads
in memory, with email delivery stubbed. It covers wrong, expired, replaced,
wrong-email and reused codes, separate player identities, token refresh, revoked
sessions, and provider failure. `tests/auth.e2e.ts` drives the real browser adapter
and those backend functions through an in-memory transport, with real signed JWTs.
It checks code entry, resend, delivery failure, refresh/reopen persistence and
sign-out in Chromium, Pixel emulation, Firefox and iPhone WebKit emulation.
These checks do not prove hosted JWT configuration, DNS, real email delivery,
or physical-device behavior. Game and Seat recovery checks are described below.

```sh
bun run test:unit --project convex src/convex/auth.test.ts
# Build with the dummy URL before this command for fully isolated browser checks.
bunx playwright test tests/auth.e2e.ts
```

The adapter's peer ranges do not include the current SvelteKit 3, Convex Auth,
or convex-svelte versions. Keep it pinned and rerun the auth browser checks when
upgrading. The owner verified hosted email delivery and session return in
[the sign-in task](https://github.com/RafyTime/yard-bridge/issues/7).
Setup follows the [Convex Auth manual setup](https://labs.convex.dev/auth/setup/manual),
[email OTP guide](https://labs.convex.dev/auth/config/otps), and the
[adapter's client-only guide](https://github.com/mmailaender/convex-auth-svelte/blob/main/src/lib/svelte/README.md).

## Private games and rounds

After signing in, create a named private Game or reopen one from your unfinished
Games. A `?game=...` URL opens the same approved Seat for that account on another
device. Hosts obtain an invitation link from the lobby. An invitee can see the
Game name and request a Seat, but only the Host can approve or reject the request.
Approval persists for that account, and a table holds at most four Seats.

The Host can edit the core rules, expand detailed settings, or save a private
Rules configuration for another Game. Applying a configuration copies its values;
it does not change the source Game. The rules review shows current values,
defaults, and deviations. Every approved player must review the current rules;
Host edits clear everyone's readiness. Hand sizes range from two to nine cards
so the same 36-card deck supports four players.

Once two to four players are ready, the Host can start the first Round. The server
shuffles, chooses a starter, deals, and freezes the rules in one mutation. The
starter's final dealt card becomes the opening card. Each player sees only their
own hand, shared card counts, top card, and opening state. Reconnecting reads the
same persisted round, including moves already made. Players can play or draw
cards and respond to special-card effects. The game scores each round, shows the
results, and carries scores forward until the final standings.

`src/convex/games.test.ts`, `invitations.test.ts`, `gameRules.test.ts`, and
`rounds.test.ts` exercise authenticated public commands and authorized views.
`tests/auth.e2e.ts` drives sign-in through approval, rules review, Round start,
and reload using the real client adapter with an in-memory backend. It also
checks turn play, special-card effects, and English and Ukrainian phone layouts
against the in-memory backend.

## Quality checks and CI

From a clean checkout, install dependencies and browser engines for component and
browser tests, then run quality. For isolated frontend and in-memory backend
verification, use the dummy backend URL and leave the live smoke test disabled:

```sh
bun install --frozen-lockfile
bun run test:install
PUBLIC_CONVEX_URL=https://ci.invalid RUN_CONVEX_SMOKE=0 bun run quality
```

`quality` runs Vite+ formatting and correctness linting, retained ESLint rules,
frontend/backend/service-worker diagnostics, all three Vitest projects, and the
static build with standalone Playwright tests.
Each failing command stops verification. Vite+ and ESLint both reject warnings.
You can also run each gate separately:

Framework synchronization creates the `$app/tsconfig` base used by the frontend.
Library imports use the `#lib` package subpath declared in `package.json`, with
explicit file extensions; `components.json` uses the same generator aliases.
Frontend typechecks generate the ignored Paraglide modules first through
`bun run i18n:compile`, so they work on a clean checkout before running dev or build.

| Command                   | Check                                        |
| ------------------------- | -------------------------------------------- |
| `bun run format:check`    | Formatting of authored files                 |
| `bun run check:toolchain` | Vite+ formatting and correctness linting     |
| `bun run lint`            | Vite+ and ESLint with no warnings allowed    |
| `bun run check`           | Frontend, backend, and worker TypeScript     |
| `bun run test:unit`       | Unit, component, and in-memory backend tests |
| `bun run test:unit:watch` | Vitest watch mode                            |
| `bun run build`           | Static production build                      |
| `bun run test:e2e`        | Static build followed by browser tests       |

Use `bun run format` to apply formatting. `vite.config.ts` owns the Vite+ lint,
format, and test settings, including Svelte formatting and Tailwind class sorting
against `src/routes/layout.css`. It preserves tabs, single quotes, no trailing
commas, and a 100-column width. `eslint.config.js` retains the existing recommended
JavaScript/TypeScript and Svelte rules because Oxlint does not provide equivalent
Svelte template/navigation coverage. Vite+'s experimental TypeScript checker cannot
resolve Svelte's named component exports; Svelte diagnostics and the explicit
backend/worker TypeScript projects remain the authoritative type gates.

The pinned Vite+ release bundles Vite 8.3.3, Vitest 5.0.3, Oxlint 1.87.0, and Oxfmt
0.72.0. Vite's package alias and the Vite/Vitest overrides keep transitive users on
that same toolchain; the browser provider is also 5.0.3. The Svelte browser helper
3.1.0 supports this runner and uses asynchronous rendering. Standalone Playwright
remains separate from Vitest's browser component project.

Convex-generated files keep Convex's formatting, as do Inlang-generated project metadata and its README. Only the generic
shadcn Button is exempt from the navigation resolver rule; application links should
still use SvelteKit's `resolve()`.

`.github/workflows/ci.yml` runs these gates on pushes, pull requests, and manual
runs. It selects Bun from `package.json` and Node from `.node-version`, uses the locked
dependencies, installs Chromium, Firefox, WebKit and their Linux dependencies, and builds with
`PUBLIC_CONVEX_URL=https://ci.invalid`. Backend tests use `convex-test` in memory. CI has no deployment keys, does not sync Convex, and skips the live
counter test. The workflow will run once it is pushed to GitHub. To block merges
on failures, require the `Quality checks` status in your repository's branch rules.

## Convex connection check

Convex functions live in `src/convex/`. Run `bunx convex dev` while changing backend
code to sync it to your development deployment and regenerate the API types.
Run `bun run dev` in another terminal for the frontend. Frontend-only work can use
the already-running hosted deployment without the Convex watcher.

Set `PUBLIC_CONVEX_URL` in the ignored `.env.local` to your development deployment's
`.convex.cloud` URL. The frontend connects through `setupConvex` in the root layout.
That public URL is embedded in the static build; build each environment with its
own URL. Keep deployment credentials out of public environment variables.

The `/demo/convex` page has a temporary shared counter to verify the connection:

1. Open `/demo/convex` in two tabs and wait for the counter to load.
2. Click Increment counter in either tab. Both values should update.
3. Reload a tab. The saved count should remain.

`schema.ts` defines the `smokeCounters` table. `counter.increment` reads and writes
the count in one transaction. `counter.get` is the live query used by the page.
These demo endpoints are unauthenticated and intended for development. Remove the
counter, its table, and its smoke tests before the production release. They are not
the authorization pattern for Game commands. The demo copy is English only.

Run the isolated backend test with:

```sh
bun run test:unit --project convex
```

The browser smoke test is opt-in because it writes two increments to the configured
deployment. Use your development URL only. In PowerShell:

```powershell
$env:RUN_CONVEX_SMOKE = '1'
bun run build
bunx playwright test tests/convex-counter.e2e.ts
Remove-Item Env:RUN_CONVEX_SMOKE
```

The browser test previews the static app, verifies two-tab updates, and reloads to
check persistence. Ordinary browser test runs skip this live backend check.

## PWA baseline

The web app manifest uses the Railway domain's root path and standalone display mode.
Temporary PNG icons include 192px and 512px app icons, a maskable icon, and an
180px Apple touch icon. Their editable source is `static/icons/icon.svg`. Regenerate
the PNGs on Windows with `powershell -File scripts/generate-pwa-icons.ps1` after
updating the script's matching geometry.

SvelteKit 3 builds and registers `src/service-worker/index.ts` as a module worker
automatically in production. Its separate TypeScript project extends
`$app/tsconfig/service-worker`; `bun run check:worker` checks it explicitly.
It precaches build assets, static files, and prerendered pages, including generated
language variants. It serves those files from a cache specific to the build.
Paraglide chooses the locale from the URL, with English at `/`, Spanish at `/es`,
and Ukrainian at `/uk`, so cached pages have the same language as their URLs.
Backend requests and unknown routes use the network. This baseline does not store
Game data or queue offline commands.

To check the production behavior:

1. Run `bun run build`, then `bun run preview`.
2. Open the preview URL while online. In browser developer tools, check the manifest
   and wait for the service worker to activate.
3. Set the browser offline and reload. The app shell should still render. Also try
   a language variant or another prerendered page.
4. Restore the connection and test installation on the deployed HTTPS URL.
   On iPhone, use Safari's Add to Home Screen action.

Service workers require HTTPS or localhost. A new worker waits until tabs using
the previous worker close before activating, keeping cached HTML and assets from
the same build. Close all app tabs and reopen to use a waiting update. Clear site
data in developer tools if you want a fresh installation during testing.
