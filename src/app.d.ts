declare global {
	/** Chromium's deferred install prompt; not yet in the DOM typings. */
	interface BeforeInstallPromptEvent extends Event {
		prompt(): Promise<void>;
		readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
	}

	interface WindowEventMap {
		beforeinstallprompt: BeforeInstallPromptEvent;
	}

	interface Navigator {
		/** Set by iOS Safari when the page runs from the Home Screen. */
		readonly standalone?: boolean;
	}
}

export {};
