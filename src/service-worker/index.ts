import { self as worker } from '$app/service-worker';
import { version } from '$app/env';
import { immutable, assets, prerendered } from '$app/manifest';
import { resolve } from '$app/paths';
import type { Path } from '$app/types';
import { skipWaitingMessage } from '#lib/skip-waiting.js';

const cachePrefix = 'yard-bridge-shell-';
const cacheName = `${cachePrefix}${version}`;
const shellPaths = new Set<string>(
	[...immutable, ...assets, ...prerendered].map(({ path }) => resolve(path as Path))
);
declare global {
	interface ExtendableEvent {
		/** Static routing, on install events only; TypeScript's lib doesn't describe it yet. */
		addRoutes?(rule: { condition: { urlPattern: string }; source: 'cache' }): Promise<void>;
	}
}

// The build's hashed files live next to the worker script.
const immutablePattern = new URL('_app/immutable/*', worker.location.href).pathname;

/**
 * Hosts may vary build files by `Origin`, which module scripts send and these requests don't. The
 * static cache route matches the page's own requests, so a stored `Vary` would make every lookup
 * miss and fetch from the network, failing offline.
 */
async function cacheWithoutVary(cache: Cache, path: string) {
	const response = await fetch(path);
	if (!response.ok) throw new Error(`App shell file ${path} answered ${response.status}`);
	const headers = new Headers(response.headers);
	headers.delete('vary');
	const { status, statusText } = response;
	await cache.put(path, new Response(response.body, { status, statusText, headers }));
}

// A new build installs alongside the old one and waits: open pages keep the build they loaded
// until a player applies the update, which every tab then adopts on its next controller change.
worker.addEventListener('install', (event) => {
	event.waitUntil(
		Promise.all([
			(async () => {
				const cache = await caches.open(cacheName);
				await Promise.all([...shellPaths].map((path) => cacheWithoutVary(cache, path)));
			})(),
			// Hashed build files never change, so any cached copy serves them without starting the
			// worker. Chromium otherwise fetches the page's modulepreloads outside the worker and warns
			// of a "cross-world service worker resource mismatch" on every controlled load.
			event
				.addRoutes?.({ condition: { urlPattern: immutablePattern }, source: 'cache' })
				// The fetch handler below still serves these files where routing isn't supported.
				.catch((error: unknown) => console.warn('Service worker routes were not added', error))
		])
	);
});

let inFlightFetches = 0;

void worker.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
	for (const client of clients) {
		client.postMessage(`[DEBUG-sw113] sw:${version} eval`);
	}
});

worker.addEventListener('message', (event) => {
	const source = event.source;
	if (event.data === 'yard-bridge:debug-ping') {
		source?.postMessage(`[DEBUG-sw113] sw:${version} pong inFlightFetches=${inFlightFetches}`);
		return;
	}
	if (event.data === skipWaitingMessage) {
		source?.postMessage(
			`[DEBUG-sw113] sw:${version} message-received inFlightFetches=${inFlightFetches}`
		);
		event.waitUntil(
			worker
				.skipWaiting()
				.then(() => {
					source?.postMessage(`[DEBUG-sw113] sw:${version} skipWaiting-resolved`);
				})
				.catch((error: unknown) => {
					source?.postMessage(`[DEBUG-sw113] sw:${version} skipWaiting-rejected ${String(error)}`);
				})
		);
	}
});

worker.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const clients = await worker.clients.matchAll({ includeUncontrolled: true });
			for (const client of clients) {
				client.postMessage(`[DEBUG-sw113] sw:${version} activate-start`);
			}
			const cacheNames = await caches.keys();
			await Promise.all(
				cacheNames
					.filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
					.map((name) => caches.delete(name))
			);
			await worker.clients.claim();
		})()
	);
});

worker.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	void worker.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
		for (const client of clients) {
			client.postMessage(
				`[DEBUG-sw113] sw:${version} fetch ${request.method} ${url.pathname}${url.search} mode=${request.mode} dest=${request.destination}`
			);
		}
	});

	// Only serve known build output. Backend traffic and unknown routes use the network.
	if (request.method !== 'GET' || url.origin !== worker.location.origin) return;
	if (!shellPaths.has(url.pathname)) return;
	// Query parameters on non-navigation requests can change the response's meaning.
	if (url.search && request.mode !== 'navigate') return;

	event.respondWith(
		(async () => {
			inFlightFetches++;
			try {
				const cache = await caches.open(cacheName);
				// Use one build's HTML and assets together, including while offline.
				return (await cache.match(url.pathname)) ?? fetch(request);
			} finally {
				inFlightFetches--;
			}
		})()
	);
});
