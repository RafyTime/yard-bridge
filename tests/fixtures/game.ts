import { expect, type Page } from '@playwright/test';
import type { Card } from '../../src/convex/cards';
import { choice, orderedDeck, shuffleValues } from './controlled-random';
import { openAccount, signInAs, switchAccount, type Backend } from './session';

// Saves a username from the account sheet, as a player would.
export async function setUsername(page: Page, username: string) {
	const account = await openAccount(page);
	await account.getByLabel('Username', { exact: true }).fill(username);
	await account.getByLabel('Username', { exact: true }).press('Enter');
	await page.keyboard.press('Escape');
	await expect(account).toHaveCount(0);
}

export async function reviewRules(page: Page) {
	const review = page.getByRole('button', { name: 'Review and start', exact: true });
	const ready = page.getByRole('button', { name: 'I have reviewed these rules', exact: true });
	await expect(review.or(ready).first()).toBeVisible();
	if (await review.isVisible()) await review.click();
	await ready.click();
	await expect(ready).toHaveCount(0);
	if (await page.getByRole('dialog').count())
		await page.getByRole('button', { name: 'Close', exact: true }).click();
}

// Opens the current Game's invitation sheet and returns its link.
export async function invitationLink(page: Page) {
	await page.getByRole('button', { name: 'Get invitation link' }).click();
	const link = await page.getByLabel('Invitation link', { exact: true }).inputValue();
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	return link;
}

// Seats Rafy as Host and Mila as guest in a new Game, both ready, and returns to Rafy's account.
// `configure` changes the Table rules before anyone reviews them; `start` is the app's first page.
export async function seatGuest(
	page: Page,
	backend: Backend,
	name: string,
	{ configure, start = '/' }: { configure?: (page: Page) => Promise<void>; start?: string } = {}
) {
	await page.goto(start);
	await signInAs(page, backend, 'host@example.com');
	await setUsername(page, 'Rafy');
	await page.getByRole('button', { name: 'New game', exact: true }).click();
	await page.getByLabel('Game name').fill(name);
	await page.getByRole('button', { name: 'Create private game' }).click();
	if (configure) {
		await page.getByRole('radio', { name: 'Table rules', exact: true }).click();
		await configure(page);
		await page.getByRole('button', { name: 'Apply rules', exact: true }).click();
		await page.getByRole('radio', { name: 'Players', exact: true }).click();
	}
	const invitation = await invitationLink(page);
	const gameURL = page.url();
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await setUsername(page, 'Mila');
	await page.getByRole('button', { name: 'Request a seat', exact: true }).click();
	await switchAccount(page, backend, gameURL, 'host@example.com');
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await reviewRules(page);
	await switchAccount(page, backend, invitation, 'guest@example.com');
	await reviewRules(page);
	await switchAccount(page, backend, gameURL, 'host@example.com');
	return gameURL;
}

// The status line above the hand.
export const roundStatus = (page: Page) =>
	page
		.getByRole('region', { name: /^(Your hand|Ваші карти)$/ })
		.getByRole('status')
		.first();

// The sheet that takes the hand's place once a Round or the Game has ended.
export const resultSheet = (page: Page) =>
	page.getByRole('region', { name: /^(Round \d+ result|Final ranking)$/ });

// Deals `deck` with Rafy as the starter.
export async function startRound(page: Page, backend: Backend, deck: Card[]) {
	backend.scriptNextRound([...shuffleValues(orderedDeck, deck), choice(0, 2)]);
	await page.getByRole('button', { name: 'Review and start', exact: true }).click();
	await page.getByRole('button', { name: 'Start first round', exact: true }).click();
}
