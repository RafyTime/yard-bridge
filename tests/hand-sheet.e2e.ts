import { expect, type Page } from '@playwright/test';
import { orderedDeck, sameCard, type Card } from '../src/convex/cards';
import { card, cards, dealDeck } from './fixtures/controlled-random';
import { roundStatus, seatGuest, startRound } from './fixtures/game';
import { test, type Backend } from './fixtures/session';

test.use({ viewport: { width: 390, height: 844 } });

// Rafy's table, under the cancellation Ace rule.
async function openTable(page: Page, backend: Backend) {
	const gameURL = await seatGuest(page, backend, 'Sheet table', {
		configure: (page) =>
			page.getByRole('radio', { name: 'Cancel incoming effect', exact: true }).click()
	});
	await startRound(
		page,
		backend,
		dealDeck([cards('Kh 10d Ks Kd'), cards('7h 8d Qc 6c 7s')], card('9h'))
	);
	await expect(roundStatus(page)).toHaveText('Waiting for Mila…');
	return gameURL;
}

type Turn = { hand?: string; isTurn: boolean; draw?: number; cover?: boolean };
// Moves the Round straight to a turn: Rafy's hand over 9♥, or over a 6 to `cover`, and what an
// effect makes Rafy draw.
const setTurn = (backend: Backend, { hand, isTurn, draw, cover = false }: Turn) =>
	backend.edit(async (ctx) => {
		const round = (await ctx.db.query('rounds').first())!;
		const hands = await ctx.db.query('roundHands').collect();
		const seats = await ctx.db.query('seats').collect();
		const hostSeat = seats.find((seat) => seat._id === round.starterSeatId)!;
		const own = hands.find((held) => held.seatId === hostSeat._id)!;
		const other = hands.find((held) => held.seatId !== hostSeat._id)!;
		const top = card(cover ? '6h' : '9h');
		const mine: Card[] = hand ? cards(hand) : own.cards;
		const rest = orderedDeck.filter((item) => ![...mine, top].some((held) => sameCard(held, item)));
		await ctx.db.patch('roundHands', own._id, { cards: mine });
		await ctx.db.patch('roundHands', other._id, { cards: rest.slice(0, 5) });
		await ctx.db.patch('rounds', round._id, {
			version: round.version + 1,
			currentSeatId: isTurn ? own.seatId : other.seatId,
			playedPile: [top],
			activeSuit: 'hearts',
			mustCover: cover,
			drawPile: rest.slice(5),
			effect: draw ? { targetSeatId: own.seatId, drawCount: draw, skip: false } : null,
			handCounts: [
				{ seatId: own.seatId, cardCount: mine.length },
				{ seatId: other.seatId, cardCount: 5 }
			]
		});
	});

const panelOf = (page: Page) => page.getByRole('region', { name: /^(Your hand|Ваші карти)$/ });
const handleOf = (page: Page) =>
	page.getByRole('button', { name: /^(Full hand|Усі карти на руці)$/ });
const arrowOf = (page: Page) =>
	page.getByRole('button', { name: 'Show your full hand', exact: true });
const heightOf = async (page: Page) => Math.round((await panelOf(page).boundingBox())!.height);
/** The panel's height once it has stopped moving. */
async function restingHeight(page: Page) {
	let height = -1;
	await expect
		.poll(async () => {
			const before = height;
			height = await heightOf(page);
			return height === before;
		})
		.toBe(true);
	return height;
}
/** The gap between the last-move pill and the panel, negative when the panel covers it. */
async function pillGap(page: Page) {
	await restingHeight(page);
	const pill = (await page
		.getByRole('button', { name: /^(Recent moves|Останні ходи): / })
		.last()
		.boundingBox())!;
	return (await panelOf(page).boundingBox())!.y - pill.y - pill.height;
}
// Each compact card whose rank or small suit is cut off by the next card or the panel.
const coveredCards = (page: Page) =>
	panelOf(page)
		.getByRole('list')
		.evaluate((list) => {
			const items = [...list.querySelectorAll('li')];
			const bottom = list.getBoundingClientRect().bottom;
			return items.flatMap((item, i) => {
				const corner = document.createRange();
				corner.selectNodeContents(item.querySelector('button > div > span')!);
				const box = corner.getBoundingClientRect();
				const next = items[i + 1]?.getBoundingClientRect().left ?? Infinity;
				return box.right > next || box.bottom > bottom ? [item.textContent!.trim()] : [];
			});
		});
