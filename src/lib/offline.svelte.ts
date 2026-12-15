import { getContext, setContext, untrack } from 'svelte';
import { browser } from '$app/env';
import type { ConvexClient } from 'convex/browser';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { useAuth } from '@mmailaender/convex-auth-svelte/svelte';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';

type Auth = ReturnType<typeof useAuth>;

/** The last confirmed views of one account, kept in this browser to read while offline. */
export type SavedViews = {
	account: string;
	/** When the server last confirmed these views. */
	syncedAt: number;
	profile: FunctionReturnType<typeof api.players.viewer> | null;
	games: FunctionReturnType<typeof api.games.list> | null;
	/** The Game opened last, kept in sync while the connection is live. */
	game: SavedGame | null;
};

/**
 * One Game as its Seat last saw it. The Round view holds only what that Seat may see: its own
 * hand, and every hand once the Round is scored.
 */
export type SavedGame = {
	view: FunctionReturnType<typeof api.games.view>;
	/** The latest Round; null in the lobby. */
	round: FunctionReturnType<typeof api.rounds.view> | null;
	/** When a tab opened it, so an older tab's sync never replaces a Game opened since. */
	openedAt: number;
};

/**
 * `connecting` is a launch that hasn't failed yet; `offline` and `reconnecting` show saved views
 * read-only until a fresh authorized sync makes the session `live` again.
 */
export type ConnectionStatus = 'connecting' | 'live' | 'offline' | 'reconnecting';

// Bump the version when SavedViews changes shape, so older saved data is ignored.
const storageKey = 'yard-bridge:saved-views:v3';
const legacyStorageKeys = ['yard-bridge:saved-views:v1', 'yard-bridge:saved-views:v2'];
const backOnlineFor = 4_000;

function readSaved(raw: string | null): SavedViews | null {
	if (raw === null) return null;
	try {
		const saved: unknown = JSON.parse(raw);
		if (isSavedViews(saved)) return saved;
		console.warn('Saved views have an unknown shape and were ignored');
		return null;
	} catch (error) {
		console.warn('Saved views are unreadable and were ignored', error);
		return null;
	}
}

// Only this app writes them, under a versioned key, so the outer shape is enough to trust.
function isSavedViews(value: unknown): value is SavedViews {
	if (typeof value !== 'object' || value === null) return false;
	const { account, syncedAt, profile, games, game } = value as Record<string, unknown>;
	return (
		typeof account === 'string' &&
		typeof syncedAt === 'number' &&
		(profile === null || (typeof profile === 'object' && 'username' in profile)) &&
		(games === null || Array.isArray(games)) &&
		(game === null ||
			(typeof game === 'object' && 'view' in game && 'round' in game && 'openedAt' in game))
	);
}

