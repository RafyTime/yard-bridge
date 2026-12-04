import { untrack } from 'svelte';
import { browser } from '$app/env';
import { skipWaitingMessage } from './skip-waiting';

/** Play that an update must not interrupt, from most to least specific. */
const blockers = ['move', 'round'] as const;
export type UpdateBlocker = (typeof blockers)[number];

// Tabs hold a shared Web Lock per blocker while it applies, so any tab can see every tab's play
// and a closed tab releases its locks on its own.
const lockNames = {
	move: 'yard-bridge:unresolved-move',
	round: 'yard-bridge:live-round'
} satisfies Record<UpdateBlocker, string>;

type CheckResult = 'checking' | 'current' | 'downloading' | 'failed';

class Updates {
	#registration: Promise<ServiceWorkerRegistration> | undefined;
	#holds = $state(0);
	/** A newer build has installed and waits for a player to apply it. */
	ready = $state(false);
	/** The outcome of the latest manual check, until a build is ready. */
	check = $state<CheckResult | null>(null);
	/** Why the latest attempt to apply the update waited; a fresh attempt checks again. */
	blocker = $state<UpdateBlocker | null>(null);
	applying = $state(false);
	/** This tab shows live play, so update notices stay out of the way. */
	readonly playing = $derived(this.#holds > 0);

	constructor() {
		if (!browser || !('serviceWorker' in navigator)) return;
		const { serviceWorker } = navigator;
		// A first visit gains a controller without a new build; only a takeover is an update.
		let controlled = serviceWorker.controller !== null;
		serviceWorker.addEventListener('controllerchange', () => {
			// Whichever tab applied it, this tab adopts the new build on its current page.
			if (controlled) location.reload();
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

	#watch(registration: ServiceWorkerRegistration) {
		const track = (worker: ServiceWorker | null) => {
			if (!worker) return;
			const settle = () => {
				if (worker.state === 'installed' && navigator.serviceWorker.controller) this.ready = true;
				if (worker.state === 'redundant' && this.check === 'downloading') this.check = 'failed';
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
		this.check = 'checking';
		try {
			this.check = await this.#update();
		} catch (error) {
			console.error('Update check failed', error);
			this.check = 'failed';
		}
	}

	/** Applies the waiting build unless live play in any tab blocks it; then every tab reloads. */
	async apply() {
		const waiting = (await this.#registration)?.waiting;
		if (!waiting) {
			this.ready = false;
			return;
		}
		const { held = [], pending = [] } = await navigator.locks.query();
		const names = new Set([...held, ...pending].map((lock) => lock.name));
		this.blocker = blockers.find((blocker) => names.has(lockNames[blocker])) ?? null;
		if (this.blocker) return;
		this.applying = true;
		waiting.postMessage(skipWaitingMessage);
	}

	/**
	 * Blocks updates in every tab until the returned release runs; use it as an effect's cleanup.
	 */
	hold(blocker: UpdateBlocker) {
		if (!browser) return () => {};
		let release = () => {};
		const released = new Promise<void>((resolve) => (release = resolve));
		void navigator.locks.request(lockNames[blocker], { mode: 'shared' }, () => released);
		// Effects call this, so the count must not become one of their dependencies.
		untrack(() => this.#holds++);
		return () => {
			untrack(() => this.#holds--);
			release();
		};
	}
}

// Background checks fail quietly offline; the next launch or foreground return tries again.
function warnUpdateFailed(error: unknown) {
	console.warn('Update check failed', error);
}

export const updates = new Updates();
