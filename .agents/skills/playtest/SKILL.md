---
name: playtest
description: Run a hands-on Yard Bridge playtest anytime, on its own or to check a change. Verify the build and backend, play together, and triage what both players observed.
---

# Playtest Yard Bridge

## Set up the session

- Agree on the flow to try, who Hosts and who joins, the devices and app surfaces to use, and when to stop. Use the affected device or installed app when available. Record any substitution, such as a browser emulating a phone.
- For a playtest of current work, use the branch build or its preview. If the Railway preview requires an open PR, get the usual approval to push and open it first. If the playtest is an agreed merge gate, complete it and resolve the agreed blockers before merging.
- For a standalone playtest, agree on the build with the player. Production is an option when the user chooses it. Name the target before using it and stick to normal player actions there.
- Use a disposable Game and separate test accounts and sessions. If a player needs to provide a one-time code, use private secret entry. Keep codes, credentials, and session details out of chat, notes, and recordings.

## Verify readiness

- Confirm the frontend build and its Convex target. Railway can serve the new frontend while Convex still runs older functions. See [deployment and operations](../../../docs/deployment.md) for the current setup.
- Before settling into play, exercise a real Game action on the chosen build and verify it reaches the other session. For example, request a Seat and confirm the Host sees it, or draw a card and confirm the other player sees the public state update. Include an action that exercises the changed backend path when relevant. Treat sign-in or a page load as a separate check.
- If a backend error blocks readiness, capture the failing action and error. For a shared development or preview backend, name the target and get approval before syncing it. Retry the same action after an approved repair. Report the session as blocked if the action still fails or the required target or sessions are unavailable.

## Play and compare notes

- Play through the agreed flow as normal players. Take notes independently and pause for anything that prevents play. Record the role, device, steps, and observed behavior when they matter to reproduction.
- Combine both sets of notes after play. Deduplicate shared findings and preserve differences between player perspectives. If the session covers current work, agree which blockers and small in-scope fixes belong in that change. Capture the remaining findings for follow-up. Recheck approved fixes through the affected Game flow.
- Report the build and surfaces exercised, what passed or was blocked, and the agreed fixes and follow-ups. For an approved follow-up issue, use the repo's [issue tracker guidance](../../../docs/agents/issue-tracker.md) and [triage labels](../../../docs/agents/triage-labels.md).
