import { getContext, setContext } from 'svelte';
import { browser } from '$app/env';
import type { ConvexClient } from 'convex/browser';
import type { FunctionReturnType } from 'convex/server';
import type { useAuth } from '@mmailaender/convex-auth-svelte/svelte';
import { api } from '../convex/_generated/api';

type Auth = ReturnType<typeof useAuth>;

/** The last confirmed views of one account, kept in this browser to read while offline. */
export type SavedViews = {
	account: string;
	/** When the server last confirmed these views. */
	syncedAt: number;
	profile: FunctionReturnType<typeof api.players.viewer> | null;
	games: FunctionReturnType<typeof api.games.list> | null;
};

/**
 * `connecting` is a launch that hasn't failed yet; `offline` and `reconnecting` show saved views
 * read-only until a fresh authorized sync makes the session `live` again.
 */
export type ConnectionStatus = 'connecting' | 'live' | 'offline' | 'reconnecting';

// Bump the version when SavedViews changes shape, so older saved data is ignored.
const storageKey = 'yard-bridge:saved-views:v1';
const backOnlineFor = 4_000;

function readSaved(raw: string | null): SavedViews | null {
	if (raw === null) return null;
	try {
		const saved: SavedViews = JSON.parse(raw);
		return typeof saved.account === 'string' ? saved : null;
	} catch (error) {
		console.warn('Saved views are unreadable and were ignored', error);
		return null;
	}
}

function storedViews() {
	if (!browser) return null;
	try {
		return readSaved(localStorage.getItem(storageKey));
	} catch {
		// Blocked storage holds no saved views.
		return null;
	}
}

/** The account a Convex Auth token belongs to; its subject is `userId|sessionId`. */
function accountOf(token: string | null) {
	if (!token) return null;
	try {
		const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
		const { sub }: { sub?: unknown } = JSON.parse(atob(payload));
		return typeof sub === 'string' ? (sub.split('|')[0] ?? null) : null;
	} catch (error) {
		console.warn('The session token names no account', error);
		return null;
	}
}