// Events carry their own times, so a flick is one however slow the machine running this is.
async function dragHandle(page: Page, by: number, { slow = false } = {}) {
	const box = (await handleOf(page).boundingBox())!;
	const [x, y] = [box.x + box.width / 2, box.y + 10];
	const start = Date.now() / 1000;
	const session = await page.context().newCDPSession(page);
	const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', dy: number, ms: number) =>
		session.send('Input.dispatchMouseEvent', {
			type,
			x,
			y: y + dy,
			timestamp: start + ms / 1000,
			button: 'left',
			buttons: type === 'mouseReleased' ? 0 : 1,
			clickCount: 1
		});
	await send('mousePressed', 0, 0);
	await send('mouseMoved', by / 2, 16);
	await send('mouseMoved', by, 32);
	// A finger that rests before lifting is no flick.
	await send('mouseReleased', by, slow ? 200 : 40);
	await session.detach();
	return restingHeight(page);
}

const twenty = '6c 6d 7c 7d 8c 8d 9c 9d 10c 10d 10h Jc Jd Qc Qd Qh Kc Kd Kh Ks';

test('a compact sheet keeps the last move clear on the smallest phone in Ukrainian', async ({
	page,
	backend
}) => {
	test.slow();
	const gameURL = await openTable(page, backend);
	await page.setViewportSize({ width: 320, height: 568 });
	await page.goto(`/uk${new URL(gameURL).search}`);
	await setTurn(backend, { hand: twenty, isTurn: true });
	await expect(roundStatus(page)).toContainText('Ваш хід.');
	await expect(handleOf(page)).toHaveAttribute('aria-expanded', 'false');
	expect(await pillGap(page)).toBeGreaterThanOrEqual(0);
	await page.evaluate(() => document.fonts.ready);
	expect(await coveredCards(page)).toEqual([]);
	await expect(page.getByRole('button', { name: 'Покласти', exact: true })).toBeInViewport({
		ratio: 1
	});
	await page.screenshot({ path: test.info().outputPath('compact-20-uk.png') });

	// Focus can't scroll the row down and cut the badges off.
	const row = panelOf(page).getByRole('list');
	await row.getByRole('button', { disabled: false }).last().focus();
	expect(await row.evaluate((list) => list.parentElement!.scrollTop)).toBe(0);

	// The longest titles, with a cover in hand and without one.
	for (const hand of [twenty, '7c 7d 8c 8d 9c 9d 10c 10d Jc Jd Qc Qd Kc Kd Ks Js Qs 8s 7s 9s']) {
		await setTurn(backend, { hand, isTurn: true, cover: true });
		await expect(roundStatus(page)).toContainText('Накрийте шістку картою масті');
		expect(await pillGap(page)).toBeGreaterThanOrEqual(0);
		await page.screenshot({
			path: test.info().outputPath(`compact-cover-${hand === twenty}-uk.png`)
		});
	}

	// On another turn too, the table keeps its room whatever the sheet's height.
	await setTurn(backend, { hand: twenty, isTurn: false });
	await expect(roundStatus(page)).toHaveText('Чекаємо на Mila…');
	const tableRoom = () =>
		panelOf(page).evaluate((panel) => panel.previousElementSibling!.scrollHeight);
	await restingHeight(page);
	const room = await tableRoom();
	await handleOf(page).click();
	await restingHeight(page);
	expect(await tableRoom()).toBe(room);

	const aces = ['Ac', 'Ad', 'Ah', 'As'];
	for (const count of [1, 2, 3, 4]) {
		const own = aces.slice(0, count);
		await setTurn(backend, {
			hand: [...twenty.split(' ').slice(0, 20 - count), ...own].join(' '),
			isTurn: true,
			draw: 5
		});
		const accept = page.getByRole('button', { name: 'Прийняти й узяти 5 карт', exact: true });
		await expect(accept).toBeInViewport({ ratio: 1 });
		const choices = panelOf(page).getByRole('list').getByRole('button', { disabled: false });
		await expect(choices).toHaveCount(count);
		expect(await pillGap(page)).toBeGreaterThanOrEqual(0);
		// The hand has scrolled to the Aces.
		await expect(choices.last()).toBeInViewport({ ratio: 0.5 });
		await expect(choices.first()).toBeInViewport({ ratio: 0.4 });
		const height = await heightOf(page);
		// The strip that shows of a covered card.
		await choices.first().click({ position: { x: 12, y: 24 } });
		await expect(page.getByRole('button', { name: /^Скасувати картою A/ })).toBeInViewport({
			ratio: 1
		});
		await expect(page.getByRole('button', { name: 'Назад', exact: true })).toBeInViewport({
			ratio: 1
		});
		expect(await restingHeight(page)).toBe(height);
		expect(await pillGap(page)).toBeGreaterThanOrEqual(0);
		await page.screenshot({ path: test.info().outputPath(`compact-aces-${count}-uk.png`) });
	}
});

