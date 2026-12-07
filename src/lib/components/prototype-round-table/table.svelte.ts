// PROTOTYPE (#48): an in-memory Round table driven by sample scenarios. No Convex, no rules
// engine: just enough play logic (Same rank grouping, 6 covers, Jacks, draw effects, Aces,
// Host interventions) to feel each table state. Throw away once a layout is chosen.
import type { Avatar } from '../../../convex/profiles';

export const suits = ['clubs', 'diamonds', 'hearts', 'spades'] as const;
export type Suit = (typeof suits)[number];
export type Rank = '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';
export type Card = { rank: Rank; suit: Suit };
export type Lang = 'en' | 'uk';

export const suitSymbol: Record<Suit, string> = {
	clubs: '♣',
	diamonds: '♦',
	hearts: '♥',
	spades: '♠'
};
export const suitName: Record<Suit, string> = {
	clubs: 'Clubs',
	diamonds: 'Diamonds',
	hearts: 'Hearts',
	spades: 'Spades'
};
const rankName: Record<Rank, string> = {
	'6': '6',
	'7': '7',
	'8': '8',
	'9': '9',
	'10': '10',
	J: 'Jack',
	Q: 'Queen',
	K: 'King',
	A: 'Ace'
};
export const isRed = (suit: Suit) => suit === 'hearts' || suit === 'diamonds';
export const cardKey = (card: Card) => `${card.rank}${card.suit}`;
export const same = (a: Card, b: Card) => a.rank === b.rank && a.suit === b.suit;
export const cardLabel = (card: Card) => `${rankName[card.rank]} of ${suitName[card.suit]}`;
export const short = (card: Card) => `${card.rank}${suitSymbol[card.suit]}`;
const c = (text: string): Card => {
	const suit = suits.find((s) => suitSymbol[s] === text.at(-1));
	if (!suit) throw new Error(`Bad sample card ${text}`);
	return { rank: text.slice(0, -1) as Rank, suit };
};
const cards = (text: string) => text.split(' ').map(c);

export function cardPoints(card: Card) {
	if (card.rank === 'Q' && card.suit === 'spades') return 50;
	if (card.rank === 'J') return 20;
	if (card.rank === 'A') return 15;
	if (card.rank === '10' || card.rank === 'Q' || card.rank === 'K') return 10;
	return 0;
}

// #56: real plural forms in both languages, through Intl rather than "card(s)".
const plural = (lang: Lang, n: number, forms: Partial<Record<Intl.LDMLPluralRule, string>>) =>
	`${n} ${forms[new Intl.PluralRules(lang).select(n)] ?? forms.other}`;
export const t = {
	cards: (lang: Lang, n: number) =>
		lang === 'en'
			? plural(lang, n, { one: 'card', other: 'cards' })
			: plural(lang, n, { one: 'карта', few: 'карти', many: 'карт', other: 'карти' }),
	// Accusative in Ukrainian: "візьміть 1 карту / 3 карти / 5 карт".
	draw: (lang: Lang, n: number) =>
		lang === 'en'
			? `draw ${plural(lang, n, { one: 'card', other: 'cards' })}`
			: `візьміть ${plural(lang, n, { one: 'карту', few: 'карти', many: 'карт', other: 'карти' })}`,
	waiting: (lang: Lang, name: string) =>
		lang === 'en' ? `Waiting for ${name}…` : `Чекаємо на ${name}…`
};

export type Player = {
	id: string;
	username: string;
	avatar: Avatar;
	cards: number;
	score: number;
	host?: boolean;
	removed?: boolean;
};
export type Move = { id: number; by: string; text: (lang: Lang) => string; cards?: Card[] };
export type ResultHand = { id: string; cards: Card[]; bonus: number };
export type Phase =
	| { kind: 'turn' }
	| { kind: 'drawn' }
	| { kind: 'cover'; canDraw: boolean }
	| { kind: 'effect'; draw: number; skip: boolean; from: Card[] }
	| { kind: 'openingSuit' }
	| { kind: 'waiting'; owes?: 'cover' | 'effect' | 'drawn' | 'suit'; detail?: string }
	| {
			kind: 'result';
			ending: 'empty' | 'bridge' | 'stopped';
			by?: string;
			multiplier: number;
			hands: ResultHand[];
			votes: string[];
	  }
	| { kind: 'over'; ending: 'abandoned' | 'forfeit' };
