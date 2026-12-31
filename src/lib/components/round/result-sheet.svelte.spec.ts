import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';
import { overwriteGetLocale, locales } from '#lib/paraglide/runtime.js';
import * as m from '#lib/paraglide/messages.js';
import type { Game, Result } from '#lib/round/copy.js';
import { game, hand, id, result, round, seat } from '#lib/round/result.fixtures.js';
import '../../../routes/layout.css';
import ResultSheet from './result-sheet.svelte';

type Props = ComponentProps<typeof ResultSheet>;
const milaWon = { kind: 'emptyHand', seatId: id('Mila') } as const;
const players = ['Rafy', 'Mila', 'Dasha', 'Oleh'];
const held = [
	{ rank: 'K', suit: 'hearts' },
	{ rank: 'A', suit: 'spades' }
] as const;

/** Dasha crossed the cutoff, so the others vote. `votes` names who agreed so far. */
function vote({ votes = [], ...props }: { votes?: string[] } & Partial<Props> = {}): Props {
	const hands = [
		{ ...hand('Rafy', 25, 140), cards: [...held] },
		hand('Mila', 0, 60),
		hand('Dasha', 65, 225, 'crossed'),
		hand('Oleh', 20, 110)
	];
	return sheet(game(players.map((name) => seat(name))), result(hands, milaWon), {
		table: round(undefined, {
			decision: { remaining: ['Rafy', 'Mila', 'Oleh'].map(id), votes: votes.map(id) }
		}),
		...props
	});
}
const sheet = (game: Game, result: Result, props: Partial<Props> = {}): Props => ({
	game,
	result,
	table: round(),
	from: 0,
	back: '/games',
	moving: false,
	readOnly: false,
	failed: false,
	onvote: () => {},
	onnext: () => {},
	onreserve: () => {},
	onposition: () => {},
	...props
});

