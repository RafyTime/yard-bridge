import { expect, type Page } from '@playwright/test';
import { card, cards, dealDeck } from './fixtures/controlled-random';
import { resultSheet, seatGuest, startRound } from './fixtures/game';
import { test, type Backend } from './fixtures/session';
import { dragFrom, restingSheetHeight } from './fixtures/sheet';

test.use({ viewport: { width: 390, height: 844 } });

const longest = (letter: string) => letter.repeat(24);

// Rafy's table of four, whose Round Mila won while Dasha crossed the cutoff, so the others vote.
async function openVote(page: Page, backend: Backend, { long = false } = {}) {
	const gameURL = await seatGuest(page, backend, 'Vote table');
	await startRound(
		page,
		backend,
		dealDeck([cards('Kh 10d Ks Kd'), cards('7h 8d Qc 6c 7s')], card('9h'))
	);
	await expect(page.getByRole('list', { name: 'Your hand', exact: true })).toBeVisible();
	await backend.edit(async (ctx) => {
		const round = (await ctx.db.query('rounds').first())!;
		const { gameId } = round;
		for (const username of ['Dasha', 'Oleh']) {
			const userId = await ctx.db.insert('users', {
				username: long ? longest(username[0]) : username,
				avatar: { illustration: 'classic', color: 'mint' }
			});
			await ctx.db.insert('seats', { gameId, userId, score: 0, ready: true });
		}
		const seats = await ctx.db.query('seats').collect();
		const scored = [
			{ cards: cards('Kh Ac'), points: 25, score: 140 },
			{ cards: [], points: 0, score: 60 },
			{ cards: cards('Qs Ad'), points: 65, score: 225, outcome: 'crossed' as const },
			{ cards: cards('Jc'), points: 20, score: 110 }
		];
		const hands = seats.map((seat, i) => ({ seatId: seat._id, finishBonus: 0, ...scored[i] }));
		for (const { seatId, score } of hands) await ctx.db.patch('seats', seatId, { score });
		if (long) await ctx.db.patch('users', seats[1].userId, { username: longest('W') });
		await ctx.db.patch('rounds', round._id, {
			version: round.version + 1,
			handCounts: hands.map((hand) => ({ seatId: hand.seatId, cardCount: hand.cards.length })),
			result: { ending: { kind: 'emptyHand', seatId: seats[1]._id }, multiplier: 1, hands },
			continueVotes: []
		});
	});
	await expect(resultSheet(page).or(page.getByRole('region', { name: /раунду/ }))).toBeVisible();
	return gameURL;
}

const headerOf = (page: Page) => resultSheet(page).getByText('Mila wins round 1', { exact: true });
const continueButton = (page: Page) =>
	page.getByRole('button', { name: 'Continue playing', exact: true });

test('a player checks everyone’s cards, then votes, at every height of the sheet', async ({
	page,
	backend
}) => {
	test.slow();
	await openVote(page, backend);
	const sheet = resultSheet(page);
	const pile = page.getByRole('img', { name: '9 of hearts', exact: true });
	const seatScore = page
		.getByRole('list', { name: 'Players', exact: true })
		.getByText('→ 60', { exact: true });
	const header = headerOf(page);
	const drag = async (by: number, options?: { slow?: boolean }) => {
		await dragFrom(page, header, by, options);
		return restingSheetHeight(sheet);
	};
	const cardsArrow = page.getByRole('button', { name: 'Show everyone’s cards', exact: true });
	const scoresArrow = page.getByRole('button', { name: 'Show scores', exact: true });

	// It opens at the scores, which the table then leaves to the sheet.
	const scores = await restingSheetHeight(sheet);
	const table = await pile.boundingBox();
	await expect(cardsArrow).toBeVisible();
	await expect(seatScore).toBeHidden();
	await expect(continueButton(page)).toBeInViewport({ ratio: 1 });

	// A drag, a tap and the arrow all reach the cards.
	const full = await drag(-60);
	expect(full).toBeGreaterThan(scores);
	await expect(sheet.getByText('Q of spades: 50', { exact: true })).toBeAttached();
	await expect(sheet.locator('[inert]')).toHaveCount(0);
	await expect(continueButton(page)).toBeInViewport({ ratio: 1 });
	// One swipe down, however long, stops at the scores; the next hides them.
	expect(await drag(400)).toBe(scores);
	const lowest = await drag(60);
	expect(lowest).toBeLessThan(scores);
	await expect(seatScore).toBeVisible();
	await expect(continueButton(page)).toBeInViewport({ ratio: 1 });
	await scoresArrow.click();
	expect(await restingSheetHeight(sheet)).toBe(scores);
	await header.click();
	expect(await restingSheetHeight(sheet)).toBe(full);
	await sheet
		.getByRole('list', { name: 'Scores', exact: true })
		.click({ position: { x: 5, y: 5 } });
	expect(await restingSheetHeight(sheet)).toBe(scores);
	expect(await pile.boundingBox()).toEqual(table);

	// The dimmed table and its menus still work.
	await page.getByRole('button', { name: 'Game menu', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Game menu', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// Checking the cards doesn't leave the vote, which goes once however often it is pressed.
	await cardsArrow.click();
	expect(await restingSheetHeight(sheet)).toBe(full);
	const resume = backend.pauseNextMutation('rounds:vote');
	await continueButton(page).click();
	await expect(page.getByRole('button', { name: 'Please wait…', exact: true })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'End the game', exact: true })).toBeDisabled();
	resume();
	await expect(sheet.getByText('Waiting for Mila and Oleh', { exact: true })).toBeVisible();
	expect(await restingSheetHeight(sheet)).toBe(full);
	expect(backend.mutationCalls('rounds:vote')).toBe(1);
});

