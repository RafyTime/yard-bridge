/* eslint-disable svelte/prefer-svelte-reactivity -- only `table` is reactive */
// PROTOTYPE (#94): an in-memory Round for the hand panel. It follows the real matching rules, but
// special cards have no effect unless "Attack" deals one, and nothing is scored or saved.
import {
	cardKey,
	orderedDeck,
	sameCard,
	shuffle,
	type Card,
	type Suit
} from '../../../convex/cards';
import { canPlay } from '../../../convex/roundTurns';
import { defaultRules } from '../../../convex/rules';
import type { Game, Round, RoundEvent, SeatId } from '#lib/round/copy.js';

const me = 'seat-me' as SeatId;
const mila = 'seat-mila' as SeatId;
const dasha = 'seat-dasha' as SeatId;
const order = [me, mila, dasha];

const seat = (id: SeatId, username: string, isHost = false) => ({
	id,
	username,
	isHost,
	score: 40,
	ready: true,
	eliminatedInRound: null,
	removedInRound: null,
	rank: null
});

export const game: Game = {
	id: 'game-prototype' as Game['id'],
	name: 'Prototype',
	status: 'active',
	rules: { ...defaultRules, aceBehavior: 'cancel' },
	version: 0,
	isHost: true,
	viewerSeatId: me,
	canStart: false,
	abandonVotes: [],
	seats: [
		{ ...seat(me, 'Leo', true), avatar: { illustration: 'cap', color: 'sky' } },
		{ ...seat(mila, 'Mila'), avatar: { illustration: 'bun', color: 'rose' } },
		{ ...seat(dasha, 'Dasha'), avatar: { illustration: 'bob', color: 'mint' } }
	]
};

export type Command =
	| { kind: 'play'; cards: readonly Card[]; suit?: Suit }
	| { kind: 'draw' }
	| { kind: 'accept' }
	| { kind: 'cancel'; card: Card };

let deals = 0;

export class MockRound {
	#hands = new Map<SeatId, Card[]>();
	#pile: Card[] = [];
	#played: Card[] = [];
	#size: number;
	table: Round = $state.raw() as Round;

	constructor(size: number) {
		this.#size = size;
		this.table = this.deal(size);
	}

