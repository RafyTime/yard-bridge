import { expect, type BrowserContext, type Page } from '@playwright/test';
import { serviceWorkerControls } from './fixtures/next-build';
import { openAccount, signInAs, signOut, test, type Backend } from './fixtures/session';

// Cuts the browser off the network, and the backend off the browser: its socket is routed, so
// the browser's offline mode alone wouldn't reach it.
async function goOffline(context: BrowserContext, backend: Backend) {
	await context.setOffline(true);
	backend.disconnect();
}

async function createGame(page: Page, name: string) {
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill(name);
	await page.getByRole('button', { name: 'Create private game' }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
}

const offlineStatus = "You're offline · Read-only";
const emptySaved =
	'No games are saved on this device. Connect to the internet to see your games and pick up where you left off.';

// Each test previews the build on its own server. Closing it stands in for a lost network on
// reloads: the browser's offline emulation also blocks the app worker's cached build files.
test('the saved profile and Games stay readable offline and actions return after a fresh sync', async ({
	page,
	context,
	backend,
	deployment
}) => {
	await page.goto(deployment.url('/'));
	await serviceWorkerControls(page);
	await signInAs(page, backend, 'leo@example.com');
	await createGame(page, 'Evening table');
	const evening = page.getByRole('link', { name: /Evening table/ });
	await expect(evening).toBeVisible();
	const newGame = page.getByRole('button', { name: 'New game', exact: true });

	// Connection loss keeps the last confirmed views, read-only and dated.
	await goOffline(context, backend);
	await expect(page.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
	await expect(page.getByText('Last synced now', { exact: true })).toBeVisible();
	await expect(evening).toBeVisible();
	await expect(newGame).toBeDisabled();
	const account = await openAccount(page);
	await expect(account.getByText('leo@example.com', { exact: true })).toBeVisible();
	await expect(account.getByLabel('Username', { exact: true })).toBeDisabled();
	await expect(account.getByRole('button', { name: 'Sign out', exact: true })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(account).toHaveCount(0);

	// A Game page has no saved view yet, so it explains and leads back.
	await evening.click();
	const required = page.getByRole('heading', { name: 'Connection required', exact: true });
	await expect(required).toBeVisible();
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await expect(evening).toBeVisible();

	// The browser is back online, but the app can't reach its server.
	await deployment.close();
	await context.setOffline(false);
	const reconnecting = page.getByRole('status').filter({ hasText: 'Reconnecting · Read-only' });
	await expect(reconnecting).toBeVisible();
	await expect(newGame).toBeDisabled();

	// Retry is a cold launch: it opens the same saved views. Direct entry to a page without saved
	// data falls back.
	const relaunch = page.waitForEvent('load');
	await page.getByRole('button', { name: 'Retry', exact: true }).click();
	await relaunch;
	await expect(reconnecting).toBeVisible();
	await expect(evening).toBeVisible();
	await expect(newGame).toBeDisabled();
	await page.goto(deployment.url('/?game=unsaved'));
	await expect(required).toBeVisible();
	await page.goto(deployment.url('/?invite=unsaved'));
	await expect(required).toBeVisible();

	await page.goto(deployment.url('/uk'));
	await expect(
		page.getByRole('status').filter({ hasText: 'Повторне з’єднання · Лише перегляд' })
	).toBeVisible();
	await expect(page.getByRole('link', { name: /Evening table/ })).toBeVisible();
	await context.setOffline(true);
	await expect(
		page.getByRole('status').filter({ hasText: 'Ви офлайн · Лише перегляд' })
	).toBeVisible();

	// Going online makes the client retry at once; actions wait for the server to confirm the
	// account on the new connection.
	const confirmation = backend.pauseNextQuery('players:confirmSync');
	backend.reconnect();
	await context.setOffline(false);
	await confirmation.held;
	await expect(
		page.getByRole('status').filter({ hasText: 'Повторне з’єднання · Лише перегляд' })
	).toBeVisible();
	await expect(page.getByRole('button', { name: 'Нова гра', exact: true })).toBeDisabled();
	confirmation.resume();
	const backOnline = page.getByRole('status').filter({ hasText: 'Знову онлайн' });
	await expect(backOnline).toBeVisible();
	await expect(page.getByRole('button', { name: 'Нова гра', exact: true })).toBeEnabled();
	await expect(backOnline).toHaveCount(0, { timeout: 10_000 });
});

test('sign-out and account switching hide the prior account’s saved views in every tab', async ({
	page,
	context,
	backend,
	deployment
}) => {
	await page.goto(deployment.url('/'));
	await serviceWorkerControls(page);
	await signInAs(page, backend, 'leo@example.com');
	await createGame(page, 'Leo table');
	const other = await context.newPage();
	await other.goto(deployment.url('/'));
	await expect(other.getByRole('link', { name: /Leo table/ })).toBeVisible();

	// Signing out discards the saved views, so another tab that loses its connection has none.
	await signOut(page);
	await goOffline(context, backend);
	await expect(other.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
	await expect(other.getByText(emptySaved, { exact: true })).toBeVisible();
	await expect(other.getByText('Leo table')).toHaveCount(0);

	// Another account on the same browser never sees the first one's saved Games.
	backend.reconnect();
	await context.setOffline(false);
	await signInAs(page, backend, 'guest@example.com', { installOffer: false });
	await expect(page.getByText('No unfinished games yet. Create your first table.')).toBeVisible();
	backend.disconnect();
	await deployment.close();
	await other.reload();
	await expect(
		other.getByRole('status').filter({ hasText: 'Reconnecting · Read-only' })
	).toBeVisible();
	await expect(other.getByText(emptySaved, { exact: true })).toBeVisible();
	await expect(other.getByText('Leo table')).toHaveCount(0);
});