export type Panel = 'feed' | 'rules' | 'host' | 'players' | 'breakdown' | null;

const roster: Player[] = [
	{
		id: 'you',
		username: 'Rafy',
		avatar: { illustration: 'cap', color: 'sky' },
		cards: 0,
		score: 45,
		host: true
	},
	{
		id: 'mila',
		username: 'Mila',
		avatar: { illustration: 'long', color: 'rose' },
		cards: 4,
		score: 60
	},
	{
		id: 'ostap',
		username: 'Ostap',
		avatar: { illustration: 'glasses', color: 'mint' },
		cards: 7,
		score: 20
	},
	{
		id: 'daria',
		username: 'Daria',
		avatar: { illustration: 'bun', color: 'butter' },
		cards: 2,
		score: 110
	}
];

type Scenario = {
	label: string;
	refs: string;
	seats?: 2 | 4;
	host?: boolean;
	hand?: string;
	drawn?: string;
	top: string;
	activeSuit?: Suit;
	drawPile?: number;
	current?: string;
	phase: Phase;
	feed?: [by: string, text: string][];
	votes?: string[];
	panel?: Panel;
	viewerRemoved?: boolean;
	removed?: string[];
	jackSuit?: Suit;
	selection?: string;
	aceRule?: boolean;
	next?: string;
};

const baseFeed: [string, string][] = [
	['mila', 'played 9♦'],
	['you', 'drew 1 card and passed'],
	['mila', 'played 9♠'],
	['you', 'played K♠']
];

