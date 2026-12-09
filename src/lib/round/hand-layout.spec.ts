import { describe, expect, it } from 'vite-plus/test';
import type { Card } from '../../convex/cards';
import { layoutHand } from './hand-layout';

const hand = (labels: string) =>
	labels.split(' ').map((label): Card => {
		const suit = { c: 'clubs', d: 'diamonds', h: 'hearts', s: 'spades' } as const;
		return {
			rank: label.slice(0, -1) as Card['rank'],
			suit: suit[label.at(-1) as keyof typeof suit]
		};
	});
const short = (card: Card) => `${card.rank}${card.suit[0]}`;

describe('layoutHand', () => {
	it('sorts a small hand by rank and lays it out in one row without overlap', () => {
		const layout = layoutHand(hand('Kh 6s 9c 9h'), 360);
		expect(layout.rows).toBe(1);
		expect(layout.cards.map(({ card }) => short(card))).toEqual(['6s', '9c', '9h', 'Kh']);
		const xs = layout.cards.map(({ x }) => x);
		// 64px cards with a 6px gap, plus 6px more between ranks, centred in 360px.
		expect(xs).toEqual([37, 113, 183, 259]);
		expect(layout.cards.every(({ y }) => y === 0)).toBe(true);
	});

	it('splits a hand too large for 28px strips into two rows at a rank boundary', () => {
		const layout = layoutHand(hand('Qs 6c 6d 7c 7d 8c 8d 9c 9d 10c 10d Jc Jd Qc'), 360);
		expect(layout.rows).toBe(2);
		const back = layout.cards.filter(({ y }) => y === 0).map(({ card }) => short(card));
		const front = layout.cards.filter(({ y }) => y > 0).map(({ card }) => short(card));
		expect(back).toEqual(['6c', '6d', '7c', '7d', '8c', '8d', '9c', '9d']);
		expect(front).toEqual(['10c', '10d', 'Jc', 'Jd', 'Qs', 'Qc']);
		for (const row of [0, 1]) {
			const xs = layout.cards.filter(({ y }) => y > 0 === !!row).map(({ x }) => x);
			for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(28);
		}
	});

	it('cuts evenly when the nearby rank boundary would leave a row too tight', () => {
		// Rank groups of 4, 1, 4 and 4: the only boundary near the middle puts 9 cards up front.
		const layout = layoutHand(hand('6c 6d 6h 6s 7c 8c 8d 8h 8s 9c 9d 9h 9s'), 288);
		expect(layout.rows).toBe(2);
	});

	it('adds a row rather than shrinking strips below 28px', () => {
		const deck = ['c', 'd', 'h'].flatMap((suit) =>
			['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].map((rank) => rank + suit)
		);
		const layout = layoutHand(hand(deck.join(' ')), 360);
		expect(layout.rows).toBe(3);
		for (const y of new Set(layout.cards.map(({ y }) => y))) {
			const xs = layout.cards.filter((spot) => spot.y === y).map(({ x }) => x);
			for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(28);
		}
	});

	it('keeps a hand in one row while every card shows at least 28px', () => {
		const layout = layoutHand(hand('6c 7c 8c 9c 10c Jc Qc Kc Ac'), 360);
		expect(layout.rows).toBe(1);
		const xs = layout.cards.map(({ x }) => x);
		expect(Math.min(...xs.slice(1).map((x, i) => x - xs[i]))).toBeGreaterThanOrEqual(28);
	});
});