test('turns, drags, flicks, taps and the arrow move the hand sheet between its heights', async ({
	page,
	backend
}) => {
	test.slow();
	await openTable(page, backend);
	const handle = handleOf(page);
	const pile = page.getByRole('img', { name: '9 of hearts', exact: true });
	await expect(handle).toHaveAttribute('aria-expanded', 'false');
	const compact = await restingHeight(page);
	const table = await pile.boundingBox();
	await expect(arrowOf(page)).toHaveCount(0);

	await setTurn(backend, { isTurn: true });
	await expect(handle).toHaveAttribute('aria-expanded', 'true');
	const expanded = await restingHeight(page);
	expect(expanded).toBeGreaterThan(compact);
	await page.screenshot({ path: test.info().outputPath('expanded.png') });

	// Down one height at a time, however long the swipe.
	expect(await dragHandle(page, 400)).toBe(compact);
	await expect(arrowOf(page)).toBeVisible();
	const lowest = await dragHandle(page, 30);
	expect(lowest).toBeLessThan(compact);
	// The hidden hand and actions can't be reached by keyboard or screen reader.
	await expect(panelOf(page).locator('[inert]')).toHaveCount(1);
	await page.screenshot({ path: test.info().outputPath('lowest.png') });
	// Up again: a flick, then a slow drag that falls short, then one that gets there.
	expect(await dragHandle(page, -30)).toBe(compact);
	expect(await dragHandle(page, -20, { slow: true })).toBe(compact);
	expect(await dragHandle(page, compact - expanded, { slow: true })).toBe(expanded);

	await handle.click();
	expect(await restingHeight(page)).toBe(compact);
	await arrowOf(page).click();
	expect(await restingHeight(page)).toBe(expanded);
	// By keyboard, focus moves from the arrow to the handle.
	await expect(handle).toBeFocused();
	await page.keyboard.press('Enter');
	expect(await restingHeight(page)).toBe(compact);
	await arrowOf(page).focus();
	await page.keyboard.press('Enter');
	await expect(handle).toBeFocused();
	expect(await restingHeight(page)).toBe(expanded);

	// Selecting a card is no reason to move.
	await page.getByRole('button', { name: 'Select K of hearts', exact: true }).click();
	expect(await restingHeight(page)).toBe(expanded);

	// The lowest height lasts through other turns and ends on yours.
	await setTurn(backend, { isTurn: false });
	expect(await restingHeight(page)).toBe(compact);
	expect(await dragHandle(page, 30)).toBe(lowest);
	await setTurn(backend, { isTurn: true });
	await expect(handle).toHaveAttribute('aria-expanded', 'true');
	expect(await restingHeight(page)).toBe(expanded);

	// Your turn shows your cards even when it starts under a finger that holds the sheet down.
	await setTurn(backend, { isTurn: false });
	await restingHeight(page);
	expect(await dragHandle(page, 30)).toBe(lowest);
	const held = (await handle.boundingBox())!;
	await page.mouse.move(held.x + 100, held.y + 10);
	await page.mouse.down();
	await page.mouse.move(held.x + 100, held.y);
	await setTurn(backend, { isTurn: true });
	await expect(roundStatus(page)).toContainText('Your turn.');
	await page.mouse.move(held.x + 100, held.y + 10);
	// Another finger lifting doesn't end the drag.
	await handle.dispatchEvent('pointerup', { pointerId: 99 });
	expect(await restingHeight(page)).toBe(lowest);
	await page.mouse.up();
	expect(await restingHeight(page)).toBe(expanded);

	// Turns that pass faster than the sheet moves still end at the last one's height.
	for (const isTurn of [false, true, false, true, false]) await setTurn(backend, { isTurn });
	await expect(roundStatus(page)).toHaveText('Waiting for Mila…');
	expect(await restingHeight(page)).toBe(compact);
	expect(await pile.boundingBox()).toEqual(table);
});

