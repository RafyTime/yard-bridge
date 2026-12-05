import { browser } from '$app/env';

/** How this browser can install Yard Bridge, from most to least direct. */
export type InstallRoute = 'native' | 'ios' | 'android' | 'desktop' | 'mac' | 'unavailable';

const dismissedKey = 'yard-bridge:install-offer-dismissed';

function manualRoute(): Exclude<InstallRoute, 'native'> {
	const agent = navigator.userAgent;
	const mac = /Macintosh/.test(agent);
	// iPadOS reports a Mac user agent; touch support tells them apart.
	if (/iPhone|iPad|iPod/.test(agent) || (mac && navigator.maxTouchPoints > 1)) return 'ios';
	if (/Android/.test(agent)) return 'android';
	// Desktop Chrome and Edge install from the address bar or menu even after their prompt passed.
	if (/Chrome\/|Edg\//.test(agent)) return 'desktop';
	// Safari 17 on macOS adds web apps to the Dock; only Safari reports a Version token.
	if (mac && /Version\/[\d.]+ Safari\//.test(agent)) return 'mac';
	return 'unavailable';
}

function readDismissed() {
	try {
		return localStorage.getItem(dismissedKey) !== null;
	} catch {
		// Blocked storage can't remember a dismissal, so the next first sign-in offers again.
		return false;
	}
}

class Install {
	#prompt = $state<BeforeInstallPromptEvent | null>(null);
	#manual: Exclude<InstallRoute, 'native'> = browser ? manualRoute() : 'unavailable';
	installed = $state(
		browser && (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true)
	);
	dismissed = $state(browser && readDismissed());
	readonly route: InstallRoute = $derived(this.#prompt ? 'native' : this.#manual);
	/** The sign-in card ends on an install offer until this browser installs or declines it. */
	readonly offered = $derived(!this.installed && !this.dismissed);

	constructor() {
		if (!browser) return;
		// Chromium fires this once per page, possibly before any component mounts.
		addEventListener('beforeinstallprompt', (event) => {
			event.preventDefault();
			this.#prompt = event;
		});
		// A dismissal in another open tab holds here too.
		addEventListener('storage', (event) => {
			if (event.key === dismissedKey && event.newValue !== null) this.dismissed = true;
		});
		addEventListener('appinstalled', () => {
			this.installed = true;
			this.#prompt = null;
		});
	}

	dismiss() {
		this.dismissed = true;
		try {
			localStorage.setItem(dismissedKey, '1');
		} catch {
			// The dismissal still holds for this page.
		}
	}

	/** Opens the browser's own install dialog; a decline counts as a dismissal. */
	async prompt() {
		const event = this.#prompt;
		if (!event) throw new Error('No native install prompt is available.');
		// A prompt can be shown only once.
		this.#prompt = null;
		await event.prompt();
		const { outcome } = await event.userChoice;
		if (outcome === 'dismissed') this.dismiss();
	}
}

export const install = new Install();
