import { v } from 'convex/values';
import type { Infer } from 'convex/values';
import type { Card } from './cards';
import { cardValidator } from './cards';
import type { RulesConfiguration } from './rules';

// How a Round ended: a hand emptied, a Bridge was declared, every Seat passed with nothing left
// to draw or recycle, or an intervention (a Host stop, a removal, or
// the Game's abandonment) stopped it unscored.
export const roundEndingValidator = v.union(
	v.object({ kind: v.literal('emptyHand'), seatId: v.id('seats') }),
	v.object({ kind: v.literal('bridge'), seatId: v.id('seats') }),
	v.object({ kind: v.literal('exhausted') }),
	v.object({ kind: v.literal('stopped') })
);

// A Batch that ends the Round once it resolves: it emptied a hand or declared a Bridge. `jacks`
// counts the Jacks ending a Batch that emptied the hand, each earning the Finish bonus.
export const finishValidator = v.object({
	kind: v.union(v.literal('emptyHand'), v.literal('bridge')),
	seatId: v.id('seats'),
	jacks: v.number()
});

// Points deducted per Jack ending the Batch that empties a hand.
export const finishBonusPerJack = 20;

// A completed Round's final hands, Penalty points, and accumulated Game scores, shown to
// every Seat once the Round ends.
export const roundResultValidator = v.object({
	ending: roundEndingValidator,
	// Applied to held-card points once the played pile has been recycled.
	multiplier: v.number(),
	hands: v.array(
		v.object({
			seatId: v.id('seats'),
			cards: v.array(cardValidator),
			// The Finish bonus, subtracted after the multiplier.
			finishBonus: v.number(),
			points: v.number(),
			score: v.number(),
			// The Score cutoff's effect on this Round's score: an exact hit reset it to zero, or it
			// crossed the cutoff and triggered a loss. Absent when the score stayed below.
			outcome: v.optional(v.union(v.literal('reset'), v.literal('crossed')))
		})
	)
});
export type RoundResult = Infer<typeof roundResultValidator>;

// Apply the Score cutoff to an accumulated score: an exact hit resets it to zero, and crossing it
// triggers a loss.
export function applyCutoff(score: number, rules: Pick<RulesConfiguration, 'scoreCutoff'>) {
	if (score === rules.scoreCutoff) return { score: 0, outcome: 'reset' as const };
	if (score > rules.scoreCutoff) return { score, outcome: 'crossed' as const };
	return { score };
}

// Remaining-card values. The King of Spades is an ordinary King unless its effect is enabled.
export function cardPoints(card: Card, rules: Pick<RulesConfiguration, 'kingOfSpades'>) {
	if (card.suit === 'spades' && card.rank === 'Q') return 50;
	if (card.suit === 'spades' && card.rank === 'K' && rules.kingOfSpades) return 80;
	switch (card.rank) {
		case '6':
		case '7':
		case '8':
		case '9':
			return 0;
		case '10':
		case 'Q':
		case 'K':
			return 10;
		case 'A':
			return 15;
		case 'J':
			return 20;
	}
}

export function handPoints(
	cards: readonly Card[],
	rules: Pick<RulesConfiguration, 'kingOfSpades'>
) {
	return cards.reduce((total, card) => total + cardPoints(card, rules), 0);
}
