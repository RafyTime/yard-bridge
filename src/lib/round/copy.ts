// The Round table's words: card names, the recent-moves feed and the status line. Seats are named
// by their players' usernames (#55), and counts use the locale's plurals (#56).
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../convex/_generated/api';
import type { Card, Suit } from '../../convex/cards';
import * as m from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

export type Game = FunctionReturnType<typeof api.games.view>;
export type Round = FunctionReturnType<typeof api.rounds.view>;
// A Round event as the table sees it: who made the move and what it was.
export type RoundEvent = Round['recentMoves'][number];
export type Seat = Game['seats'][number];
export type SeatId = Seat['id'];
type Result = NonNullable<Round['result']>;

// Every Seat a Round or its events mention belongs to the Game, so a miss is a bug worth surfacing.
export function seatOf(game: Game, id: SeatId) {
	const seat = game.seats.find((item) => item.id === id);
	if (!seat) throw new Error(`Seat ${id} is not in Game ${game.id}`);
	return seat;
}

/** The Seat that won a Round by emptying their hand or declaring Bridge, if any. */
export const winnerOf = ({ ending }: Result) =>
	ending.kind === 'bridge' || ending.kind === 'emptyHand' ? ending.seatId : null;

/** Round points with their sign, such as "+20", "0" or "-40". */
export const signedPoints = (points: number) => (points > 0 ? `+${points}` : String(points));

export const suitName = (suit: Suit) =>
	({
		clubs: m.round_clubs,
		diamonds: m.round_diamonds,
		hearts: m.round_hearts,
		spades: m.round_spades
	})[suit]();

export const cardLabel = (card: Card) =>
	m.round_card({ rank: card.rank, suit: suitName(card.suit) });
export const cardCount = (count: number) => m.round_cards({ count });
const taken = (count: number) => m.round_cards_taken({ count });

// One line per public event; a new event kind fails to compile here until it is described.
export function describeEvent(game: Game, { seatId, event }: RoundEvent) {
	const nameOf = (id: SeatId) => seatOf(game, id).username;
	const name = nameOf(seatId);
	switch (event.kind) {
		case 'start':
			return m.round_event_start({ name, card: cardLabel(event.topCard) });
		case 'chooseSuit':
			return m.round_event_choose_suit({ name, suit: suitName(event.suit) });
		case 'play': {
			const cards = new Intl.ListFormat(getLocale()).format(event.cards.map(cardLabel));
			return event.cards.at(-1)?.rank === 'J'
				? m.round_event_play_jack({ name, cards, suit: suitName(event.activeSuit) })
				: m.round_event_play({ name, cards });
		}
		case 'draw': {
			const cards = taken(event.count);
			if (event.coverWaived) return m.round_event_waive({ name, cards });
			return event.passed
				? m.round_event_pass({ name, cards })
				: m.round_event_draw({ name, cards });
		}
		case 'accept': {
			const cards = taken(event.count);
			if (!event.skipped) return m.round_event_accept({ name, cards });
			return event.count ? m.round_event_skip({ name, cards }) : m.round_event_miss({ name });
		}
		case 'cancel':
			return m.round_event_cancel({ name, card: cardLabel(event.card) });
		case 'vote':
			return event.continue
				? m.round_event_vote_continue({ name })
				: m.round_event_vote_end({ name });
		case 'stop':
			return m.round_event_stop({ name });
		case 'remove':
			return event.removedSeatId === seatId
				? m.round_event_leave({ name })
				: m.round_event_remove({ name, removed: nameOf(event.removedSeatId) });
		case 'abandon':
			return m.round_event_abandon({ name });
		default:
			return event satisfies never;
	}
}

/** The status line: who it is about, what is happening, and how urgent it is. */
export type Status = {
	seatId: SeatId;
	title: string;
	detail?: string;
	tone: 'act' | 'alert' | 'wait' | 'done';
};

type Selection = { chosen: readonly Card[]; jackSuit: Suit | null };

