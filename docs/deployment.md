# Deployment and operations

## Hosted playtest

Railway serves the SvelteKit static build with Caddy. It deploys `main` after CI
passes. The playtest currently uses a shared Convex development backend. CI and
Railway do not sync Convex functions.

The Railway service uses Railpack in EU West with Serverless and Wait for CI
enabled. Its build command is `bun run build`, which calls the pinned `vp build`.
The start command is empty and the domain targets port 8080. If a CI failure
causes Railway to skip a preview and a later rerun passes, redeploy the preview
from Railway to refresh its status.

```dotenv
PUBLIC_CONVEX_URL=https://your-development-deployment.convex.cloud
RAILPACK_SPA_OUTPUT_DIR=build
PORT=8080
```

The build embeds `PUBLIC_CONVEX_URL`. Rebuild the frontend when the URL changes.
Keep credentials in the backend's environment settings.

Before a production release, provision separate preview and production backends
and set up and test off-site backups.

## Email-code sign-in

Resend sends from the verified `mail.rafy.dev` domain. Set these variables on the
target Convex deployment.

- `AUTH_RESEND_KEY` and `AUTH_EMAIL_FROM` for the verified sender.
- `SITE_URL` for the frontend origin.
- `JWT_PRIVATE_KEY` and `JWKS` for session signing. Generate a matching pair with
  `vp node scripts/generate-auth-keys.mjs > .env.auth.local` and copy both values into
  Convex. Omit the dotenv quotes around the private key. Rotating the pair
  invalidates existing access tokens.

After an authorized backend sync, check real code delivery, sign-in, and session
return on the hosted app. The isolated test suite stubs email delivery.
See the [sender-domain task](https://github.com/RafyTime/yard-bridge/issues/24)
for domain and Resend setup history.

## PWA release checks

The service worker caches the app shell in English, Spanish, and Ukrainian.
Offline, players can read their profile, recent Games and the last opened Game; every
command requires a connection. On the hosted HTTPS origin, check
installation and offline reload in each locale. Close all app tabs before reopening
to verify a service-worker update. Check that the app also opens after Railway
sleeps.