/** Renders in the room that the smallest phone's table leaves the sheet. */
async function show(props: Props) {
	const container = document.createElement('div');
	container.style.cssText = 'position:fixed;inset:auto 0 0;height:395px';
	document.body.append(container);
	return render(ResultSheet, { target: container, props });
}
const region = () => page.getByRole('region').element();
/** The sheet's height once it has stopped moving. */
async function height() {
	let last = -1;
	await expect
		.poll(() => {
			const before = last;
			last = Math.round(region().getBoundingClientRect().height);
			return last === before;
		})
		.toBe(true);
	return last;
}
/** Wholly on screen once the sheet has risen, give or take the rounding of its position. */
async function expectOnScreen(element: Element) {
	expect(element.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
	await expect
		.poll(() => element.getBoundingClientRect().bottom)
		.toBeLessThanOrEqual(innerHeight + 0.5);
}
const button = (name: string) => page.getByRole('button', { name, exact: true });

beforeEach(async () => {
	overwriteGetLocale(() => 'en');
	document.body.replaceChildren();
	await page.viewport(320, 568);
});

describe('the vote to continue', () => {
	it.each(locales)('fits the smallest phone with the longest names in %s', async (locale) => {
		overwriteGetLocale(() => locale);
		const long = (letter: string) => letter.repeat(24);
		const seats = players.map((name, i) => ({ ...seat(name), username: long('WMQO'[i]) }));
		const hands = [
			hand('Rafy', 25, 140),
			hand('Mila', 0, 60),
			hand('Dasha', 65, 225, 'crossed'),
			hand('Oleh', 20, 210, 'crossed')
		];
		await show(
			sheet(game(seats), result(hands, milaWon), {
				table: round(undefined, { decision: { remaining: [id('Rafy'), id('Mila')], votes: [] } })
			})
		);
		await height();
		await document.fonts.ready;
		for (const label of [m.round_decision_continue(), m.round_decision_end()]) {
			await expectOnScreen(button(label).element());
			const { scrollWidth, clientWidth } = button(label).element();
			expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
		}
		for (const row of page.getByRole('list').first().element().children) {
			row.scrollIntoView({ block: 'nearest' });
			const list = row.parentElement!.getBoundingClientRect();
			const box = row.firstElementChild!.getBoundingClientRect();
			expect(box.top).toBeGreaterThanOrEqual(list.top - 1);
			expect(box.top + 24).toBeLessThanOrEqual(list.bottom);
		}
		await button(m.round_decision_end()).click();
		await expect.element(button(m.round_cancel_back())).toBeVisible();
		for (const label of [m.round_decision_confirm_end(), m.round_cancel_back()])
			await expectOnScreen(button(label).element());
	});

	it('asks before ending the Game, and going back sends nothing', async () => {
		const onvote = vi.fn();
		await show(vote({ onvote }));
		const before = await height();
		const place = button('End the game').element().getBoundingClientRect();
		await button('End the game').click();
		await expect.element(page.getByText('End the game for everyone?')).toBeVisible();
		// The same place, so a double tap on either never reaches a button that votes.
		expect(button('Back').element().getBoundingClientRect()).toEqual(place);
		expect(await height()).toBe(before);
		await expect.element(button('Back')).toHaveFocus();
		await button('Back').click();
		await expect.element(button('End the game')).toHaveFocus();
		expect(onvote).not.toHaveBeenCalled();
		await button('End the game').click();
		await button('Yes, end it').click();
		expect(onvote.mock.calls).toEqual([[false]]);
	});

	it('names who the table waits for once you voted, at the same height', async () => {
		const screen = await show(vote());
		const before = await height();
		await screen.rerender(vote({ votes: ['Rafy'] }));
		await expect.element(page.getByText('Waiting for Mila and Oleh')).toBeVisible();
		await expect.element(button('Continue playing')).not.toBeInTheDocument();
		expect(await height()).toBe(before);
		const rows = page.getByRole('list', { name: 'Scores', exact: true }).element().children;
		expect([...rows].map((row) => /Voted|Hasn’t voted/.exec(row.textContent!)?.[0])).toEqual([
			'Hasn’t voted',
			'Hasn’t voted',
			'Voted',
			undefined
		]);
	});

	it.each([
		['crossed the cutoff', 'Dasha', 'Will the others continue without you?'],
		['was already out', 'Lina', 'Continue without Dasha?']
	])('shows no buttons to a player who %s', async (_, viewer, question) => {
		const props = vote();
		await show({
			...props,
			game: { ...props.game, viewerSeatId: id(viewer), seats: [...props.game.seats, seat('Lina')] }
		});
		await expect.element(page.getByText(question)).toBeVisible();
		await expect.element(page.getByText('Waiting for Rafy, Mila, and Oleh')).toBeVisible();
		await expect.element(button('Continue playing')).not.toBeInTheDocument();
	});

	it('disables its buttons while a vote is on its way or offline, and shows a failure', async () => {
		const screen = await show(vote({ moving: true }));
		await expect.element(button('Please wait…')).toBeDisabled();
		await expect.element(button('End the game')).toBeDisabled();
		await screen.rerender(vote({ readOnly: true }));
		await expect.element(button('Continue playing')).toBeDisabled();
		await expect.element(button('End the game')).toBeDisabled();
		await screen.rerender(vote({ failed: true }));
		await expect.element(page.getByRole('alert')).toBeVisible();
		await expect.element(button('Continue playing')).toBeEnabled();
	});
});

it('the arrow opens everyone’s cards by keyboard, with the vote still in reach', async () => {
	const onvote = vi.fn();
	await page.viewport(390, 844);
	await show(vote({ onvote }));
	await height();
	const card = page.getByText('K of hearts: 10', { exact: true });
	expect(card.element().closest('[inert]')).not.toBeNull();
	button('Show everyone’s cards').element().focus();
	await userEvent.keyboard('{Enter}');
	await expect.element(button('Show scores')).toHaveFocus();
	await expect.poll(() => card.element().closest('[inert]')).toBeNull();
	await button('Continue playing').click();
	expect(onvote.mock.calls).toEqual([[true]]);
});

describe('other endings', () => {
	it('a stopped Round shows no points', async () => {
		const hands = [{ ...hand('Rafy', 0, 40), cards: [...held] }, hand('Mila', 0, 60)];
		await show(
			sheet(game(['Rafy', 'Mila'].map((name) => seat(name))), result(hands, { kind: 'stopped' }))
		);
		await expect.element(page.getByText('Round stopped')).toBeVisible();
		const scores = page.getByRole('list', { name: 'Scores', exact: true }).element();
		expect(scores.textContent).toContain('Game score 40');
		expect(scores.textContent).not.toContain('points');
		expect(scores.textContent).toContain('K of hearts');
		expect(scores.textContent).not.toContain('K of hearts:');
	});

	it('an abandoned Game has no ranking and leads back to the games', async () => {
		const seats = ['Rafy', 'Mila'].map((name) => seat(name));
		await show(
			sheet(
				game(seats, 'abandoned'),
				result([hand('Rafy', 0, 40), hand('Mila', 0, 60)], { kind: 'stopped' })
			)
		);
		await expect.element(page.getByText('Game abandoned')).toBeVisible();
		await expect.element(page.getByText(/^Place/)).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('link', { name: 'Your games' }))
			.toHaveAttribute('href', '/games');
	});

	it('a finished Game ranks every player and names everyone who shares the win', async () => {
		const seats = [
			seat('Oleh', { removedInRound: 2, score: 30 }),
			seat('Dasha', { rank: 3, eliminatedInRound: 4, score: 214 }),
			seat('Rafy', { rank: 1, score: 60 }),
			seat('Mila', { rank: 1, score: 60 })
		];
		await show(
			sheet(
				game(seats, 'finished'),
				result([hand('Rafy', 10, 60), hand('Mila', 0, 60)], { kind: 'exhausted' })
			)
		);
		await expect.element(page.getByText('Rafy and Mila share the win')).toBeVisible();
		const rows = [
			...page.getByRole('list', { name: 'Final ranking', exact: true }).element().children
		].map((row) => row.textContent!);
		expect(rows[0]).toMatch(/Place 1.*You.*Game score 60/s);
		expect(rows[1]).toMatch(/Place 1.*Mila/s);
		expect(rows[2]).toMatch(/Place 3.*Dasha.*Eliminated in round 4/s);
		expect(rows[3]).toMatch(/Oleh.*Removed in round 2, unranked/s);
		expect(rows[3]).not.toContain('Place');
	});
});
