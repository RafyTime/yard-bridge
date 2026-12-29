import { expect, test } from '@playwright/test';
import { nextBuildHtml, serviceWorkerControls, test as updateTest } from './fixtures/next-build';

test('installs an app shell that reloads offline in every configured language', async ({
	page,
	context
}) => {
	await page.goto('/');
	await serviceWorkerControls(page);

	const manifest = await page.evaluate(async () => {
		const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
		return (await fetch(href)).json();
	});
	expect(manifest.name).toBe('Yard Bridge');
	expect(manifest.display).toBe('standalone');
	expect(manifest.icons).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
			expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
			expect.objectContaining({ sizes: '512x512', purpose: 'maskable' })
		])
	);
	for (const icon of manifest.icons) {
		const dimensions = await page.evaluate(async (src: string) => {
			const image = new Image();
			image.src = src;
			await image.decode();
			return `${image.naturalWidth}x${image.naturalHeight}`;
		}, icon.src);
		expect(dimensions).toBe(icon.sizes);
	}

	await context.setOffline(true);
	await page.reload();
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	for (const [path, locale] of [
		['/es', 'es'],
		['/uk', 'uk']
	]) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(page.locator('html')).toHaveAttribute('lang', locale);
	}

	// No cached app shell may masquerade as a backend response.
	for (const [path, method] of [
		['/api/pwa-test', 'POST'],
		['/api/pwa-test', 'GET'],
		['/unknown-pwa-test', 'GET']
	]) {
		const unavailable = await page.evaluate(
			async ({ path, method }) => {
				try {
					await fetch(path, { method });
					return false;
				} catch {
					return true;
				}
			},
			{ path, method }
		);
		expect(unavailable).toBe(true);
	}
	const cachedPaths = await page.evaluate(async () => {
		const names = await caches.keys();
		const paths = await Promise.all(
			names
				.filter((name) => name.startsWith('yard-bridge-shell-'))
				.map(async (name) => {
					const cache = await caches.open(name);
					return (await cache.keys()).map((request) => new URL(request.url).pathname);
				})
		);
		return paths.flat();
	});
	expect(cachedPaths).not.toContain('/api/pwa-test');
});

test('a manual update check that never reaches the app worker says so', async ({ page }) => {
	// The app worker never registers, as when its first install stalls.
	await page.addInitScript(() => {
		ServiceWorkerContainer.prototype.register = () => new Promise(() => {});
	});
	await page.goto('/');
	await page.getByRole('button', { name: 'Account and settings', exact: true }).click();
	const account = page.getByRole('dialog', { name: 'Account and settings', exact: true });
	await account.getByRole('button', { name: 'Check for updates', exact: true }).click();
	await expect(account.getByRole('alert')).toHaveText(
		"Couldn't check for updates. Check your connection and try again."
	);
});

updateTest(
	'a new build waits for one tap, then every open tab adopts it on its own page',
	async ({ page, context, deployment }) => {
		await page.goto(deployment.url('/'));
		await serviceWorkerControls(page);
		const other = await context.newPage();
		await other.goto(deployment.url('/uk'));
		await serviceWorkerControls(other);

		// Update checks on one registration run in order, so once this check reports the current
		// build, the tabs' launch checks are done and only the next manual check can find the update.
		await page.getByRole('button', { name: 'Account and settings', exact: true }).click();
		const account = page.getByRole('dialog', { name: 'Account and settings', exact: true });
		const check = account.getByRole('button', { name: 'Check for updates', exact: true });
		await check.click();
		await expect(account.getByRole('status')).toHaveText('You have the latest version.');
		deployment.release();

		// A manual check from the app menu finds the new build; it waits for the player's consent.
		await check.click();
		await expect(
			account.getByRole('button', { name: 'Reload to update', exact: true })
		).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(account).toHaveCount(0);
		// Away from live play, a quiet notice offers the same action in every open tab.
		const reload = page.getByRole('button', { name: 'Reload to update', exact: true });
		const otherReload = other.getByRole('button', { name: 'Оновити застосунок', exact: true });
		await expect(reload).toBeVisible();
		await expect(otherReload).toBeVisible();
		await expect(nextBuildHtml(page)).toHaveCount(0);
		await expect(nextBuildHtml(other)).toHaveCount(0);

		await reload.click();
		await expect(nextBuildHtml(page)).toHaveCount(1);
		await expect(nextBuildHtml(other)).toHaveCount(1);
		expect(new URL(page.url()).pathname).toBe('/');
		expect(new URL(other.url()).pathname).toBe('/uk');
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(reload).toHaveCount(0);
		await expect(otherReload).toHaveCount(0);

		// The adopted build keeps a working offline shell.
		await context.setOffline(true);
		await page.reload();
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(nextBuildHtml(page)).toHaveCount(1);
	}
);

