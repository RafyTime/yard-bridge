import { untrack } from 'svelte';
import { browser } from '$app/env';
import { skipWaitingMessage } from '#lib/skip-waiting.js';

/** Play that an update must not interrupt, from most to least specific. */
const blockers = ['unresolved-move', 'live-round'] as const;
export type UpdateBlocker = (typeof blockers)[number];
/** Why the latest attempt to apply the update did not go ahead. */
export type ApplyIssue = UpdateBlocker | 'failed';

// Every hold takes a shared Web Lock on one gate, and applying takes it exclusively only if it is
// free, so play starting in any tab either blocks the apply or waits until the handoff is done.
// A closed tab releases its locks on its own. A second shared lock per blocker only names which
// play blocked, for the explanation.
const gate = 'yard-bridge:play';
const labelLock = (blocker: UpdateBlocker) => `yard-bridge:play:${blocker}`;
const reloadChannelName = 'yard-bridge:update-reload';

// Degraded mode: without Web Locks (only very old browsers, such as Safari before 15.4) or when a
// hold's lock request fails, other tabs can't see this tab's play. Each tab then protects only
// itself: it applies only when its own play allows, and defers its own reload until that ends.
const locks: LockManager | undefined = browser ? navigator.locks : undefined;

// A takeover normally lands within a second; past this the apply attempt counts as failed.
const takeoverTimeout = 10_000;

type CheckResult = 'checking' | 'current' | 'downloading' | 'failed';