// What the viewer should know right now: the Game's or Round's outcome, or whose turn it is.
export function statusOf(game: Game, table: Round, selection: Selection): Status {
	const own = (title: string, detail?: string): Status => ({
		seatId: game.viewerSeatId,
		title,
		detail,
		tone: 'done'
	});
	if (game.status === 'finished') return own(m.game_over_title(), m.game_over_hint());
	if (game.status === 'abandoned') return own(m.game_abandoned_title(), m.game_abandoned_hint());
	const { result } = table;
	if (result) {
		const { ending } = result;
		if (ending.kind === 'stopped')
			return own(m.round_result_stopped_title(), m.round_result_stopped());
		if (ending.kind === 'exhausted')
			return own(m.round_result_exhausted_title(), m.round_result_exhausted());
		const name = seatOf(game, ending.seatId).username;
		// The winner reads about their own win in the second person.
		const title =
			ending.seatId === game.viewerSeatId
				? ending.kind === 'bridge'
					? m.round_result_bridge_you()
					: m.round_result_empty_you()
				: ending.kind === 'bridge'
					? m.round_result_bridge({ name })
					: m.round_result_empty({ name });
		return { ...own(title, m.round_over({ number: table.number })), seatId: ending.seatId };
	}
	const status = turnStatus(game, table, selection);
	// A player out of the Game still follows the table.
	const viewer = seatOf(game, game.viewerSeatId);
	if (viewer.removedInRound !== null) return { ...status, detail: m.round_removed() };
	if (viewer.eliminatedInRound !== null) return { ...status, detail: m.round_eliminated() };
	return status;
}

// Whose turn it is and what they owe, from the viewer's side, while the Round is in play.
function turnStatus(game: Game, table: Round, { chosen, jackSuit }: Selection): Status {
	const viewerSeatId = game.viewerSeatId;
	const nameOf = (id: SeatId) => seatOf(game, id).username;
	const current = table.currentSeatId;
	if (current !== viewerSeatId) {
		const name = nameOf(current);
		const detail = (() => {
			if (table.opening.kind === 'choose-suit') return m.round_choose_suit_waiting({ name });
			if (table.mustPlayDrawn) return m.round_drawn_waiting({ name });
			if (table.mustCover) return m.round_cover_waiting({ name });
			const { effect } = table;
			if (effect) {
				const cards = taken(effect.drawCount);
				if (!effect.drawCount) return m.round_skip_effect({ name });
				return effect.skip
					? m.round_effect_skip({ name, cards })
					: m.round_effect_play({ name, cards });
			}
			return undefined;
		})();
		// A player who went out on an effect card waits for it to land before the Round ends.
		if (!table.hand.length && table.seats.some((seat) => seat.seatId === viewerSeatId))
			return { seatId: viewerSeatId, title: m.round_out(), detail, tone: 'done' };
		return { seatId: current, title: m.round_waiting({ name }), detail, tone: 'wait' };
	}
	const mine = (title: string, detail?: string, tone: Status['tone'] = 'act') => ({
		seatId: viewerSeatId,
		title,
		detail,
		tone
	});
	if (table.opening.kind === 'choose-suit')
		return mine(m.round_choose_opening(), m.round_choose_opening_hint());
	if (table.drawnCard)
		return mine(
			m.round_play_drawn({ card: cardLabel(table.drawnCard) }),
			m.round_play_drawn_hint()
		);
	// Offer drawing only when drawing is what the player can do next (#56).
	if (table.mustCover && table.activeSuit) {
		const suit = suitName(table.activeSuit);
		return mine(
			table.canDraw ? m.round_cover_prompt_draw({ suit }) : m.round_cover_prompt({ suit }),
			undefined,
			'alert'
		);
	}
	// A 6 played with an effect keeps the turn for its cover, so the effect may still be on its way.
	if (table.effect?.targetSeatId === viewerSeatId) {
		const count = table.effect.drawCount;
		const title = !count
			? m.round_effect_incoming_miss()
			: table.effect.skip
				? m.round_effect_incoming_skip({ cards: taken(count) })
				: m.round_effect_incoming_play({ cards: taken(count) });
		return mine(title, table.cancelWith.length ? m.round_effect_cancel_hint() : undefined, 'alert');
	}
	if (chosen.length)
		return mine(
			chosen.at(-1)?.rank === 'J' && !jackSuit ? m.round_ready_jack() : m.round_ready(),
			m.round_selection({ cards: chosen.map(cardLabel).join(' → ') })
		);
	if (table.playable.length) return mine(m.round_your_turn(), m.round_your_turn_hint());
	if (table.canDraw) return mine(m.round_your_turn(), m.round_your_turn_draw());
	return mine(m.round_waiting_opening());
}
