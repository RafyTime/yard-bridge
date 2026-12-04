import { untrack } from 'svelte';
import { browser } from '$app/env';
import { skipWaitingMessage } from './skip-waiting';

/** Play that an update must not interrupt, from most to least specific. */
const blockers = ['unresolved-move', 'live-round'] as const;
export type UpdateBlocker = (typeof blockers)[number];
/** Why the latest attempt to apply the update did not go ahead. */
export type ApplyIssue = UpdateBlocker | 'failed';

// Tabs hold a shared Web Lock per blocker while it applies, so any tab can see every tab's play
// and a closed tab releases its locks on its own.
const lockName = (blocker: UpdateBlocker) => `yard-bridge:${blocker}`;

// Browsers without Web Locks (Safari before 15.4) can't see other tabs' play. Blocking then fails
// safe per tab: a tab only applies the update when its own play allows, and every tab defers its
// reload until its own play ends.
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
			// in the middle of play that started after the apply checked: it reloads once that ends.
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
		const registration = await this.#registration;
		if (!registration) throw new Error('This browser does not support app updates.');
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

	/** The most specific play in any tab, or this tab alone without Web Locks, that blocks it. */
	async #blocker() {
		const { held = [], pending = [] } = (await locks?.query()) ?? {};
		const names = [
			...untrack(() => this.#holds).map(lockName),
			...[...held, ...pending].map((lock) => lock.name)
		];
		return blockers.find((blocker) => names.includes(lockName(blocker))) ?? null;
	}

	/** Applies the waiting build unless live play blocks it; then every tab reloads. */
	async apply() {
		this.applying = true;
		this.applyIssue = null;
		let waiting: ServiceWorker | null | undefined;
		try {
			waiting = (await this.#registration)?.waiting;
			if (waiting) this.applyIssue = await this.#blocker();
		} catch (error) {
			console.error('Update could not be applied', error);
			this.applyIssue = 'failed';
		}
		if (!waiting || this.applyIssue) {
			if (!waiting) this.ready = false;
			this.applying = false;
			return;
		}
		// Taking over fires the controller change that reloads every tab; a worker that goes
		// redundant or stays waiting ends the attempt visibly instead.
		const worker = waiting;
		const fail = () => {
			clearTimeout(timeout);
			worker.removeEventListener('statechange', onState);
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
		worker.postMessage(skipWaitingMessage);
	}

	/**
	 * Blocks updates in every tab until the returned release runs; use it as an effect's cleanup.
	 */
	hold(blocker: UpdateBlocker) {
		if (!browser) return () => {};
		let release = () => {};
		const released = new Promise<void>((resolve) => (release = resolve));
		void locks
			?.request(lockName(blocker), { mode: 'shared' }, () => released)
			.catch((error: unknown) => console.warn('Update blocker lock failed', error));
		// Effects call this, so the holds must not become one of their dependencies.
		untrack(() => this.#holds.push(blocker));
		return () => {
			untrack(() => this.#holds.splice(this.#holds.indexOf(blocker), 1));
			release();
			this.#reloadWhenFree();
		};
	}
}

// Background checks fail quietly offline; the next launch or foreground return tries again.
function warnUpdateFailed(error: unknown) {
	console.warn('Update check failed', error);
}

export const updates = new Updates();
