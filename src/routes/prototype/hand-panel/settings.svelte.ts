// PROTOTYPE (#94, #107): what is being compared, kept in the address bar, and what the sheet reports back.
export const choices = {
	actions: ['stacked', 'pick', 'ask', 'row'],
	aces: ['1', '2', '3', '4'],
	effect: ['8', '7'],
	scene: ['attack', 'turn'],
	variant: ['today', 'a', 'd', 'b', 'c'],
	hand: ['5', '9', '14', '20'],
	pace: ['slow', 'fast', 'watch', 'paused'],
	auto: ['instant', 'settled', 'off'],
	cover: ['shrink', 'allow'],
	motion: ['system', 'none']
} as const;
export type Settings = { -readonly [K in keyof typeof choices]: (typeof choices)[K][number] };

export function readSettings(search: string): Settings {
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once
	const params = new URLSearchParams(search);
	const read = <T extends string>(key: string, options: readonly T[], fallback: T) =>
		options.find((option) => option === params.get(key)) ?? fallback;
	return {
		actions: read('actions', choices.actions, 'pick'),
		aces: read('aces', choices.aces, '2'),
		effect: read('effect', choices.effect, '8'),
		scene: read('scene', choices.scene, 'attack'),
		variant: read('variant', choices.variant, 'd'),
		hand: read('hand', choices.hand, '9'),
		pace: read('pace', choices.pace, 'slow'),
		auto: read('auto', choices.auto, 'instant'),
		cover: read('cover', choices.cover, 'shrink'),
		motion: read('motion', choices.motion, 'system')
	};
}

export const variantNames: Record<Settings['variant'], string> = {
	today: 'Today',
	a: 'A · Two heights',
	d: 'D · A + drag it away',
	b: 'B · Three heights',
	c: 'C · Rank summary'
};

export const actionNames: Record<Settings['actions'], string> = {
	stacked: 'Now · Stacked buttons',
	pick: '1 · Pick the Ace in your hand',
	ask: '2 · One Ace button',
	row: '3 · Aces in the row'
};

export class Probe {
	level = $state('');
	why = $state('');
	height = $state(0);
	/** Pixels between the last-move pill and the panel; negative when the panel covers it. */
	spare = $state(0);
	gesture = $state('no gesture yet');
	counts = $state({ taps: 0, drags: 0, cancelled: 0, cards: 0, handSwipes: 0 });
}