updateTest(
	'an update that cannot go ahead says so and a fresh tap applies it',
	async ({ page, deployment }) => {
		await page.goto(deployment.url('/'));
		await serviceWorkerControls(page);
		deployment.release();
		await page.reload();
		const reload = page.getByRole('button', { name: 'Reload to update', exact: true });
		const failure = page
			.getByRole('alert')
			.filter({ hasText: "Couldn't apply the update. Try again." });

		// The browser can't check play in other tabs.
		await page.evaluate(() => {
			navigator.locks.request = () => Promise.reject(new Error('Lock manager unavailable'));
		});
		await reload.click();
		await expect(failure).toBeVisible();
		await expect(reload).toBeEnabled();

		// The new build never takes over.
		await page.evaluate(async () => {
			Reflect.deleteProperty(navigator.locks, 'request');
			const waiting = (await navigator.serviceWorker.getRegistration())?.waiting;
			if (!waiting) throw new Error('No build is waiting.');
			waiting.postMessage = () => {};
		});
		await reload.click();
		await expect(failure).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Please wait…', exact: true })).toBeDisabled();
		await expect(failure).toBeVisible({ timeout: 20_000 });
		await expect(reload).toBeEnabled();
		await expect(nextBuildHtml(page)).toHaveCount(0);

		// Without Web Locks, a tab sees only its own play, and none blocks the update here.
		await page.addInitScript(() =>
			Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined })
		);
		await page.reload();
		await reload.click();
		await expect(nextBuildHtml(page)).toHaveCount(1);
	}
);

updateTest(
	'a fresh tap recovers and updates every open tab when skipWaiting stays stuck',
	async ({ page, context, deployment }) => {
		await page.goto(deployment.url('/'));
		await serviceWorkerControls(page);
		const other = await context.newPage();
		await other.goto(deployment.url('/uk'));
		await serviceWorkerControls(other);

		deployment.release();
		await page.reload();
		const reload = page.getByRole('button', { name: 'Reload to update', exact: true });
		const failure = page
			.getByRole('alert')
			.filter({ hasText: "Couldn't apply the update. Try again." });
		await expect(reload).toBeVisible();

		// Simulate Chromium ignoring skipWaiting() on the waiting worker.
		await page.evaluate(async () => {
			const waiting = (await navigator.serviceWorker.getRegistration())?.waiting;
			if (!waiting) throw new Error('No build is waiting.');
			waiting.postMessage = () => {};
		});
		await reload.click();
		await expect(failure).toBeVisible({ timeout: 20_000 });
		await expect(reload).toBeEnabled();
		await expect(nextBuildHtml(page)).toHaveCount(0);
		await expect(nextBuildHtml(other)).toHaveCount(0);

		// A fresh tap recovers without needing a manual reload, updating both tabs.
		await reload.click();
		await expect(nextBuildHtml(page)).toHaveCount(1);
		await expect(nextBuildHtml(other)).toHaveCount(1);
	}
);
