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
		// A first visit gains a controller without a new build; only a takeover is an update.
		let controlled = serviceWorker.controller !== null;
		serviceWorker.addEventListener('controllerchange', () => {
			// Whichever tab applied it, this tab adopts the new build on its current page, but not
			// in the middle of its own play: it reloads once that ends.
			if (controlled) {
				this.#reloadPending = true;
				this.#reloadWhenFree();
			}
			controlled = true;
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
	 * taken until the takeover lands or fails, so play starting meanwhile waits for the handoff.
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
		const { serviceWorker } = navigator;
		return new Promise<void>((resolve) => {
			const end = () => {
				clearTimeout(timeout);
				worker.removeEventListener('statechange', onState);
				serviceWorker.removeEventListener('controllerchange', end);
				resolve();
			};
			// A worker that goes redundant or stays waiting ends the attempt visibly.
			const fail = () => {
				end();
				if (worker.state === 'activating' || worker.state === 'activated') return;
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
			serviceWorker.addEventListener('controllerchange', end);
			worker.postMessage(skipWaitingMessage);
		});
	}

	/**
	 * Blocks updates in every tab until the returned release runs; use it as an effect's cleanup.
	 */
	hold(blocker: UpdateBlocker) {
		if (!browser) return () => {};
		let release = () => {};
		const released = new Promise<void>((resolve) => (release = resolve));
		for (const name of [gate, labelLock(blocker)]) {
			void locks
				?.request(name, { mode: 'shared' }, () => released)
				.catch((error: unknown) =>
					console.error(`Update blocker ${blocker} is visible to this tab only`, error)
				);
		}
		// Effects call this, so the holds must not become one of their dependencies.
		untrack(() => this.#holds.push(blocker));
		return () => {
			untrack(() => this.#holds.splice(this.#holds.indexOf(blocker), 1));
			release();
			this.#reloadWhenFree();
		};
	}

	/** Blocks updates in every tab while `work` runs, whether or not its caller stays mounted. */
	async holdDuring<T>(blocker: UpdateBlocker, work: () => Promise<T>) {
		const release = this.hold(blocker);
		try {
			return await work();
		} finally {
			release();
		}
	}
}

// Background checks fail quietly offline; the next launch or foreground return tries again.
function warnUpdateFailed(error: unknown) {
	console.warn('Update check failed', error);
}

export const updates = new Updates();
