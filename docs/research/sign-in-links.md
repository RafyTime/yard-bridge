# Email sign-in links

[Research #49](https://github.com/RafyTime/yard-bridge/issues/49) and
[implementation #65](https://github.com/RafyTime/yard-bridge/issues/65).
Checked 2 December 2026 against Yard Bridge commit
`c3518e0dcca736142a95986baf05734880aea3d1`. Both issues had empty comment lists.

## Recommendation

Keep the six-digit code and close #65 as `wontfix` as written. Convex Auth can
sign a player in from an email link, but its built-in link and the typed code
use the same one-time credential. A successful click in the phone browser
would spend the code the player still needs in a storage-isolated installed
app. Yard Bridge's existing provider also requires the email address, which
the adapter's automatic URL flow omits. Dropping that check would weaken the
six-digit flow. [Convex Auth OTP guide](https://labs.convex.dev/auth/config/otps#add-sign-in-form) ·
[Verification and consumption, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/verifyCodeAndSignIn.ts#L120-L207) ·
[Svelte adapter URL handling, 0.1.4](https://unpkg.com/@mmailaender/convex-auth-svelte@0.1.4/dist/svelte/client.svelte.js).

## Versions and source of truth

[package.json](../../package.json) and [bun.lock](../../bun.lock) resolve
`@convex-dev/auth` **0.0.96**, `@mmailaender/convex-auth-svelte` **0.1.4**,
`convex` **1.51.0**, `convex-svelte` **0.14.0**, and `@auth/core`
**0.41.3**. The installed package versions match these resolutions. The
downloaded Auth and adapter archives match the lockfile's SHA-512 digests.
Convex Auth's publish metadata records Git commit
`7eab86015b09cf91ac36a359beaaa4036aa24cc1`. Adapter citations point to the
published package's compiled Svelte entry points. The adapter declares peers
on Auth `^0.0.87`, Auth.js `^0.37.0`, and `convex-svelte` `^0.0.12`,
so the repo's resolutions are outside those declared ranges. The findings
below come from the pinned code. Runtime compatibility with a new link path
would still need an integration test. [Convex Auth registry metadata](https://registry.npmjs.org/@convex-dev/auth/0.0.96) ·
[Svelte adapter registry metadata](https://registry.npmjs.org/@mmailaender/convex-auth-svelte/0.1.4).

## Can the email send a working link?

Yes. On issuance, Convex Auth calls `sendVerificationRequest` with
`identifier`, `token`, `expires`, and a `url` containing that same token as
`code`. The destination defaults to `SITE_URL` and can be set using
`redirectTo` subject to redirect validation. Yard Bridge's custom
`resend-otp` provider generates six decimal digits, sets a 15-minute
lifetime, and renders only the token in the Resend message.
[Magic Links guide](https://labs.convex.dev/auth/config/email) ·
[Issuance, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/signIn.ts#L124-L170) ·
[Redirect validation, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/redirects.ts#L4-L34) ·
[Email provider in this repo](../../src/convex/emailCode.ts).

Yard Bridge calls `setupConvexAuth` from its root layout using the adapter's
browser Svelte entry point. On mount, the adapter's URL effect reads and
removes `code`, reads and clears any stored OAuth verifier, then calls
`auth:signIn` without a provider or email. On success it stores the returned
access and refresh tokens in the opening browser's local storage. Convex Auth
looks up the provider from the stored token and still runs its authorization
check. Yard Bridge's standard `Email()` check requires the matching email,
so simply inserting the supplied URL in the message would fail even in the
original browser. In a fresh browser, the failure leaves the player at the
regular email-entry screen. The adapter logs the failure without furnishing
the app a link-specific error. The existing typed-code form passes the
provider, email, and code. [Root layout](../../src/routes/+layout.svelte) ·
[Root page](../../src/routes/+page.svelte) ·
[Typed-code form](../../src/lib/components/sign-in.svelte) ·
[Adapter setup](https://unpkg.com/@mmailaender/convex-auth-svelte@0.1.4/dist/svelte/index.svelte.js) ·
[Adapter client, URL effect and verification](https://unpkg.com/@mmailaender/convex-auth-svelte@0.1.4/dist/svelte/client.svelte.js) ·
[Providerless redemption, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/signIn.ts#L54-L71) ·
[Default Email authorization, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/providers/Email.ts#L34-L59).

## Where would the player be signed in?

A correctly configured email magic link can work in a different device,
browser, or clean browser profile. Email issuance stores no OAuth verifier
and needs no sign-in state from the requester. The redeeming context must
match the email flow's absent verifier. A stale OAuth verifier in that
context can cause a mismatch in the adapter's automatic path. On success,
the opening context gets the session and shows the signed-in Yard Bridge
screen. The original code form can stay open and unsigned-in across
isolated storage. Tabs that share the same origin and local storage can
sync the access token through the adapter's storage listener.
[Email issuance, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/createVerificationCode.ts#L89-L111) ·
[Verifier check, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/verifyCodeAndSignIn.ts#L120-L142) ·
[Adapter client, token storage and cross-tab sync](https://unpkg.com/@mmailaender/convex-auth-svelte@0.1.4/dist/svelte/client.svelte.js) ·
[Root page](../../src/routes/+page.svelte).

Yard Bridge's manifest requests standalone display. If a mail app opens
the link in a browser with storage separate from the installed PWA, the
browser can sign in while the installed app still asks for a code. Apple
documents separate browser and Home Screen web app storage on iOS. Link
routing and storage sharing can vary by platform, browser, and mail app,
so the fact that the URL is in manifest scope cannot guarantee handoff.
If a link is ever added, keep the code prominent and put the choice in the
email before redemption: “To sign in to the installed Yard Bridge app or
another device, enter the code there. The link signs you in where it opens.
Each email can be used once.” After a successful redemption elsewhere,
the player needs a fresh code for an isolated app or device.
[Web app manifest](../../static/manifest.webmanifest) ·
[Apple WWDC23 talk on Home Screen web app storage](https://developer.apple.com/videos/play/wwdc2023/10120/?time=190).

## What happens to the code?

- A successful link redemption deletes the shared verification record.
  A typed code used first also spends the corresponding link. Requesting
  a new code replaces the pending credential for that provider account.
  An invalid email or verifier leaves a still-valid record intact in this
  version. The expiry branch deletes expired records.
  [Issuance and replacement, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/createVerificationCode.ts#L89-L111) ·
  [Validation and consumption, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/verifyCodeAndSignIn.ts#L120-L207).
- Keep the matching-email check. Convex Auth's failure limiter is keyed by
  the supplied email or phone, and the automatic URL exchange supplies
  neither. A six-digit token is unsuitable as a standalone bearer
  credential. The default generated token for a magic link is 32
  alphanumeric characters. Yard Bridge sets the per-email failure budget
  to five. [Email provider guidance, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/providers/Email.ts#L10-L32) ·
  [Default generator, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/signIn.ts#L124-L131) ·
  [Rate-limit conditions, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/verifyCodeAndSignIn.ts#L41-L71) ·
  [Yard Bridge auth settings](../../src/convex/auth.ts).
- Automatic redemption also adds accidental-use risk. A plain HTTP fetch
  of Yard Bridge's page does not run the Svelte effect. A preview or
  scanner that executes the page and reaches the exchange could spend a
  usable link. Convex Auth also documents the risk of signing someone into
  an unintended account and recommends showing the destination email and
  requiring confirmation before redemption.
  [Svelte URL handling](https://unpkg.com/@mmailaender/convex-auth-svelte@0.1.4/dist/svelte/client.svelte.js) ·
  [Microsoft Safe Links scanning and rewriting](https://learn.microsoft.com/en-us/defender-office-365/safe-links-about) ·
  [Convex Auth magic-link security guidance](https://labs.convex.dev/auth/config/email#security-preventing-session-fixation-or-phishing).

## If #65 is revised

If a second tap is acceptable, Convex Auth documents a confirmation screen
that receives the token and email outside the adapter's reserved `code`
parameter. It displays the account and exchanges the token through the
existing email-and-code method only on confirmation. This retains the
email check and rate limit and leaves the code usable when someone merely
visits the page. A successful confirmation still spends the code.
Provide a way back to code entry and a clear prompt to request a new email
when the credential has already been used or expired. A link that leaves
the code usable after successful redemption would require separately issued
credentials. The built-in send callback produces just one verification
record per provider account, so a separate credential design would also
need an account-linking and lifecycle decision.
[Convex Auth confirmation flow](https://labs.convex.dev/auth/config/email#security-preventing-session-fixation-or-phishing) ·
[Verification record creation, 0.0.96](https://github.com/get-convex/convex-auth/blob/7eab86015b09cf91ac36a359beaaa4036aa24cc1/src/server/implementation/mutations/createVerificationCode.ts#L40-L73).

For a revised ticket, extend the isolated Playwright auth fixture to capture
the delivered URL as well as the digits. Request the email in one browser
context, open the URL in another, and assert successful sign-in on
confirmation in the opening context. Cover opening without confirming,
successful redemption spending the typed code, and recovery with a fresh
code. Check installed-app behavior on actual phones since isolated browser
contexts only model separate storage.
[Auth backend fixture](../../tests/fixtures/auth-backend.ts) ·
[Existing code sign-in test](../../tests/auth.e2e.ts).

The link findings come from source review. Live deployment, real email
delivery, link redemption in a browser, and installed-phone behavior remain
unverified.
