import type { BrowserContext } from '@playwright/test';
import { AsyncLocalStorage } from 'node:async_hooks';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { ConvexError, type Value } from 'convex/values';
import { exportPKCS8, generateKeyPair, jwtVerify } from 'jose';
import schema from '../../src/convex/schema';
import { scriptedMath } from './controlled-random';

// Exercise the real browser adapter and public backend functions without a hosted deployment.
// Only the Convex wire transport and Resend delivery are replaced.
export async function authBackend(context: BrowserContext) {
	const keys = await generateKeyPair('RS256', { extractable: true });
	const issuer = 'https://auth-test.convex.site';
	const environment = {
		JWT_PRIVATE_KEY: await exportPKCS8(keys.privateKey),
		CONVEX_SITE_URL: issuer,
		SITE_URL: 'http://localhost:4173',
		AUTH_RESEND_KEY: 'test-key',
		AUTH_EMAIL_FROM: 'Yard Bridge <signin@example.com>'
	};
	const previousEnvironment = Object.fromEntries(
		Object.keys(environment).map((key) => [key, process.env[key]])
	);
	Object.assign(process.env, environment);
	const backend = convexTest(schema, {
		'./_generated/server.js': () => import('../../src/convex/_generated/server.js'),
		'./auth.ts': () => import('../../src/convex/auth'),
		'./players.ts': () => import('../../src/convex/players'),
		'./games.ts': () => import('../../src/convex/games'),
		'./gameRules.ts': () => import('../../src/convex/gameRules'),
		'./rounds.ts': () => import('../../src/convex/rounds'),
		'./interventions.ts': () => import('../../src/convex/interventions')
	});
	let code = '';
	let deliveryFails = false;
	let dropNextAction = false;
	let deliveryPause: Promise<void> | undefined;
	let mutationPause: { udfPath: string; until: Promise<void> } | undefined;
	let queryPause: { udfPath: string; reached: () => void; until: Promise<void> } | undefined;
	// Only a scripted Round start sees the scripted randomness; Playwright keeps the real Math.
	const originalMath = globalThis.Math;
	const startRandom = new AsyncLocalStorage<Math>();
	let nextStartMath: Math | undefined;
	globalThis.Math = Object.create(originalMath, {
		random: { value: () => (startRandom.getStore() ?? originalMath).random() }
	});
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		if (String(input) !== 'https://api.resend.com/emails') return originalFetch(input, init);
		const pause = deliveryPause;
		deliveryPause = undefined;
		await pause;
		if (deliveryFails) return new Response(null, { status: 503 });
		const email: { text: string } = JSON.parse(String(init?.body));
		code = email.text.match(/\b\d{6}\b/)![0];
		return Response.json({ id: 'test-email' });
	};

	const refreshPeers = new Set<() => void>();
	// Each socket's pending message work, and how many calls each mutation has received.
	const socketWork = new Set<() => Promise<void>>();
	const mutationCalls = new Map<string, number>();
	// While unreachable, open connections drop and new ones close at once, as on a lost network.
	let reachable = true;
	const openSockets = new Set<() => void>();
	await context.routeWebSocket(/\/api\/.*\/sync/, (socket) => {
		if (!reachable) {
			void socket.close();
			return;
		}
		let identity: { subject: string; issuer: string } | null = null;
		let version = { querySet: 0, identity: 0, ts: 'AAAAAAAAAAA=' };
		let clock = 0n;
		const queries = new Map<number, { path: string; args: Record<string, Value> }>();
		const session = () => (identity ? backend.withIdentity(identity) : backend);
		async function transition(querySet = version.querySet, identityVersion = version.identity) {
			const modifications = await Promise.all(
				[...queries].map(async ([queryId, { path, args }]) => {
					try {
						const value = await session().query(makeFunctionReference<'query'>(path), args);
						return { type: 'QueryUpdated', queryId, value, logLines: [], journal: null };
					} catch (error) {
						// A ConvexError's data reaches the client, as a deployment sends it.
						return {
							type: 'QueryFailed',
							queryId,
							errorMessage: String(error),
							...(error instanceof ConvexError && { errorData: error.data }),
							logLines: [],
							journal: null
						};
					}
				})
			);
			const bytes = Buffer.alloc(8);
			bytes.writeBigUInt64LE(++clock);
			const endVersion = { querySet, identity: identityVersion, ts: bytes.toString('base64') };
			socket.send(
				JSON.stringify({ type: 'Transition', startVersion: version, endVersion, modifications })
			);
			version = endVersion;
		}
		// Serialize messages so auth acknowledgment and query versions retain wire order.
		let work = Promise.resolve();
		const refresh = () => {
			work = work.then(() => transition()).catch(() => {});
		};
		const pending = () => work;
		refreshPeers.add(refresh);
		socketWork.add(pending);
		// A closed socket's work still counts until it finishes, so `settled` waits for it.
		const forget = () => {
			openSockets.delete(close);
			refreshPeers.delete(refresh);
			void pending().finally(() => socketWork.delete(pending));
		};
		const close = () => {
			forget();
			void socket.close();
		};
		openSockets.add(close);
		socket.onClose(forget);
		socket.onMessage((raw) => {
			const received: ClientMessage = JSON.parse(String(raw));
			if (received.type === 'Mutation')
				mutationCalls.set(received.udfPath, (mutationCalls.get(received.udfPath) ?? 0) + 1);
			work = work
				.then(async () => {
					const message: ClientMessage = JSON.parse(String(raw));
					if (message.type === 'Authenticate') {
						identity = null;
						if (message.tokenType === 'User') {
							const { payload } = await jwtVerify(message.value, keys.publicKey, {
								issuer,
								audience: 'convex'
							});
							identity = { subject: payload.sub!, issuer };
						}
						await transition(version.querySet, message.baseVersion + 1);
					} else if (message.type === 'ModifyQuerySet') {
						const pause = queryPause;
						if (
							message.modifications.some(
								(change) => change.type === 'Add' && change.udfPath === pause?.udfPath
							)
						) {
							queryPause = undefined;
							pause!.reached();
							await pause!.until;
						}
						for (const modification of message.modifications) {
							if (modification.type === 'Add')
								queries.set(modification.queryId, {
									path: modification.udfPath,
									args: modification.args[0]
								});
							else queries.delete(modification.queryId);
						}
						await transition(message.newVersion);
					} else if (message.type === 'Mutation') {
						try {
							if (message.udfPath === mutationPause?.udfPath) {
								const { until } = mutationPause;
								mutationPause = undefined;
								await until;
							}
							const startMath = message.udfPath === 'rounds:start' ? nextStartMath : undefined;
							if (startMath) nextStartMath = undefined;
							const run = () =>
								session().mutation(
									makeFunctionReference<'mutation'>(message.udfPath),
									message.args[0]
								);
							const result = startMath ? await startRandom.run(startMath, run) : await run();
							await transition();
							socket.send(
								JSON.stringify({
									type: 'MutationResponse',
									requestId: message.requestId,
									success: true,
									result,
									ts: version.ts,
									logLines: []
								})
							);
							await transition();
							for (const peer of refreshPeers) if (peer !== refresh) peer();
						} catch (error) {
							socket.send(
								JSON.stringify({
									type: 'MutationResponse',
									requestId: message.requestId,
									success: false,
									result: String(error),
									logLines: []
								})
							);
						}
					} else if (message.type === 'Action') {
						if (dropNextAction) {
							dropNextAction = false;
							socket.close();
							return;
						}
						try {
							const result = await session().action(
								makeFunctionReference<'action'>(message.udfPath),
								message.args[0]
							);
							socket.send(
								JSON.stringify({
									type: 'ActionResponse',
									requestId: message.requestId,
									success: true,
									result,
									logLines: []
								})
							);
						} catch {
							socket.send(
								JSON.stringify({
									type: 'ActionResponse',
									requestId: message.requestId,
									success: false,
									result: 'Could not complete sign-in',
									logLines: []
								})
							);
						}
					}
				})
				.catch((error) => socket.close({ code: 1011, reason: String(error) }));
		});
	});
	return {
		get code() {
			return code;
		},
		// Holds the next call to `udfPath` (and, in wire order, every message after it) until resumed.
		pauseNextMutation(udfPath: string) {
			let resume = () => {};
			mutationPause = {
				udfPath,
				until: new Promise<void>((resolve) => {
					resume = resolve;
				})
			};
			return () => resume();
		},
		/**
		 * Holds the next subscription to `udfPath` (and, in wire order, every message after it) until
		 * resumed; `reached` resolves once the client asked for it.
		 */
		pauseNextQuery(udfPath: string) {
			let reached = () => {};
			let resume = () => {};
			const held = new Promise<void>((resolve) => (reached = resolve));
			queryPause = { udfPath, reached, until: new Promise<void>((resolve) => (resume = resolve)) };
			return { held, resume };
		},
		// Changes data directly, for states no public command reaches, and pushes it to every client.
		async edit(change: Parameters<typeof backend.run>[0]) {
			await backend.run(change);
			for (const peer of refreshPeers) peer();
		},
		mutationCalls(udfPath: string) {
			return mutationCalls.get(udfPath) ?? 0;
		},
		// Resolves once every message received so far has been answered.
		async settled() {
			await Promise.all([...socketWork].map((pending) => pending()));
		},
		pauseNextDelivery() {
			let resume = () => {};
			deliveryPause = new Promise<void>((resolve) => {
				resume = resolve;
			});
			return () => resume();
		},
		// Scripts Math.random for the next Round start; see `shuffleValues` and `choice`.
		scriptNextRound(values: readonly number[]) {
			nextStartMath = scriptedMath(values);
		},
		failDelivery() {
			deliveryFails = true;
		},
		// Drops every connection and refuses new ones until `reconnect`.
		disconnect() {
			reachable = false;
			for (const close of openSockets) close();
		},
		reconnect() {
			reachable = true;
		},
		// Drops the connection instead of answering the next action, as a flaky network would.
		dropNextAction() {
			dropNextAction = true;
		},
		restore() {
			globalThis.fetch = originalFetch;
			globalThis.Math = originalMath;
			for (const [key, value] of Object.entries(previousEnvironment)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
		}
	};
}

type ClientMessage =
	| { type: 'Connect' | 'Event' }
	| { type: 'Authenticate'; tokenType: 'User'; value: string; baseVersion: number }
	| { type: 'Authenticate'; tokenType: 'None'; baseVersion: number }
	| {
			type: 'ModifyQuerySet';
			newVersion: number;
			modifications: Array<
				| { type: 'Add'; queryId: number; udfPath: string; args: [Record<string, Value>] }
				| { type: 'Remove'; queryId: number }
			>;
	  }
	| {
			type: 'Action' | 'Mutation';
			requestId: number;
			udfPath: string;
			args: [Record<string, Value>];
	  };
