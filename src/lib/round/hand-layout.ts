import { ranks, type Card } from '../../convex/cards';

// The Adaptive hand (#48): sorted by rank, with a small gap between ranks.
export const handCard = { width: 64, height: 90 };
const gap = 6;
const rankGap = 6;
// Every card keeps at least this much showing, so it stays readable and tappable.
export const minStrip = 28;
// The front row covers the back row's lower half, leaving its rank and small suit visible.
export const rowOffset = 50;

// The compact sheet (#94) shows the top of one row: room for a lifted card and its badge, then the
// rank and small suit. A covered card keeps enough width for its rank; "10" is the widest.
export const compactHand = { lift: 12, height: 66 };
const compactStrip = 30;
const compactTenStrip = 36;

// Room above the full hand for a lifted card and its badges.
export const handLift = 20;
export const fullHandHeight = (rows: number) => handLift + handCard.height + (rows - 1) * rowOffset;

export type HandSpot = { card: Card; x: number; y: number };

// Where each card of the hand sits inside a strip `width` pixels wide: one row while every card
// keeps a `minStrip` strip, otherwise the fewest tucked rows that keep it (two for any hand a
// Round normally reaches). Rows are cut evenly, moved to a nearby rank boundary when that still
// fits, so a group of one rank stays together.
export function layoutHand(hand: readonly Card[], width: number) {
	const cards = sorted(hand);
	const fits = (chunks: Card[][]) =>
		chunks.every((chunk) => chunk.length < 2 || stepOf(chunk, width) >= minStrip);
	for (let rows = 1; ; rows++) {
		const chunks = [split(cards, rows, true), split(cards, rows, false)].find(fits);
		// A row of one card always fits, so the loop ends by the time every card has its own row.
		if (chunks || rows >= cards.length) {
			const placed = chunks ?? split(cards, rows, false);
			return {
				rows: placed.length,
				cards: placed.flatMap((chunk, index) => row(chunk, width, index * rowOffset))
			};
		}
	}
}

const sorted = (hand: readonly Card[]) =>
	hand.toSorted((a, b) => ranks.indexOf(a.rank) - ranks.indexOf(b.rank));

// Where each card sits in the compact sheet's single row, in the same order as `layoutHand`. The
// row fits `width` while every covered rank stays readable, and is wider than it otherwise.
export function layoutCompactHand(hand: readonly Card[], width: number) {
	const cards = sorted(hand);
	const covered = cards.slice(0, -1);
	const tens = covered.filter(({ rank }) => rank === '10').length;
	const room = width - handCard.width;
	const even = room / Math.max(covered.length, 1);
	// When an even share is too tight for a 10, the other cards share what the 10s leave.
	const step =
		even >= compactTenStrip
			? Math.min(even, handCard.width + gap)
			: (room - tens * compactTenStrip) / Math.max(covered.length - tens, 1);
	let end = 0;
	const xs = cards.map(({ rank }) => {
		const x = end;
		end += Math.max(step, rank === '10' ? compactTenStrip : compactStrip);
		return x;
	});
	const taken = (xs.at(-1) ?? 0) + handCard.width;
	const offset = Math.max(0, (width - taken) / 2);
	return {
		width: Math.max(width, taken),
		cards: cards.map((card, i) => ({ card, x: xs[i] + offset }))
	};
}

function split(cards: readonly Card[], rows: number, atRanks: boolean) {
	const cuts = [0];
	for (let index = 1; index < rows; index++) {
		const even = Math.round((cards.length * index) / rows);
		const cut =
			(atRanks ? [0, 1, -1, 2, -2] : [])
				.map((delta) => even + delta)
				.find((i) => i > cuts.at(-1)! && cards[i] && cards[i].rank !== cards[i - 1].rank) ?? even;
		cuts.push(cut);
	}
	return cuts.map((cut, index) => cards.slice(cut, cuts[index + 1]));
}

// The distance between neighbouring cards of one rank; below the card width they overlap.
function stepOf(cards: readonly Card[], width: number) {
	const breaks = cards.filter((card, i) => i > 0 && card.rank !== cards[i - 1].rank).length;
	return Math.min(
		handCard.width + gap,
		(width - handCard.width - breaks * rankGap) / Math.max(cards.length - 1, 1)
	);
}

function row(cards: readonly Card[], width: number, y: number): HandSpot[] {
	const step = stepOf(cards, width);
	let x = 0;
	const xs = cards.map((card, i) => {
		if (i > 0) x += step + (card.rank !== cards[i - 1].rank ? rankGap : 0);
		return x;
	});
	const offset = (width - (x + handCard.width)) / 2;
	return cards.map((card, i) => ({ card, x: xs[i] + offset, y }));
}
