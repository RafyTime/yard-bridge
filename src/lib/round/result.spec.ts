import { describe, expect, it } from 'vite-plus/test';
import { outcomeOf, progressOf, standingsOf } from '#lib/round/result.js';
import { game, hand, id, result, round, seat, type Hand } from '#lib/round/result.fixtures.js';

describe('standingsOf', () => {
	const milaWon = { kind: 'emptyHand', seatId: id('Mila') } as const;

	it('puts the lowest score first and whoever crossed the cutoff last', () => {
		const hands = [
			hand('Dasha', 65, 225, 'crossed'),
			hand('Rafy', 35, 140),
			hand('Mila', 0, 60),
			hand('Oleh', 30, 0, 'reset')
		];
		const table = game(['Rafy', 'Mila', 'Dasha', 'Oleh'].map((name) => seat(name)));
		expect(standingsOf(table, result(hands, milaWon)).map(({ seat }) => seat.username)).toEqual([
			'Oleh',
			'Mila',
			'Rafy',
			'Dasha'
		]);
	});

	it('ranks every Seat of a finished Game, with removed players last', () => {
		const table = game(
			[
				seat('Oleh', { removedInRound: 2 }),
				seat('Dasha', { rank: 3, eliminatedInRound: 3 }),
				seat('Rafy', { rank: 2 }),
				seat('Mila', { rank: 1 })
			],
			'finished'
		);
		const standings = standingsOf(
			table,
			result([hand('Rafy', 35, 220, 'crossed'), hand('Mila', 0, 60)], milaWon)
		);
		expect(standings.map(({ seat, hand }) => [seat.username, hand?.score])).toEqual([
			['Mila', 60],
			['Rafy', 220],
			['Dasha', undefined],
			['Oleh', undefined]
		]);
	});
});

describe('progressOf', () => {
	const at = (count: number, entry: Hand) =>
		progressOf({ seat: seat('Rafy'), hand: entry }, 200, count);

	it('counts up from the earlier score, set apart from this Round’s points', () => {
		expect(at(0, hand('Rafy', 40, 140))).toMatchObject({ score: 100, bar: 50, earlier: 50 });
		expect(at(0.5, hand('Rafy', 40, 140))).toMatchObject({ score: 120, bar: 60, earlier: 50 });
		expect(at(1, hand('Rafy', 40, 140))).toMatchObject({ score: 140, bar: 70, earlier: 50 });
	});

	it('is close from 75% of the cutoff and over past it', () => {
		expect(at(1, hand('Rafy', 9, 149)).zone).toBe('clear');
		expect(at(1, hand('Rafy', 10, 150)).zone).toBe('close');
		expect(at(1, hand('Rafy', 10, 201, 'crossed'))).toMatchObject({ zone: 'over', bar: 100 });
	});

	it('reaches the cutoff before an exact hit resets it', () => {
		expect(at(0, hand('Rafy', 60, 0, 'reset'))).toMatchObject({ score: 140, earlier: 70 });
		expect(at(1, hand('Rafy', 60, 0, 'reset'))).toMatchObject({ score: 0, bar: 0, earlier: 0 });
	});

	it('shrinks for a Finish bonus and stays on the bar below zero', () => {
		expect(at(1, hand('Rafy', -20, 85))).toMatchObject({ score: 85, bar: 42.5, earlier: 42.5 });
		expect(at(1, hand('Rafy', -20, -10))).toMatchObject({ score: -10, bar: 0 });
	});
});

describe('outcomeOf', () => {
	const seats = [seat('Rafy', { rank: 1 }), seat('Mila', { rank: 2 })];
	const won = (name: string) => result([], { kind: 'bridge', seatId: id(name) });

	it('names the winner of a Round, and how they won', () => {
		expect(outcomeOf(game(seats), round(), won('Mila'))).toMatchObject({
			winner: { username: 'Mila' },
			title: 'Mila wins round 6',
			detail: 'Mila declared Bridge.'
		});
		expect(outcomeOf(game(seats), round(), won('Rafy')).title).toBe('You win round 6');
	});

	it.each([
		['stopped', 'Round stopped'],
		['exhausted', 'Nobody could play or draw']
	] as const)('has no winner when the Round was %s', (kind, title) => {
		expect(outcomeOf(game(seats), round(), result([], { kind }))).toMatchObject({
			winner: null,
			title
		});
	});

	it('has no winner in an abandoned Game, even after a won Round', () => {
		expect(outcomeOf(game(seats, 'abandoned'), round(), won('Mila'))).toMatchObject({
			winner: null,
			title: 'Game abandoned'
		});
	});

	it('names the Game’s winner over the Round’s', () => {
		expect(outcomeOf(game(seats, 'finished'), round(), won('Mila'))).toMatchObject({
			winner: { username: 'Rafy' },
			title: 'You win the game!',
			detail: 'Final ranking'
		});
	});

	it('names everyone who shares the win', () => {
		const tied = [seat('Rafy', { rank: 1 }), seat('Mila', { rank: 1 }), seat('Oleh', { rank: 3 })];
		expect(outcomeOf(game(tied, 'finished'), round(), won('Mila'))).toMatchObject({
			winner: null,
			title: 'Rafy and Mila share the win'
		});
	});

	it('says when a player wins by forfeit', () => {
		const removed = [seat('Rafy', { rank: 1 }), seat('Mila', { removedInRound: 6 })];
		const event = { kind: 'remove', removedSeatId: id('Mila') } as const;
		expect(
			outcomeOf(game(removed, 'finished'), round(event), result([], { kind: 'stopped' })).detail
		).toBe('Rafy wins by forfeit.');
	});
});