	deal(size: number) {
		this.#size = size;
		this.#pile = shuffle(orderedDeck);
		for (const id of order) this.#hands.set(id, this.#pile.splice(0, id === me ? size : 5));
		this.#played = this.#pile.splice(0, 1);
		const topCard = this.#played[0];
		return (this.table = this.#view({
			id: `round-${++deals}` as Round['id'],
			version: 0,
			currentSeatId: me,
			activeSuit: topCard.suit,
			mustCover: false,
			drawnCard: null,
			effect: null,
			recentMoves: [{ version: 0, seatId: me, event: { kind: 'start', topCard } }]
		}));
	}

	#view(
		core: Pick<
			Round,
			| 'id'
			| 'version'
			| 'currentSeatId'
			| 'activeSuit'
			| 'mustCover'
			| 'drawnCard'
			| 'effect'
			| 'recentMoves'
		>
	): Round {
		const hand = this.#hands.get(me) ?? [];
		const topCard = this.#played.at(-1)!;
		const mine = core.currentSeatId === me && !core.effect;
		const playable = !mine
			? []
			: core.drawnCard
				? [core.drawnCard]
				: hand.filter((card) => canPlay({ ...core, top: topCard }, card));
		return {
			...core,
			number: 1,
			hand: [...hand],
			playable,
			canDraw: mine && !playable.length,
			cancelWith: core.effect ? hand.filter((card) => card.rank === 'A') : [],
			mustPlayDrawn: !!core.drawnCard,
			topCard,
			drawCount: this.#pile.length,
			starterSeatId: me,
			opening: { kind: 'none' },
			openingEffects: false,
			seats: order.map((seatId) => ({ seatId, cardCount: this.#hands.get(seatId)!.length })),
			result: null,
			decision: null
		};
	}

	#commit(event: RoundEvent['event'], next: Partial<Round>) {
		const { table } = this;
		const version = table.version + 1;
		this.table = this.#view({
			...table,
			drawnCard: null,
			effect: null,
			...next,
			version,
			recentMoves: [{ version, seatId: table.currentSeatId, event }, ...table.recentMoves].slice(
				0,
				5
			)
		});
	}

	#take(seatId: SeatId, count: number) {
		if (this.#pile.length < count) {
			this.#pile.push(...shuffle(this.#played.slice(0, -1)));
			this.#played = this.#played.slice(-1);
		}
		const cards = this.#pile.splice(0, count);
		this.#hands.get(seatId)!.push(...cards);
		return cards;
	}

	get #next() {
		return order[(order.indexOf(this.table.currentSeatId) + 1) % order.length];
	}

	move(command: Command) {
		const seatId = this.table.currentSeatId;
		const hand = this.#hands.get(seatId)!;
		switch (command.kind) {
			case 'cancel':
			case 'play': {
				const cards = command.kind === 'play' ? command.cards : [command.card];
				const last = cards.at(-1)!;
				this.#hands.set(
					seatId,
					hand.filter((card) => !cards.some((item) => sameCard(item, card)))
				);
				this.#played.push(...cards);
				if (!this.#hands.get(seatId)!.length) {
					// Going out is out of scope: you get a new deal, an opponent gets five more cards.
					if (seatId === me) return void this.deal(this.#size);
					this.#take(seatId, 5);
				}
				const mustCover = last.rank === '6';
				const activeSuit = (command.kind === 'play' && command.suit) || last.suit;
				this.#commit(
					command.kind === 'play'
						? { kind: 'play', cards: [...cards], activeSuit }
						: { kind: 'cancel', card: last },
					{ activeSuit, mustCover, currentSeatId: mustCover ? seatId : this.#next }
				);
				return;
			}
			case 'draw': {
				const [drawn] = this.#take(seatId, 1);
				const fits = !!drawn && canPlay({ ...this.table, top: this.table.topCard }, drawn);
				this.#commit(
					{ kind: 'draw', count: drawn ? 1 : 0, recycles: 0, passed: !fits, coverWaived: false },
					fits ? { drawnCard: drawn } : { currentSeatId: this.#next, mustCover: false }
				);
				return;
			}
			case 'accept': {
				const { effect } = this.table;
				if (!effect) return;
				const count = this.#take(seatId, effect.drawCount).length;
				this.#commit(
					{ kind: 'accept', count, recycles: 0, skipped: effect.skip },
					{ currentSeatId: effect.skip ? this.#next : seatId }
				);
			}
		}
	}

	/** The seat to move plays its first legal card, or draws. */
	autoMove() {
		const { currentSeatId, drawnCard, topCard, effect } = this.table;
		if (effect) return this.move({ kind: 'accept' });
		const card =
			drawnCard ??
			this.#hands
				.get(currentSeatId)!
				.find((item) => canPlay({ ...this.table, top: topCard }, item));
		this.move(card ? { kind: 'play', cards: [card], suit: card.suit } : { kind: 'draw' });
	}

	/** Your turn, under the effect of an 8 (draw two, skip) or a 7 (draw one, then play). */
	attack(aceCount: number, rank: '7' | '8') {
		const top: Card = { rank, suit: 'hearts' };
		const aces = (['spades', 'diamonds', 'clubs', 'hearts'] as const).map((suit): Card => ({
			rank: 'A',
			suit
		}));
		const held = aces.slice(0, aceCount);
		const special = new Set([top, ...aces].map(cardKey));
		const without = (cards: Card[]) => cards.filter((card) => !special.has(cardKey(card)));
		for (const id of order) this.#hands.set(id, without(this.#hands.get(id)!));
		const hand = this.#hands.get(me)!;
		this.#pile = [...without(this.#pile), ...aces.slice(aceCount)];
		// The hand keeps its size, so every number of Aces compares like for like.
		const others = Math.max(this.#size - aceCount, 0);
		this.#pile.push(...hand.splice(others));
		hand.push(...this.#pile.splice(0, others - hand.length), ...held);
		this.#played = [...without(this.#played), top];
		this.table = { ...this.table, currentSeatId: dasha };
		this.#commit(
			{ kind: 'play', cards: [top], activeSuit: 'hearts' },
			{
				currentSeatId: me,
				activeSuit: 'hearts',
				mustCover: false,
				effect: { targetSeatId: me, drawCount: rank === '8' ? 2 : 1, skip: rank === '8' }
			}
		);
	}

	get isMine() {
		return this.table.currentSeatId === me;
	}
}