export const scenarios = {
	'your-turn': {
		label: 'Your turn · group select',
		refs: '#58',
		hand: '9♥ 9♣ K♥ 6♠ J♦ Q♣ 7♥',
		top: '9♦',
		phase: { kind: 'turn' },
		next: '10♣'
	},
	'big-hand': {
		label: 'Big hand · 12 cards',
		refs: '#48',
		hand: '9♥ 9♣ K♥ 6♠ J♦ Q♣ 7♥ 10♠ A♦ 8♣ 7♠ K♦',
		top: '9♦',
		phase: { kind: 'turn' }
	},
	'huge-hand': {
		label: 'Huge hand · 18 cards',
		refs: '#48',
		hand: '9♥ 9♣ K♥ 6♠ J♦ Q♣ 7♥ 10♠ A♦ 8♣ 7♠ K♦ 10♥ Q♥ 6♣ A♣ 8♦ J♠',
		top: '9♦',
		phase: { kind: 'turn' }
	},
	jack: {
		label: 'Jack · choose then confirm',
		refs: '#57',
		hand: 'J♦ J♣ 10♥ A♠ 8♣',
		top: 'Q♥',
		phase: { kind: 'turn' },
		selection: 'J♦'
	},
	drawn: {
		label: 'Drawn card must be played',
		refs: '#59',
		hand: 'K♣ 7♠ 10♦ 6♥ A♣',
		drawn: '10♦',
		top: '10♠',
		phase: { kind: 'drawn' },
		feed: [...baseFeed, ['mila', 'played 10♠'], ['you', 'drew 1 card']]
	},
	cover: {
		label: 'A 6 to cover',
		refs: '#56',
		hand: 'K♥ 9♣ 6♣ A♥ Q♦',
		top: '6♥',
		activeSuit: 'hearts',
		phase: { kind: 'cover', canDraw: true },
		feed: [...baseFeed, ['you', 'played 6♥']]
	},
	'cover-nothing-to-draw': {
		label: '6 cover, nothing to draw',
		refs: '#56',
		hand: '9♥ 10♣ 6♣',
		top: '6♥',
		activeSuit: 'hearts',
		drawPile: 0,
		phase: { kind: 'cover', canDraw: false },
		feed: [...baseFeed, ['you', 'played 6♥']]
	},
	pending: {
		label: 'Incoming draw 2 + skip',
		refs: '#55',
		hand: 'K♥ 9♣ Q♦ 10♥',
		top: '8♣',
		phase: { kind: 'effect', draw: 2, skip: true, from: cards('8♣') },
		feed: [...baseFeed, ['mila', 'played 8♣']]
	},
	'pending-ace': {
		label: 'Stacked 7s · Ace response',
		refs: '#15',
		hand: 'K♥ A♦ 9♣ A♠ 10♥',
		top: '7♣',
		aceRule: true,
		phase: { kind: 'effect', draw: 2, skip: false, from: cards('7♠ 7♣') },
		feed: [...baseFeed, ['mila', 'played 7♠ and 7♣']]
	},
	'opening-jack': {
		label: 'Opening Jack · choose suit',
		refs: '#57',
		hand: '9♥ 9♣ K♥ 6♠',
		top: 'J♠',
		phase: { kind: 'openingSuit' },
		feed: [['you', 'started the round with J♠ on top']]
	},
	waiting: {
		label: "Mila's turn",
		refs: '#55 #59',
		hand: '9♥ 9♣ K♥ 6♠ Q♣',
		top: '10♦',
		current: 'mila',
		phase: { kind: 'waiting' },
		feed: [...baseFeed, ['you', 'played 10♦']]
	},
	'four-waiting-cover': {
		label: '4 seats · waiting on a 6 cover',
		refs: '#55 #59',
		seats: 4,
		hand: '9♥ 9♣ K♥ 6♠ Q♣ A♦',
		top: '6♠',
		activeSuit: 'spades',
		current: 'ostap',
		phase: { kind: 'waiting', owes: 'cover', detail: 'must cover the 6♠' },
		feed: [
			['daria', 'played 9♠'],
			['you', 'played K♠'],
			['mila', 'drew 2 cards and passed'],
			['ostap', 'played 6♠']
		]
	},
	'four-waiting-effect': {
		label: '4 seats · waiting on a Pending effect',
		refs: '#55 #59',
		seats: 4,
		hand: '9♥ 9♣ K♥ 6♠ Q♣ A♦',
		top: 'Q♠',
		current: 'daria',
		phase: { kind: 'waiting', owes: 'effect', detail: 'takes 5 cards and misses the turn' },
		feed: [
			['you', 'played K♠'],
			['mila', 'played 10♠'],
			['ostap', 'played Q♠']
		]
	},
	'round-end': {
		label: 'Round ends · score breakdown',
		refs: '#16',
		seats: 4,
		top: 'J♣',
		current: 'mila',
		phase: {
			kind: 'result',
			ending: 'empty',
			by: 'mila',
			multiplier: 1,
			hands: [
				{ id: 'you', cards: cards('Q♠ 9♥ A♦'), bonus: 0 },
				{ id: 'mila', cards: [], bonus: -40 },
				{ id: 'ostap', cards: cards('10♣ K♦'), bonus: 0 },
				{ id: 'daria', cards: cards('6♦'), bonus: 0 }
			],
			votes: ['ostap']
		},
		feed: [
			['ostap', 'played 10♣'],
			['daria', 'drew 1 card and passed'],
			['mila', 'played J♥ and J♣ and chose Clubs'],
			['mila', 'emptied their hand']
		]
	},
	bridge: {
		label: 'Bridge declared · ×2 recycle',
		refs: '#17',
		top: '10♠',
		current: 'you',
		phase: {
			kind: 'result',
			ending: 'bridge',
			by: 'you',
			multiplier: 2,
			hands: [
				{ id: 'you', cards: cards('K♥ 7♣'), bonus: 0 },
				{ id: 'mila', cards: cards('A♠ Q♦ 8♥ 9♣'), bonus: 0 }
			],
			votes: []
		},
		feed: [
			['mila', 'played 10♦'],
			['you', 'drew 1 card, the draw pile was recycled'],
			['you', 'played 10♥, 10♣ and 10♠'],
			['you', 'declared Bridge']
		]
	},
	'host-menu': {
		label: 'Host · stop or remove',
		refs: 'Host interventions',
		seats: 4,
		hand: '9♥ 9♣ K♥ 6♠ J♦ Q♣ 7♥',
		top: '9♦',
		phase: { kind: 'turn' },
		panel: 'host'
	},
	'abandon-vote': {
		label: 'Abandon proposed by Mila',
		refs: 'Host interventions',
		hand: '9♥ 9♣ K♥ 6♠ Q♣',
		top: '10♦',
		current: 'mila',
		phase: { kind: 'waiting' },
		votes: ['mila']
	},
	stopped: {
		label: 'Round stopped by the Host',
		refs: 'Host interventions',
		seats: 4,
		top: '9♦',
		phase: {
			kind: 'result',
			ending: 'stopped',
			by: 'you',
			multiplier: 1,
			hands: [],
			votes: []
		},
		feed: [...baseFeed, ['you', 'stopped the round. It scores no points.']]
	},
	removed: {
		label: 'You were removed (spectating)',
		refs: 'Host interventions',
		seats: 4,
		host: false,
		top: '9♦',
		current: 'ostap',
		viewerRemoved: true,
		phase: { kind: 'waiting' },
		feed: [...baseFeed, ['mila', 'removed Rafy from the game']]
	},
	forfeit: {
		label: 'Last opponent removed · forfeit',
		refs: 'Host interventions',
		top: '9♦',
		removed: ['mila'],
		phase: { kind: 'over', ending: 'forfeit' },
		feed: [...baseFeed, ['you', 'removed Mila from the game']]
	},
	abandoned: {
		label: 'Game abandoned',
		refs: 'Host interventions',
		seats: 4,
		top: '9♦',
		phase: { kind: 'over', ending: 'abandoned' },
		feed: [...baseFeed, ['daria', 'cast the last vote to abandon the game']]
	}
} satisfies Record<string, Scenario>;
export type ScenarioId = keyof typeof scenarios;
export const scenarioIds = Object.keys(scenarios) as ScenarioId[];

