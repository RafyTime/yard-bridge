import { describe, expect, it } from 'vite-plus/test';
import * as m from '#lib/paraglide/messages.js';

// #56: card counts read naturally in both languages.
describe('card count plurals', () => {
	it('counts cards in English', () => {
		expect([1, 2, 5].map((count) => m.round_cards({ count }, { locale: 'en' }))).toEqual([
			'1 card',
			'2 cards',
			'5 cards'
		]);
	});

	it('counts cards in Ukrainian', () => {
		expect(
			[1, 3, 5, 21, 22, 11].map((count) => m.round_cards({ count }, { locale: 'uk' }))
		).toEqual(['1 карта', '3 карти', '5 карт', '21 карта', '22 карти', '11 карт']);
	});

	it('uses the accusative when Ukrainian copy takes cards', () => {
		expect([1, 3, 5].map((count) => m.round_cards_taken({ count }, { locale: 'uk' }))).toEqual([
			'1 карту',
			'3 карти',
			'5 карт'
		]);
		expect(
			m.round_event_draw(
				{ name: 'Mila', cards: m.round_cards_taken({ count: 2 }) },
				{ locale: 'en' }
			)
		).toBe('Mila drew 2 cards.');
	});
});
