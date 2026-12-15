import { expect, type BrowserContext, type Page } from '@playwright/test';
import { serviceWorkerControls } from './fixtures/next-build';
import { card, cards, dealDeck } from './fixtures/controlled-random';
import { roundStatus, seatGuest, setUsername, startRound } from './fixtures/game';
import {
	openAccount,
	signInAs,
	signOut,
	switchAccount,
	test,
	type Backend
} from './fixtures/session';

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
	await createGame(page, 'Morning table');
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

	// Only the Game opened last is saved; another explains and leads back.
	await evening.click();
	const required = page.getByRole('heading', { name: 'Connection required', exact: true });
	await expect(required).toBeVisible();
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await page.getByRole('link', { name: /Morning table/ }).click();
	await expect(page.getByRole('heading', { name: 'Morning table', exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Players', exact: true })).toContainText(
		'1 of 4 seats occupied'
	);
	await expect(page.getByRole('button', { name: 'Get invitation link' })).toHaveCount(0);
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

test('the last opened Game stays readable offline and play returns after a fresh sync', async ({
	page,
	context,
	backend,
	deployment
}) => {
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Saved table', { start: deployment.url('/') });
	await serviceWorkerControls(page);
	// Rafy opens 9♥; Mila has no match and must draw the 10♥.
	await startRound(
		page,
		backend,
		dealDeck([cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')], card('9h'), cards('10h'))
	);
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const draw = page.getByRole('button', { name: 'Draw', exact: true });
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await expect(roundStatus(page)).toContainText('Your turn.');
	await expect(draw).toBeEnabled();

	// The table stays in view, frozen and dated, with Mila's own hand.
	await goOffline(context, backend);
	await expect(page.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
	await expect(page.getByText('Last synced now', { exact: true })).toBeVisible();
	await expect(draw).toBeDisabled();
	await expect(hand.getByRole('button')).toHaveCount(5);
	await expect(page.getByRole('img', { name: '9 of hearts', exact: true })).toBeVisible();

	// A cold launch reopens the saved table; another Game falls back.
	await deployment.close();
	await context.setOffline(false);
	await page.reload();
	await expect(
		page.getByRole('status').filter({ hasText: 'Reconnecting · Read-only' })
	).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Saved table', exact: true })).toBeVisible();
	await expect(page.getByText('Round 1 · Score cutoff 200', { exact: true })).toBeVisible();
	await expect(roundStatus(page)).toContainText('Your turn.');
	await expect(hand.getByRole('button', { name: 'Q of clubs', exact: true })).toBeVisible();
	await expect(draw).toBeDisabled();
	await page.goto(deployment.url('/?game=unsaved'));
	await expect(
		page.getByRole('heading', { name: 'Connection required', exact: true })
	).toBeVisible();
	await page.goto(gameURL);
	await expect(draw).toBeDisabled();

	// Play returns only once the server confirms the account on the new connection.
	const confirmation = backend.pauseNextQuery('players:confirmSync');
	backend.reconnect();
	await confirmation.held;
	await expect(draw).toBeDisabled();
	confirmation.resume();
	await expect(page.getByRole('status').filter({ hasText: 'Back online' })).toBeVisible();
	await expect(draw).toBeEnabled();
});

test('an interrupted move and revoked access settle from the server', async ({
	page,
	context,
	backend,
	deployment
}) => {
	test.slow();
	await page.setViewportSize({ width: 390, height: 844 });
	const gameURL = await seatGuest(page, backend, 'Shaky table', { start: deployment.url('/') });
	await serviceWorkerControls(page);
	// Rafy opens 9♥; Mila has no match and draws the 10♥, which she must then play.
	await startRound(
		page,
		backend,
		dealDeck([cards('Ks Kd Qs 9c'), cards('Qc Ac 7d 8s Qd')], card('9h'), cards('10h'))
	);
	await switchAccount(page, backend, gameURL, 'guest@example.com');
	const hand = page.getByRole('list', { name: 'Your hand', exact: true });
	await expect(roundStatus(page)).toContainText('Your turn.');

	// A move still waiting for the update lock when the connection drops is never sent, whether the
	// lock frees while offline or only after reconnecting. The lock is taken from the Game list,
	// since the live Round holds it shared.
	const draw = page.getByRole('button', { name: 'Draw', exact: true });
	for (const releaseOnline of [false, true]) {
		await page.getByRole('link', { name: 'Your games', exact: true }).click();
		await page.evaluate(
			() =>
				new Promise<void>((taken) => {
					void navigator.locks.request('yard-bridge:play', () => {
						taken();
						return new Promise<void>((release) => Object.assign(window, { releaseGate: release }));
					});
				})
		);
		await page.getByRole('link', { name: /Shaky table/ }).click();
		await draw.click();
		await expect
			.poll(() =>
				page.evaluate(async () =>
					(await navigator.locks.query()).pending?.some((lock) => lock.name === 'yard-bridge:play')
				)
			)
			.toBe(true);
		await goOffline(context, backend);
		await expect(page.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
		const release = () =>
			page.evaluate(() => (window as Window & { releaseGate?: () => void }).releaseGate?.());
		if (!releaseOnline) await release();
		backend.reconnect();
		await context.setOffline(false);
		await expect(page.getByRole('status').filter({ hasText: 'Back online' })).toBeVisible();
		if (releaseOnline) await release();
		await expect(draw).toBeEnabled();
		await backend.settled();
		expect(backend.mutationCalls('rounds:draw')).toBe(0);
	}

	// The draw reaches the server, but the connection drops before its answer does.
	const resume = backend.pauseNextMutation('rounds:draw');
	await draw.click();
	await expect.poll(() => backend.mutationCalls('rounds:draw')).toBe(1);
	await goOffline(context, backend);
	await expect(page.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
	resume();
	await backend.settled();

	// Back online, the table shows what took effect, with no failure and no second card drawn.
	backend.reconnect();
	await context.setOffline(false);
	await expect(roundStatus(page)).toContainText('Play the 10 of hearts you drew.');
	await expect(hand.getByRole('button')).toHaveCount(6);
	await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);

	// Once the server confirms Mila lost her Seat, the saved Game goes with it.
	await backend.edit(async (ctx) => {
		const mila = await ctx.db
			.query('users')
			.filter((q) => q.eq(q.field('email'), 'guest@example.com'))
			.unique();
		const seats = await ctx.db.query('seats').collect();
		for (const seat of seats) if (seat.userId === mila?._id) await ctx.db.delete('seats', seat._id);
	});
	await expect(page.getByText('This game is unavailable', { exact: false })).toBeVisible();
	await goOffline(context, backend);
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await expect(page.getByText(emptySaved, { exact: true })).toBeVisible();
	await deployment.close();
	await context.setOffline(false);
	await page.goto(gameURL);
	await expect(
		page.getByRole('heading', { name: 'Connection required', exact: true })
	).toBeVisible();
});

test('the Game opened last in any tab stays saved', async ({
	page,
	context,
	backend,
	deployment
}) => {
	await page.goto(deployment.url('/'));
	await serviceWorkerControls(page);
	await signInAs(page, backend, 'leo@example.com');
	await createGame(page, 'Yard one');
	await createGame(page, 'Yard two');
	await page.getByRole('link', { name: /Yard one/ }).click();
	await expect(page.getByRole('heading', { name: 'Yard one', exact: true })).toBeVisible();
	const other = await context.newPage();
	await other.goto(deployment.url('/'));
	await other.getByRole('link', { name: /Yard two/ }).click();
	await expect(other.getByRole('heading', { name: 'Yard two', exact: true })).toBeVisible();

	// An update to the Game in the older tab doesn't replace the one opened since.
	await setUsername(page, 'Leo');
	await goOffline(context, backend);
	await expect(other.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
	await expect(other.getByRole('heading', { name: 'Yard two', exact: true })).toBeVisible();
	const required = page.getByRole('heading', { name: 'Connection required', exact: true });
	await expect(required).toBeVisible();

	// Reconnecting in the older tab isn't opening its Game again.
	backend.reconnect();
	await context.setOffline(false);
	await expect(page.getByRole('status').filter({ hasText: 'Back online' })).toBeVisible();
	await goOffline(context, backend);
	await expect(other.getByRole('status').filter({ hasText: offlineStatus })).toBeVisible();
	await expect(other.getByRole('heading', { name: 'Yard two', exact: true })).toBeVisible();

	// Reopening a Game makes it the latest again.
	backend.reconnect();
	await context.setOffline(false);
	await page.getByRole('link', { name: 'Your games', exact: true }).click();
	await page.getByRole('link', { name: /Yard one/ }).click();
	await expect(page.getByRole('heading', { name: 'Yard one', exact: true })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Back online' })).toBeVisible();
	await goOffline(context, backend);
	await expect(page.getByRole('heading', { name: 'Yard one', exact: true })).toBeVisible();
	await expect(required).toHaveCount(0);
	await expect(
		other.getByRole('heading', { name: 'Connection required', exact: true })
	).toBeVisible();
});