test('ending the Game takes a confirmation, and the open sheet becomes the final ranking', async ({
	page,
	backend
}) => {
	test.slow();
	await openVote(page, backend);
	const sheet = resultSheet(page);
	const end = page.getByRole('button', { name: 'End the game', exact: true });
	await end.click();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(end).toBeFocused();
	expect(backend.mutationCalls('rounds:vote')).toBe(0);

	// From the lowest height too, and the ranking raises the sheet.
	await dragFrom(page, headerOf(page), 60);
	await expect(page.getByRole('button', { name: 'Show scores', exact: true })).toBeVisible();
	await end.click();
	await page.getByRole('button', { name: 'Yes, end it', exact: true }).click();
	await expect(sheet.getByText('Mila wins the game', { exact: true })).toBeVisible();
	const rows = sheet
		.getByRole('list', { name: 'Final ranking', exact: true })
		.locator(':scope > li');
	await expect(rows).toHaveText([
		/Place 1.*Mila/s,
		/Place 2.*Oleh/s,
		/Place 3.*You/s,
		/Place 4.*Dasha/s
	]);
	await expect(rows.first()).toBeInViewport({ ratio: 1 });
	await expect(sheet.getByRole('link', { name: 'Your games', exact: true })).toBeInViewport({
		ratio: 1
	});
});

test('a Game that finishes under a finger pulling the sheet down still shows its ranking', async ({
	page,
	backend
}) => {
	test.slow();
	await openVote(page, backend);
	const sheet = resultSheet(page);
	const scores = await restingSheetHeight(sheet);
	const held = (await headerOf(page).boundingBox())!;
	await page.mouse.move(held.x + 20, held.y + 5);
	await page.mouse.down();
	await page.mouse.move(held.x + 20, held.y + 400);
	expect(await restingSheetHeight(sheet)).toBeLessThan(scores);
	await backend.edit(async (ctx) => {
		const round = (await ctx.db.query('rounds').first())!;
		await ctx.db.patch('rounds', round._id, {
			version: round.version + 1,
			continueVotes: undefined
		});
		await ctx.db.patch('games', round.gameId, { status: 'finished' });
	});
	await expect(sheet.getByText('Mila wins the game', { exact: true })).toBeVisible();
	await page.mouse.up();
	const ranking = sheet.getByRole('list', { name: 'Final ranking', exact: true });
	await expect(ranking.locator(':scope > li').first()).toBeInViewport({ ratio: 1 });
});

test('the result rises into place when the Round ends', async ({ page, backend }) => {
	test.slow();
	// Notes where the sheet's top edge is in every frame, from before it is there.
	await page.addInitScript(() => {
		const tops = new Set<number>();
		Object.assign(window, { tops });
		requestAnimationFrame(function note() {
			const sheet = document.querySelector('section[aria-label$=" result"]');
			if (sheet) tops.add(Math.round(sheet.getBoundingClientRect().top));
			requestAnimationFrame(note);
		});
	});
	await openVote(page, backend);
	await restingSheetHeight(resultSheet(page));
	const tops = await page.evaluate(() => [...(window as Window & { tops?: Set<number> }).tops!]);
	expect(tops.length).toBeGreaterThan(2);
	expect(tops[0]).toBeGreaterThan(tops.at(-1)!);
});

test('the vote and every score fit the smallest phone with the longest names', async ({
	page,
	backend
}) => {
	test.slow();
	const gameURL = await openVote(page, backend, { long: true });
	await page.setViewportSize({ width: 320, height: 568 });
	for (const [locale, choices] of [
		['', ['Continue playing', 'End the game']],
		['uk', ['Грати далі', 'Завершити гру']],
		['es', ['Seguir jugando', 'Terminar partida']]
	] as const) {
		await page.goto(`/${locale}${new URL(gameURL).search}`);
		for (const name of choices)
			await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 0.99 });
		const rows = page
			.getByRole('list', { name: /^(Scores|Рахунок|Puntuación)$/ })
			.locator(':scope > li');
		await expect(rows).toHaveCount(4);
		for (const row of await rows.all()) {
			await row.scrollIntoViewIfNeeded();
			await expect(row.locator('p').first()).toBeInViewport({ ratio: 0.9 });
		}
		for (const name of choices)
			await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 0.99 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
			true
		);
	}
});

test('reduced motion shows the result in its final state', async ({ page, backend }) => {
	test.slow();
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openVote(page, backend);
	const sheet = resultSheet(page);
	await expect(sheet.getByText('Over 200', { exact: true })).toHaveCSS('opacity', '1');
	const score = sheet
		.getByRole('list', { name: 'Scores', exact: true })
		.getByText('225', { exact: true });
	await expect(score).toBeVisible();
	const moving = () =>
		sheet.evaluate(
			(section) =>
				section
					.parentElement!.getAnimations({ subtree: true })
					.filter((animation) => animation.playState === 'running').length
		);
	await expect.poll(moving).toBe(0);
});

test('desktop shows the whole result without a sheet to drag', async ({ page, backend }) => {
	test.slow();
	await page.setViewportSize({ width: 1280, height: 800 });
	await openVote(page, backend);
	const sheet = resultSheet(page);
	await expect(sheet.getByText('Q of spades: 50', { exact: true })).toBeAttached();
	await expect(sheet.locator('[inert]')).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Show (scores|everyone’s cards)$/ })).toHaveCount(
		0
	);
	const height = await restingSheetHeight(sheet);
	await headerOf(page).click();
	expect(await restingSheetHeight(sheet)).toBe(height);
	await expect(continueButton(page)).toBeInViewport({ ratio: 1 });
});