class Offline {
	#client: ConvexClient;
	#auth: Auth;
	#online = $state(!browser || navigator.onLine);
	#connected = $state(false);
	#connectionCount = $state(0);
	/** The connection failed or dropped since the last confirmed sync. */
	#degraded = $state(browser && !navigator.onLine);
	/** The server confirmed this session's account on the current connection. */
	#confirmed = $state(false);
	#attempt = 0;
	#stored = $state(storedViews());
	#backOnlineTimer: ReturnType<typeof setTimeout> | undefined;
	/** Briefly true after a fresh authorized sync ends an offline or reconnecting spell. */
	backOnline = $state(false);
	/** The account whose session this browser holds, known without a connection. */
	readonly account: string | null;
	/** Saved views of the signed-in account only; another account's never show. */
	readonly saved: SavedViews | null;
	readonly status: ConnectionStatus = $derived.by(() => {
		if (this.#online && this.#connected && this.#confirmed) return 'live';
		if (!this.#degraded) return 'connecting';
		return this.#online ? 'reconnecting' : 'offline';
	});
	/** Data-changing actions wait for a fresh authorized sync. */
	readonly readOnly = $derived(this.status === 'offline' || this.status === 'reconnecting');

	constructor(client: ConvexClient, auth: Auth) {
		this.#client = client;
		this.#auth = auth;
		// Derived here, since they read the auth passed in.
		this.account = $derived(accountOf(auth.token));
		this.saved = $derived(
			this.account && this.#stored?.account === this.account ? this.#stored : null
		);
		// Prerendering has no connection to track.
		if (!browser) return;
		this.#track(client.connectionState());
		$effect(() => client.subscribeToConnectionState((state) => this.#track(state)));
		$effect(() => {
			const online = () => (this.#online = true);
			const offline = () => {
				this.#online = false;
				this.#lose();
			};
			// Another tab's sync or sign-out changes what this tab may show.
			const storage = (event: StorageEvent) => {
				if (event.key === storageKey || event.key === null)
					this.#stored = readSaved(event.newValue);
			};
			addEventListener('online', online);
			addEventListener('offline', offline);
			addEventListener('storage', storage);
			return () => {
				removeEventListener('online', online);
				removeEventListener('offline', offline);
				removeEventListener('storage', storage);
			};
		});
		// Signing out, here or in another tab, discards the saved views.
		$effect(() => {
			if (!auth.isLoading && auth.token === null) this.#purge();
		});
		$effect(() => this.#confirmSync());
		$effect(() => this.#saveConfirmedViews());
	}

	#track(state: ReturnType<ConvexClient['connectionState']>) {
		if (this.#connected && !state.isWebSocketConnected) this.#lose();
		// A launch whose first connection fails reads saved views instead of waiting.
		if (!state.isWebSocketConnected && state.connectionRetries > 0) this.#degraded = true;
		this.#connected = state.isWebSocketConnected;
		this.#connectionCount = state.connectionCount;
	}

	/** The saved views stayed current until a live connection dropped. */
	#lose() {
		if (this.status === 'live' && this.saved) this.#write({ ...this.saved, syncedAt: Date.now() });
		this.#confirmed = false;
		this.#degraded = true;
	}

	/** Asks the server who this session is on each new connection or token. */
	#confirmSync() {
		const token = this.#auth.token;
		const account = this.account;
		if (!this.#connected || this.#confirmed || !token || !account) return;
		const connection = this.#connectionCount;
		const attempt = ++this.#attempt;
		this.#client.query(api.players.confirmSync, { attempt }).then(
			(confirmed) => {
				// A newer connection or token runs its own check.
				if (attempt !== this.#attempt || connection !== this.#connectionCount) return;
				if (!this.#connected || confirmed !== account) return;
				this.#confirm();
			},
			// The session refreshes or signs out on its own; its new token checks again.
			(error: unknown) => console.warn('Sync check failed', error)
		);
	}

	#confirm() {
		this.#confirmed = true;
		if (this.saved) this.#write({ ...this.saved, syncedAt: Date.now() });
		if (!this.#degraded) return;
		this.#degraded = false;
		this.backOnline = true;
		clearTimeout(this.#backOnlineTimer);
		this.#backOnlineTimer = setTimeout(() => (this.backOnline = false), backOnlineFor);
	}

	/** Saves the Player Profile and Game list each time the server sends them. */
	#saveConfirmedViews() {
		const account = this.account;
		if (!account || !this.#auth.isAuthenticated) return;
		const save = (views: Partial<Pick<SavedViews, 'profile' | 'games'>>) => {
			// Only a live connection delivers confirmed results.
			if (!this.#connected) return;
			const base =
				this.#stored?.account === account
					? this.#stored
					: { account, syncedAt: 0, profile: null, games: null };
			this.#write({ ...base, ...views, syncedAt: Date.now() });
		};
		// Failures surface where the views are shown; nothing is saved from them.
		const ignore = () => {};
		const stopProfile = this.#client.onUpdate(
			api.players.viewer,
			{},
			(profile) => profile.id === account && save({ profile }),
			ignore
		);
		const stopGames = this.#client.onUpdate(api.games.list, {}, (games) => save({ games }), ignore);
		return () => {
			stopProfile();
			stopGames();
		};
	}

	#write(views: SavedViews) {
		this.#stored = views;
		try {
			localStorage.setItem(storageKey, JSON.stringify(views));
		} catch (error) {
			// This tab still shows them; a reload or another tab won't.
			console.warn('Saved views could not be stored', error);
		}
	}

	#purge() {
		this.#stored = null;
		try {
			localStorage.removeItem(storageKey);
		} catch {
			// Blocked storage holds nothing to discard.
		}
	}
}

const contextKey = Symbol('offline');

/** Tracks the connection and saved views for the app; call once in the root layout. */
export function setupOffline(client: ConvexClient, auth: Auth) {
	return setContext(contextKey, new Offline(client, auth));
}

export function useOffline() {
	const offline = getContext<Offline | undefined>(contextKey);
	if (!offline) throw new Error('useOffline needs setupOffline in the root layout.');
	return offline;
}