test('a Pending effect is accepted or cancelled with a chosen Ace, compact and expanded', async ({
	page,
	backend
}) => {
	test.slow();
	await openTable(page, backend);
	const handle = handleOf(page);
	const accept = page.getByRole('button', { name: 'Accept and draw 1 card', exact: true });
	const cancelWith = (suit: string) =>
		page.getByRole('button', { name: `Cancel with the A of ${suit}`, exact: true });
	const ace = (suit: string) =>
		page.getByRole('button', { name: `Select A of ${suit}`, exact: true });
	for (const expanded of [true, false]) {
		const effect = { hand: 'Kh 10d Ac Ad', isTurn: true, draw: 1 };
		await setTurn(backend, effect);
		await expect(handle).toHaveAttribute('aria-expanded', 'true');
		if (!expanded) await handle.click();
		await restingHeight(page);
		await ace('clubs').click();
		await expect(accept).toHaveCount(0);
		await page.screenshot({ path: test.info().outputPath(`ace-${expanded}.png`) });
		// Another Ace swaps them, and going back spends neither.
		await ace('diamonds').click();
		await expect(cancelWith('clubs')).toHaveCount(0);
		await page.getByRole('button', { name: 'Back', exact: true }).click();
		await accept.click();
		await expect.poll(() => backend.mutationCalls('rounds:accept')).toBe(expanded ? 1 : 2);
		expect(backend.mutationCalls('rounds:cancel')).toBe(expanded ? 0 : 1);

		// Another hand, so the turn counts as new.
		await setTurn(backend, { ...effect, hand: 'Kh 10d Qd Ac Ad' });
		await expect(accept).toBeVisible();
		await expect(handle).toHaveAttribute('aria-expanded', 'true');
		if (!expanded) await handle.click();
		await restingHeight(page);
		await ace('diamonds').click();
		await cancelWith('diamonds').click();
		await expect(roundStatus(page)).toHaveText('Waiting for Mila…');
		await expect(page.getByRole('img', { name: 'A of diamonds', exact: true })).toBeVisible();
	}
});

test('reduced motion changes the height at once and keeps the arrow still', async ({
	page,
	backend
}) => {
	test.slow();
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openTable(page, backend);
	await setTurn(backend, { isTurn: true });
	await expect(handleOf(page)).toHaveAttribute('aria-expanded', 'true');
	const heights = await handleOf(page).evaluate(async (handle: HTMLButtonElement) => {
		const panel = handle.closest('section')!;
		const seen = new Set([panel.offsetHeight]);
		handle.click();
		const end = performance.now() + 400;
		while (performance.now() < end) {
			await new Promise(requestAnimationFrame);
			seen.add(panel.offsetHeight);
		}
		return [...seen];
	});
	// The two heights, and at most one frame between them while the layout catches up.
	expect(heights.length).toBeGreaterThan(1);
	expect(heights.length).toBeLessThanOrEqual(3);
	const running = await arrowOf(page).evaluate(
		(arrow) => arrow.getAnimations({ subtree: true }).length
	);
	expect(running).toBe(0);
});

test('desktop keeps the panel without a sheet, with the same Ace selection', async ({
	page,
	backend
}) => {
	test.slow();
	await openTable(page, backend);
	await page.setViewportSize({ width: 1280, height: 800 });
	await setTurn(backend, { hand: 'Kh 10d Ac Ad', isTurn: true, draw: 1 });
	await expect(roundStatus(page)).toContainText('Or cancel the whole effect with an Ace.');
	await expect(handleOf(page)).toHaveCount(0);
	await expect(arrowOf(page)).toHaveCount(0);
	await page.getByRole('button', { name: 'Select A of clubs', exact: true }).click();
	await page.screenshot({ path: test.info().outputPath('desktop.png') });
	await page.getByRole('button', { name: 'Cancel with the A of clubs', exact: true }).click();
	await expect(page.getByRole('img', { name: 'A of clubs', exact: true })).toBeVisible();
});