let moveId = 0;
const delay = 1400;

export class Table {
	lang = $state<Lang>('en');
	scenario = $state<ScenarioId>('your-turn');
	players = $state<Player[]>([]);
	isHost = $state(true);
	viewerRemoved = $state(false);
	current = $state('you');
	hand = $state<Card[]>([]);
	drawn = $state<Card | null>(null);
	fresh = $state<Card[]>([]);
	top = $state<Card>(c('9♦'));
	under = $state<Card[]>([]);
	activeSuit = $state<Suit | null>(null);
	drawPile = $state(14);
	phase = $state<Phase>({ kind: 'turn' });
	feed = $state<Move[]>([]);
	selection = $state<Card[]>([]);
	jackSuit = $state<Suit | null>(null);
	aceRule = $state(false);
	abandonVotes = $state<string[]>([]);
	panel = $state<Panel>(null);
	confirming = $state<string | null>(null);
	round = $state(3);
	nextDraw: Card[] = [];
	#timer: ReturnType<typeof setTimeout> | undefined;

	load(id: ScenarioId) {
		clearTimeout(this.#timer);
		const s: Scenario = scenarios[id];
		this.scenario = id;
		const seats = s.seats ?? 2;
		const removed = s.removed ?? [];
		this.hand = s.hand ? cards(s.hand) : [];
		this.players = roster.slice(0, seats).map((p) => ({
			...p,
			host: p.id === 'you' ? (s.host ?? true) : s.host === false && p.id === 'mila',
			cards: p.id === 'you' ? this.hand.length : p.cards,
			removed: removed.includes(p.id) || (p.id === 'you' && !!s.viewerRemoved)
		}));
		this.isHost = s.host ?? true;
		this.viewerRemoved = !!s.viewerRemoved;
		this.drawn = s.drawn ? c(s.drawn) : null;
		this.fresh = this.drawn ? [this.drawn] : [];
		this.top = c(s.top);
		this.under = cards('9♠ K♠ 10♣');
		this.activeSuit = s.activeSuit ?? (this.top.rank === 'J' ? 'clubs' : null);
		this.drawPile = s.drawPile ?? 14;
		this.current = s.current ?? 'you';
		this.phase = structuredClone(s.phase);
		this.feed = (s.feed ?? baseFeed).map(([by, text]) => ({ id: moveId++, by, text: () => text }));
		// A drawn card is already chosen, so Play is one tap away.
		this.selection = s.selection ? cards(s.selection) : this.drawn ? [this.drawn] : [];
		this.jackSuit = s.jackSuit ?? null;
		this.aceRule = !!s.aceRule;
		this.abandonVotes = s.votes ?? [];
		this.panel = s.panel ?? null;
		this.confirming = null;
		this.nextDraw = s.next ? [c(s.next)] : [];
	}

	player = (id: string) => this.players.find((p) => p.id === id) ?? this.players[0];
	get viewer() {
		return this.players[0];
	}
	get opponents() {
		return this.players.slice(1);
	}
	get inPlay() {
		return this.players.filter((p) => !p.removed);
	}
	get isTurn() {
		return this.current === 'you' && !this.viewerRemoved;
	}
	get roundOver() {
		return this.phase.kind === 'result' || this.phase.kind === 'over';
	}
	get followSuit() {
		return this.activeSuit ?? this.top.suit;
	}

	// The suit a card may be played on; 6s and Jacks are wild, except a Jack cannot cover off-suit.
	playable(card: Card) {
		const { kind } = this.phase;
		if (!this.isTurn) return false;
		if (kind === 'drawn') return !!this.drawn && same(card, this.drawn);
		if (kind === 'cover') return card.rank === '6' || card.suit === this.followSuit;
		if (kind !== 'turn') return false;
		if (card.rank === '6' || card.rank === 'J') return true;
		return card.rank === this.top.rank || card.suit === this.followSuit;
	}
	// Same rank grouping (the default): the batch keeps the first card's rank.
	selectable(card: Card) {
		if (this.selection.some((item) => same(item, card))) return true;
		if (!this.selection.length) return this.playable(card);
		if (this.phase.kind === 'effect') return false;
		return card.rank === this.selection[0].rank;
	}
	selected(card: Card) {
		return this.selection.findIndex((item) => same(item, card)) + 1;
	}
	get needsSuit() {
		return this.selection.at(-1)?.rank === 'J';
	}
	get canPlay() {
		return !!this.selection.length && (!this.needsSuit || !!this.jackSuit);
	}
	get canDraw() {
		if (!this.isTurn) return false;
		if (this.phase.kind === 'cover') return this.phase.canDraw;
		return this.phase.kind === 'turn' && this.drawPile > 0;
	}
	get aces() {
		return this.phase.kind === 'effect' && this.aceRule
			? this.hand.filter((card) => card.rank === 'A')
			: [];
	}

	toggle(card: Card) {
		if (!this.selectable(card)) return;
		this.selection = this.selected(card)
			? this.selection.filter((item) => !same(item, card))
			: [...this.selection, card];
		if (!this.needsSuit) this.jackSuit = null;
	}
	clear() {
		this.selection = [];
		this.jackSuit = null;
	}

	#log(by: string, text: Move['text'], played?: Card[]) {
		this.feed = [...this.feed, { id: moveId++, by, text, cards: played }];
	}
	#setCards(id: string, n: number) {
		this.players = this.players.map((p) => (p.id === id ? { ...p, cards: Math.max(0, n) } : p));
	}
	#place(played: Card[]) {
		this.under = [...this.under, this.top].slice(-3);
		this.top = played.at(-1)!;
	}
	#nextSeat(from: string) {
		const seats = this.inPlay;
		const index = seats.findIndex((p) => p.id === from);
		return seats[(index + 1) % seats.length].id;
	}

	play() {
		if (!this.canPlay) return;
		const played = this.selection;
		this.hand = this.hand.filter((card) => !played.some((item) => same(item, card)));
		this.#setCards('you', this.hand.length);
		this.#place(played);
		const top = played.at(-1)!;
		this.activeSuit = top.rank === 'J' ? this.jackSuit : top.rank === '6' ? top.suit : null;
		const suit = this.jackSuit;
		const list = played.map(short).join(', ');
		this.#log(
			'you',
			() => (suit ? `played ${list} and chose ${suitName[suit]}` : `played ${list}`),
			played
		);
		this.drawn = null;
		this.fresh = [];
		this.clear();
		const fourOfAKind = played.length === 4;
		if (fourOfAKind || !this.hand.length) {
			this.#log('you', () => (fourOfAKind ? 'declared Bridge' : 'emptied their hand'));
			this.#finish(fourOfAKind ? 'bridge' : 'empty');
			return;
		}
		if (top.rank === '6') {
			this.phase = { kind: 'cover', canDraw: this.drawPile > 0 };
			return;
		}
		const effect =
			top.rank === '7' || top.rank === '8' || (top.rank === 'Q' && top.suit === 'spades');
		this.#handOff(effect ? 'effect' : undefined);
	}

	#handOff(owes?: 'effect') {
		this.current = this.#nextSeat('you');
		const detail = owes ? `takes the ${short(this.top)} effect` : undefined;
		this.phase = { kind: 'waiting', owes, detail };
		this.#opponents();
	}

	// Opponents answer with a plain card on the active suit so play comes back around.
	#opponents() {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			const id = this.current;
			if (id === 'you' || this.phase.kind !== 'waiting') return;
			const p = this.player(id);
			if (this.phase.owes === 'effect') {
				const n = this.top.rank === '8' ? 2 : this.top.rank === 'Q' ? 5 : 1;
				this.#setCards(id, p.cards + n);
				this.#log(id, (lang) => `took ${t.cards(lang, n)}${n === 1 ? '' : ' and missed the turn'}`);
			} else {
				const card: Card = {
					rank: (['9', '10', 'K'] as const)[moveId % 3],
					suit: this.followSuit
				};
				this.#place([card]);
				this.activeSuit = null;
				this.#setCards(id, p.cards - 1);
				this.#log(id, () => `played ${short(card)}`, [card]);
			}
			this.current = this.#nextSeat(id);
			if (this.current === 'you') this.phase = { kind: 'turn' };
			else {
				this.phase = { kind: 'waiting' };
				this.#opponents();
			}
		}, delay);
	}

	draw() {
		if (!this.canDraw) return;
		const cover = this.phase.kind === 'cover';
		const card: Card =
			this.nextDraw.shift() ??
			(cover
				? { rank: 'K', suit: this.followSuit }
				: { rank: (['A', 'Q', '9'] as const)[moveId % 3], suit: this.followSuit });
		this.drawPile -= 1;
		// New cards join the front of the hand, so a scrolling hand never hides them.
		this.hand = [card, ...this.hand];
		this.#setCards('you', this.hand.length);
		this.clear();
		this.drawn = card;
		this.fresh = [card];
		this.#log('you', (lang) => `drew ${t.cards(lang, 1)}`);
		this.phase = { kind: 'drawn' };
		this.selection = [card];
	}

	accept() {
		if (this.phase.kind !== 'effect') return;
		const { draw, skip } = this.phase;
		const added: Card[] = cards('Q♥ 8♦ K♣ 9♠ 10♠').slice(0, draw);
		this.hand = [...added, ...this.hand];
		this.fresh = added;
		this.#setCards('you', this.hand.length);
		this.drawPile -= draw;
		this.#log('you', (lang) => `took ${t.cards(lang, draw)}${skip ? ' and missed the turn' : ''}`);
		if (skip) this.#handOff();
		else this.phase = { kind: 'turn' };
	}

	cancel(ace: Card) {
		if (this.phase.kind !== 'effect') return;
		this.hand = this.hand.filter((card) => !same(card, ace));
		this.#setCards('you', this.hand.length);
		this.#place([ace]);
		this.#log('you', () => `played ${short(ace)} and cancelled the pending effect`, [ace]);
		this.#handOff();
	}

	chooseOpeningSuit() {
		if (this.phase.kind !== 'openingSuit' || !this.jackSuit) return;
		const suit = this.jackSuit;
		this.activeSuit = suit;
		this.jackSuit = null;
		this.#log('you', () => `chose ${suitName[suit]}`);
		this.phase = { kind: 'turn' };
	}

	#finish(ending: 'empty' | 'bridge' | 'stopped') {
		clearTimeout(this.#timer);
		const sample = cards('Q♠ 9♥ A♦ 10♣ K♦ 6♦ 8♥');
		this.phase = {
			kind: 'result',
			ending,
			by: 'you',
			multiplier: 1,
			votes: [],
			hands:
				ending === 'stopped'
					? []
					: this.inPlay.map((p, i) => ({
							id: p.id,
							cards: p.id === 'you' ? this.hand : sample.slice(i, i + Math.min(p.cards, 3)),
							bonus: 0
						}))
		};
	}

	voteContinue() {
		if (this.phase.kind !== 'result') return;
		this.phase.votes = [...this.phase.votes, 'you'];
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			const round = this.round;
			this.load('your-turn');
			this.players = this.players.map((p) => ({ ...p }));
			this.round = round + 1;
			this.feed = [{ id: moveId++, by: 'mila', text: () => 'started the round with 9♦ on top' }];
		}, delay);
	}

	// Host interventions.
	stopRound() {
		this.confirming = null;
		this.panel = null;
		this.#log('you', () => 'stopped the round. It scores no points.');
		this.#finish('stopped');
	}
	remove(id: string) {
		this.confirming = null;
		this.panel = null;
		const name = this.player(id).username;
		this.players = this.players.map((p) => (p.id === id ? { ...p, removed: true } : p));
		if (id === 'you') {
			this.#log('you', () => 'left the game');
			this.viewerRemoved = true;
			this.isHost = false;
			this.players = this.players.map((p) => (p.id === 'mila' ? { ...p, host: true } : p));
			this.phase = { kind: 'waiting' };
			this.current = this.#nextSeat('mila');
			return;
		}
		this.#log('you', () => `removed ${name} from the game`);
		if (this.inPlay.length < 2) this.phase = { kind: 'over', ending: 'forfeit' };
		else if (!this.roundOver) this.#finish('stopped');
	}
	proposeAbandon() {
		this.confirming = null;
		this.abandonVotes = [...this.abandonVotes, 'you'];
		if (this.inPlay.every((p) => this.abandonVotes.includes(p.id))) {
			this.#log('you', () => 'cast the last vote to abandon the game');
			this.phase = { kind: 'over', ending: 'abandoned' };
			this.panel = null;
		}
	}
	keepPlaying() {
		this.abandonVotes = [];
		this.#log('you', () => 'chose to keep playing');
	}
}