function storedViews() {
	if (!browser) return null;
	try {
		for (const key of legacyStorageKeys) localStorage.removeItem(key);
		return readSaved(localStorage.getItem(storageKey));
	} catch (error) {
		console.warn('Saved views could not be read', error);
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

/** The server's answer to a Seat that no longer has access to a Game. */
const revoked = (error: unknown) =>
	error instanceof ConvexError && error.data === 'Game unavailable';

class Offline {
	#client: ConvexClient;
	#auth: Auth;
	#online = $state(!browser || navigator.onLine);
	#connected = $state(false);
	#connectionCount = $state(0);
	/** The connection failed or dropped since the last confirmed sync. */
	#degraded = $state(browser && !navigator.onLine);
	/** The account the server confirmed on the current connection. */
	#confirmedAccount = $state<string | null>(null);
	/** Current results of the saved queries, read once a sync is confirmed. */
	#results: {
		profile: () => SavedViews['profile'] | undefined;
		games: () => SavedViews['games'] | undefined;
	} | null = null;
	/** Current results of the saved Game's queries. */
	#gameResults: {
		gameId: Id<'games'>;
		view: () => SavedGame['view'] | undefined;
		round: () => SavedGame['round'] | undefined;
		error: () => unknown;
	} | null = null;
	/** The Game this tab shows, for the account that opened it. Raw, so it compares by identity. */
	#opened = $state.raw<{ account: string; gameId: Id<'games'>; at: number } | null>(null);
	/** The Game kept in sync: the one opened last in any tab, else the one saved before. */
	readonly #synced: Id<'games'> | null;
	#attempt = 0;
	/** The last write failed, so the stored snapshot is older than this tab's. */
	#unstored = false;
	#stored = $state(storedViews());
	#backOnlineTimer: ReturnType<typeof setTimeout> | undefined;
	/** Briefly true after a fresh authorized sync ends an offline or reconnecting spell. */
	backOnline = $state(false);
	/** The account whose session this browser holds, known without a connection. */
	readonly account: string | null;
	/** Saved views of the signed-in account only; another account's never show. */
	readonly saved: SavedViews | null;
	readonly status: ConnectionStatus = $derived.by(() => {
		if (this.#online && this.#connected && this.#confirmed()) return 'live';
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
		this.#synced = $derived.by(() => {
			const opened = this.#opened?.account === this.account ? this.#opened : null;
			const saved = this.saved?.game;
			if (opened && (!saved || opened.at >= saved.openedAt)) return opened.gameId;
			return saved?.view.id ?? null;
		});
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
		$effect(() => this.#saveSyncedGame());
	}

	/**
	 * The saved view of this Game, if it is the one this browser saved for the account. A started
	 * Game saved before its Round arrived has no table to show, so it counts as not saved.
	 */
	savedGame(gameId: Id<'games'> | null) {
		const game = this.saved?.game;
		if (!gameId || game?.view.id !== gameId) return null;
		return game.view.status === 'lobby' || game.round ? game : null;
	}

	/**
	 * Keeps this Game saved, replacing the one before; call once its live view loaded. Returns the
	 * cleanup for when the tab stops showing it, so opening it again counts as the latest opening.
	 */
	open(gameId: Id<'games'>) {
		const account = this.account;
		if (!account) return;
		const opened = { account, gameId, at: Date.now() };
		this.#opened = opened;
		// Reopening the synced Game starts no new subscription, so record the opening here.
		untrack(() => this.#saveGame(account));
		return () => {
			if (this.#opened === opened) this.#opened = null;
		};
	}

	/**
	 * Whether a command may be sent now. Check it right before sending, with `watchInterruption`: a
	 * command waiting for the update lock may find the connection gone, and the Convex client would
	 * queue it until reconnect.
	 */
	canSend() {
		return !this.readOnly && this.#client.connectionState().isWebSocketConnected;
	}

	/**
	 * Call as a command starts; the check says whether the connection dropped while it ran. The
	 * server's table then settles an interrupted command, so its failure isn't the player's to see.
	 */
	watchInterruption() {
		const connections = this.#connectionCount;
		return () => this.#connectionCount !== connections;
	}

	/** A token for another account needs its own confirmation. */
	#confirmed() {
		return this.#confirmedAccount !== null && this.#confirmedAccount === this.account;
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
		if (this.status === 'live') this.#touch();
		this.#confirmedAccount = null;
		this.#degraded = true;
	}

	/** Asks the server who this session is on each new connection or token. */
	#confirmSync() {
		const token = this.#auth.token;
		const account = this.account;
		if (!this.#connected || this.#confirmed() || !token || !account) return;
		const connection = this.#connectionCount;
		const attempt = ++this.#attempt;
		this.#client.query(api.players.confirmSync, { attempt }).then(
			(confirmed) => {
				// A newer connection or token runs its own check.
				if (attempt !== this.#attempt || connection !== this.#connectionCount) return;
				if (!this.#connected || confirmed !== account) return;
				this.#confirm(account);
			},
			// The session refreshes or signs out on its own; its new token checks again.
			(error: unknown) => console.warn('Sync check failed', error)
		);
	}

	#confirm(account: string) {
		this.#confirmedAccount = account;
		// Results that arrived before the confirmation weren't saved; save what they are now.
		this.#save(account, { profile: this.#results?.profile(), games: this.#results?.games() });
		const game = this.#gameResults;
		if (game) {
			this.#saveGame(account);
			// The confirmation's results come no earlier than the queries resent on this connection,
			// so the Game view's error is the server's current answer.
			this.#gameFailed(account, game.gameId, game.error());
		}
		this.#touch();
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
		// Failures surface where the views are shown; nothing is saved from them.
		const ignore = () => {};
		const profile = this.#client.onUpdate(
			api.players.viewer,
			{},
			(profile) => this.#save(account, { profile }),
			ignore
		);
		const games = this.#client.onUpdate(
			api.games.list,
			{},
			(games) => this.#save(account, { games }),
			ignore
		);
		this.#results = { profile: currentResult(profile), games: currentResult(games) };
		return () => {
			this.#results = null;
			profile();
			games();
		};
	}

	/** Saves the synced Game's view and latest Round each time the server sends either. */
	#saveSyncedGame() {
		const account = this.account;
		const gameId = this.#synced;
		if (!account || !gameId || !this.#auth.isAuthenticated) return;
		const save = () => this.#saveGame(account);
		const view = this.#client.onUpdate(api.games.view, { gameId }, save, (error) =>
			this.#gameFailed(account, gameId, error)
		);
		const round = this.#client.onUpdate(api.rounds.view, { gameId }, save, (error) => {
			// A lobby has no Round yet; the Game view reports lost access itself.
			if (error instanceof ConvexError && error.data === 'Round unavailable') return;
			if (revoked(error)) return;
			console.warn('The saved Game’s Round could not be synced', error);
		});
		this.#gameResults = {
			gameId,
			view: currentResult(view),
			round: currentResult(round),
			error: currentError(view)
		};
		return () => {
			this.#gameResults = null;
			view();
			round();
		};
	}

	#saveGame(account: string) {
		const results = this.#gameResults;
		const view = results?.view();
		if (!results || !view) return;
		this.#reread();
		const kept = this.#stored?.account === account ? this.#stored.game : null;
		const same = kept?.view.id === view.id ? kept : null;
		const opened =
			this.#opened?.account === account && this.#opened.gameId === view.id ? this.#opened : null;
		// Only an opening replaces the saved Game or moves its time; otherwise this refreshes it. A
		// Game this tab left is still synced until another tab's newer opening reaches it, and must
		// not win meanwhile.
		const openedAt = opened && (!same || opened.at > same.openedAt) ? opened.at : same?.openedAt;
		if (openedAt === undefined) return;
		// Another tab opened a different Game since; that one stays saved.
		if (kept && !same && kept.openedAt > openedAt) return;
		const round = view.status === 'lobby' ? null : (results.round() ?? same?.round ?? null);
		this.#save(account, { game: { view, round, openedAt } });
	}

	/** Forgets a saved Game once the server confirms this account lost access to it. */
	#gameFailed(account: string, gameId: Id<'games'>, error: unknown) {
		if (!revoked(error) || !this.#connected || !this.#confirmed() || this.account !== account)
			return;
		if (this.#opened?.gameId === gameId) this.#opened = null;
		this.#reread();
		const stored = this.#stored;
		if (stored?.account === account && stored.game?.view.id === gameId)
			this.#write({ ...stored, game: null });
	}

	/**
	 * Saves results only once the server confirmed this account on a live connection: until then a
	 * result may be one the client kept from before a reconnect or from the previous account.
	 */
	#save(account: string, views: Partial<Pick<SavedViews, 'profile' | 'games' | 'game'>>) {
		if (!this.#connected || !this.#confirmed() || this.account !== account) return;
		if (views.profile && views.profile.id !== account) return;
		const known = Object.fromEntries(Object.entries(views).filter(([, value]) => value));
		this.#reread();
		const base =
			this.#stored?.account === account
				? this.#stored
				: { account, syncedAt: 0, profile: null, games: null, game: null };
		this.#write({ ...base, ...known, syncedAt: Date.now() });
	}

	/** The saved views are current as of now. */
	#touch() {
		this.#reread();
		if (this.saved) this.#write({ ...this.saved, syncedAt: Date.now() });
	}

	/** Builds on what is stored: another tab may have saved before its storage event got here. */
	#reread() {
		// After a failed write, this tab's copy is newer than the stored one.
		if (this.#unstored) return;
		try {
			this.#stored = readSaved(localStorage.getItem(storageKey));
		} catch (error) {
			console.warn('Saved views could not be read', error);
		}
	}

	#write(views: SavedViews) {
		this.#stored = views;
		try {
			localStorage.setItem(storageKey, JSON.stringify(views));
			this.#unstored = false;
		} catch (error) {
			this.#unstored = true;
			// This tab still shows them; a reload or another tab won't.
			console.warn('Saved views could not be stored', error);
		}
	}

	#purge() {
		this.#stored = null;
		this.#opened = null;
		this.#unstored = false;
		try {
			localStorage.removeItem(storageKey);
			for (const key of legacyStorageKeys) localStorage.removeItem(key);
		} catch (error) {
			// Tabs still hide them: they only show the signed-in account's views.
			console.warn('Saved views could not be discarded', error);
		}
	}
}

/** Reads a subscription's latest result, or nothing while it has none or failed. */
function currentResult<T>(subscription: { getCurrentValue: () => T | undefined }) {
	return () => {
		try {
			return subscription.getCurrentValue();
		} catch {
			return undefined;
		}
	};
}

/** Reads a subscription's current failure, or null while it has a result or none yet. */
function currentError(subscription: { getCurrentValue: () => unknown }) {
	return () => {
		try {
			subscription.getCurrentValue();
			return null;
		} catch (error) {
			return error;
		}
	};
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