class Updates {
	#registration: Promise<ServiceWorkerRegistration> | undefined;
	/** Blockers this tab holds, one entry per hold. */
	#holds = $state<UpdateBlocker[]>([]);
	#reloadPending = false;
	/** The worker that served this page's build. */
	#controller: ServiceWorker | null = null;
	/** A waiting worker whose first skipWaiting attempt timed out; a retry recovers by reloading. */
	#failedWorker: ServiceWorker | null = null;
	#channel: BroadcastChannel | null = null;
	/** A newer build has installed and waits for a player to apply it. */
	ready = $state(false);
	/** The outcome of the latest manual check, until a build is ready. */
	checkResult = $state<CheckResult | null>(null);
	/** Why the latest attempt to apply the update did not go ahead; a fresh attempt retries. */
	applyIssue = $state<ApplyIssue | null>(null);
	applying = $state(false);
	/** This tab shows live play, so update notices stay out of the way. */
	readonly playing = $derived(this.#holds.length > 0);

	constructor() {
		if (!browser || !('serviceWorker' in navigator)) return;
		const { serviceWorker } = navigator;
		this.#controller = serviceWorker.controller;
		if ('BroadcastChannel' in window) {
			this.#channel = new BroadcastChannel(reloadChannelName);
			this.#channel.addEventListener('message', () => {
				this.#reloadPending = true;
				this.#reloadWhenFree();
			});
		}
		serviceWorker.addEventListener('controllerchange', () => {
			// A first visit gains a controller without a new build; only a takeover is an update.
			if (!this.#controller) {
				this.#controller = serviceWorker.controller;
				return;
			}
			// Whichever tab applied it, this tab adopts the new build on its current page, but not
			// in the middle of its own play: it reloads once that ends.
			this.#reloadPending = true;
			this.#reloadWhenFree();
		});
		this.#registration = serviceWorker.ready.then((registration) => {
			this.#watch(registration);
			return registration;
		});
		// Look for a new build on launch and whenever the app returns to the foreground.
		void this.#update().catch(warnUpdateFailed);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void this.#update().catch(warnUpdateFailed);
		});
	}

	/** A newer build took over, possibly before this tab's controllerchange event arrives. */
	#tookOver() {
		return (
			this.#reloadPending ||
			(this.#controller !== null && navigator.serviceWorker.controller !== this.#controller)
		);
	}

	#reloadWhenFree() {
		if (this.#reloadPending && untrack(() => this.#holds.length) === 0) location.reload();
	}

	#watch(registration: ServiceWorkerRegistration) {
		const track = (worker: ServiceWorker | null) => {
			if (!worker) return;
			const settle = () => {
				if (worker.state === 'installed' && navigator.serviceWorker.controller) this.ready = true;
				if (worker.state === 'redundant' && this.checkResult === 'downloading')
					this.checkResult = 'failed';
			};
			settle();
			worker.addEventListener('statechange', settle);
		};
		track(registration.waiting);
		track(registration.installing);
		registration.addEventListener('updatefound', () => track(registration.installing));
	}

	async #update() {
		if (!browser || !('serviceWorker' in navigator))
			throw new Error('This browser does not support app updates.');
		// Unlike `ready`, this settles even when the first worker never activates.
		const registration = await navigator.serviceWorker.getRegistration();
		if (!registration) throw new Error('No app worker is registered.');
		await registration.update();
		return registration.installing || registration.waiting ? 'downloading' : 'current';
	}

	/** Checks for a new build at the player's request. */
	async checkNow() {
		this.checkResult = 'checking';
		try {
			this.checkResult = await this.#update();
		} catch (error) {
			console.error('Update check failed', error);
			this.checkResult = 'failed';
		}
	}

	/** This tab's most specific play; in degraded mode it is all a tab can see. */
	#ownBlocker() {
		const held = untrack(() => this.#holds);
		return blockers.find((blocker) => held.includes(blocker)) ?? null;
	}

	/** Names the most specific play that holds the gate in another tab, for the explanation. */
	async #otherBlocker(): Promise<ApplyIssue> {
		const { held = [], pending = [] } = (await locks?.query()) ?? {};
		const names = [...held, ...pending].map((lock) => lock.name);
		// No named play means another tab holds the gate to apply the update itself.
		return blockers.find((blocker) => names.includes(labelLock(blocker))) ?? 'failed';
	}

	/** Applies the waiting build unless live play blocks it; then every tab reloads. */
	async apply() {
		this.applying = true;
		this.applyIssue = null;
		let handingOff = false;
		try {
			const waiting = (await this.#registration)?.waiting;
			if (!waiting) this.ready = false;
			else {
				const issue = this.#ownBlocker() ?? (await this.#takeOver(waiting));
				if (issue) this.applyIssue = issue;
				handingOff = !issue;
			}
		} catch (error) {
			console.error('Update could not be applied', error);
			this.applyIssue = 'failed';
		}
		// A handoff ends in a reload, or clears `applying` itself when it fails.
		if (!handingOff) this.applying = false;
	}

	/**
	 * Takes the gate exclusively if no tab plays, then asks the worker to take over. The gate stays
	 * taken until this tab reloads into the new build or the attempt fails, so play starting
	 * meanwhile waits for the handoff.
	 */
	async #takeOver(worker: ServiceWorker): Promise<ApplyIssue | null> {
		if (!locks) {
			void this.#handOff(worker);
			return null;
		}
		let free = false;
		await new Promise<void>((resolve, reject) => {
			locks
				.request(gate, { mode: 'exclusive', ifAvailable: true }, (lock) => {
					free = lock !== null;
					resolve();
					return free ? this.#handOff(worker) : undefined;
				})
				.catch(reject);
		});
		return free ? null : await this.#otherBlocker();
	}

	/** Resolves once the worker took over, or the attempt failed visibly. */
	#handOff(worker: ServiceWorker) {
		if (worker === this.#failedWorker) return this.#recoverTakeover(worker);
		const { serviceWorker } = navigator;
		// Resolving releases the gate. After a takeover this never resolves: the reload unloads this
		// tab and frees it, so play elsewhere waits until those tabs have seen the takeover too.
		return new Promise<void>((resolve) => {
			const stopWatching = () => {
				clearTimeout(timeout);
				worker.removeEventListener('statechange', onState);
				serviceWorker.removeEventListener('controllerchange', stopWatching);
			};
			// A worker that goes redundant or stays waiting ends the attempt visibly.
			const fail = () => {
				stopWatching();
				resolve();
				if (worker.state === 'activating' || worker.state === 'activated') return;
				if (worker.state === 'installed') this.#failedWorker = worker;
				console.error('Update did not take over', worker.state);
				this.applyIssue = 'failed';
				this.applying = false;
			};
			const onState = () => {
				if (worker.state === 'redundant') fail();
			};
			const timeout = setTimeout(fail, takeoverTimeout);
			worker.addEventListener('statechange', onState);
			// The controller change reloads every tab.
			serviceWorker.addEventListener('controllerchange', stopWatching);
			worker.postMessage(skipWaitingMessage);
		});
	}

	/**
	 * Recovers when a waiting worker stays wedged in `installed` after `skipWaiting()` (for example
	 * when Chromium's speculative warm-up restarts the stopping active worker and ignores further
	 * `skipWaiting()` calls). Unregisters only when the origin is reachable so offline shells stay
	 * intact, then reloads every open tab into the new build.
	 */
	async #recoverTakeover(worker: ServiceWorker) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), takeoverTimeout);
		try {
			const probe = await fetch(worker.scriptURL, {
				cache: 'no-store',
				signal: controller.signal
			});
			if (!probe.ok) throw new Error(`Service worker check answered ${probe.status}`);
			const registration = await this.#registration;
			await registration?.unregister();
			clearTimeout(timeout);
			this.#channel?.postMessage('reload');
			location.reload();
			await new Promise<never>(() => {});
		} catch (error) {
			console.error('Update recovery failed', error);
			this.applyIssue = 'failed';
			this.applying = false;
		} finally {
			clearTimeout(timeout);
		}
	}

	/**
	 * Blocks updates in every tab until the returned release runs; use it as an effect's cleanup.
	 */
	hold(blocker: UpdateBlocker) {
		return this.#hold(blocker).release;
	}

	/**
	 * Blocks updates in every tab while `work` runs, whether or not its caller stays mounted. During
	 * an update handoff it waits for the gate first; if the update lands meanwhile, `work` never
	 * runs and the tab reloads into the new build instead.
	 */
	async holdDuring<T>(blocker: UpdateBlocker, work: () => Promise<T>): Promise<T> {
		const { granted, release } = this.#hold(blocker);
		try {
			if (!(await granted)) return await new Promise<never>(() => {});
			return await work();
		} finally {
			release();
		}
	}

	/**
	 * Takes a shared hold on the gate. The hold counts for this tab only once the gate is granted,
	 * so play shown during a handoff doesn't keep this tab on the old build. `granted` resolves
	 * false when a newer build took over first and this tab is about to reload.
	 */
	#hold(blocker: UpdateBlocker) {
		if (!browser) return { granted: Promise.resolve(true), release: () => {} };
		let free = () => {};
		const released = new Promise<void>((resolve) => (free = resolve));
		let done = false;
		let counted = false;
		let grant: (ok: boolean) => void = () => {};
		const granted = new Promise<boolean>((resolve) => (grant = resolve));
		const onGrant = () => {
			if (done || this.#tookOver()) return grant(false);
			// Effects call this, so the holds must not become one of their dependencies.
			untrack(() => this.#holds.push(blocker));
			counted = true;
			grant(true);
		};
		const degrade = (error: unknown) => {
			console.error(`Update blocker ${blocker} is visible to this tab only`, error);
			onGrant();
		};
		if (!locks) onGrant();
		else {
			void locks
				.request(gate, { mode: 'shared' }, () => {
					onGrant();
					return released;
				})
				.catch(degrade);
			void locks
				.request(labelLock(blocker), { mode: 'shared' }, () => released)
				.catch((error: unknown) =>
					console.error(`Update blocker ${blocker} can't name itself to other tabs`, error)
				);
		}
		const release = () => {
			if (done) return;
			done = true;
			free();
			if (counted) untrack(() => this.#holds.splice(this.#holds.indexOf(blocker), 1));
			this.#reloadWhenFree();
		};
		return { granted, release };
	}
}

// Background checks fail quietly offline; the next launch or foreground return tries again.
function warnUpdateFailed(error: unknown) {
	console.warn('Update check failed', error);
}

export const updates = new Updates();