export function points(hand: ResultHand, multiplier: number) {
	return hand.cards.reduce((sum, card) => sum + cardPoints(card), 0) * multiplier + hand.bonus;
}

export type Prompt = { title: string; detail?: string; tone: 'act' | 'wait' | 'alert' | 'done' };
// One line for whoever the table is waiting on, used by every variant.
export function promptOf(table: Table): Prompt {
	const { phase, lang } = table;
	const lastBy = table.player(table.feed.at(-1)?.by ?? 'mila').username;
	if (phase.kind === 'over')
		return phase.ending === 'abandoned'
			? {
					title: 'Game abandoned',
					detail: 'Everyone still playing agreed. No winner.',
					tone: 'done'
				}
			: { title: 'You win by forfeit', detail: 'No other player is left in play.', tone: 'done' };
	if (phase.kind === 'result') {
		const by = table.player(phase.by ?? 'you').username;
		if (phase.ending === 'stopped')
			return {
				title: 'Round stopped',
				detail: 'It scores no points. Earlier scores stay.',
				tone: 'done'
			};
		return {
			title: phase.ending === 'bridge' ? `${by} declared Bridge` : `${by} emptied their hand`,
			detail: `Round ${table.round} is over.`,
			tone: 'done'
		};
	}
	if (table.viewerRemoved)
		return {
			title: t.waiting(lang, table.player(table.current).username),
			detail: 'You were removed from this game. You can still follow the table.',
			tone: 'wait'
		};
	if (phase.kind === 'waiting') {
		const name = table.player(table.current).username;
		return {
			title: t.waiting(lang, name),
			detail: phase.detail ? `${name} ${phase.detail}` : undefined,
			tone: 'wait'
		};
	}
	if (phase.kind === 'openingSuit')
		return {
			title: 'Choose the suit for the opening Jack',
			detail: 'Tap a suit, then confirm.',
			tone: 'act'
		};
	if (phase.kind === 'effect') {
		const cards = phase.from.map(short).join(' + ');
		const then = phase.skip ? 'miss your turn' : 'then play';
		return {
			title: `${lastBy} played ${cards}: ${t.draw(lang, phase.draw)}, ${then}`,
			detail: table.aces.length ? 'Or cancel the whole effect with an Ace.' : undefined,
			tone: 'alert'
		};
	}
	if (phase.kind === 'cover') {
		const suit = suitName[table.followSuit];
		return {
			title: `Cover the 6 with ${suit} or another 6${phase.canDraw ? ', or draw' : ''}`,
			detail: phase.canDraw ? undefined : 'Nothing left to draw.',
			tone: 'alert'
		};
	}
	if (phase.kind === 'drawn' && table.drawn)
		return {
			title: `Play the ${short(table.drawn)} you drew`,
			detail: `It is marked in your hand. Add more ${table.drawn.rank}s to play them together.`,
			tone: 'act'
		};
	if (table.selection.length)
		return {
			title: table.needsSuit && !table.jackSuit ? 'Pick a suit for the Jack' : 'Ready to play',
			detail: `${table.selection.map(short).join(' → ')} · the last card goes on top`,
			tone: 'act'
		};
	return {
		title: 'Your turn',
		detail: table.activeSuit
			? `Play ${suitName[table.activeSuit]}, a 6 or a Jack.`
			: `Match ${short(table.top)} by rank or suit, or play a 6 or Jack.`,
		tone: 'act'
	};
}
