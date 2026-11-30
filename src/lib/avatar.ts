// Draws a saved avatar choice as a local SVG data URI, so avatars need no image service.
// The ids come from the Player Profile rules; every id must have art here.

import type { Avatar, avatarColors, avatarIllustrations } from '../convex/profiles';

type Paint = { ink: string; background: string; face: string };
type Illustration = {
	/** Head corner radius: 11 is the round face, 6 the square one. */
	radius: number;
	sleepy?: boolean;
	/** Drawn behind the head (hair, headphone band). */
	back?: (paint: Paint) => string;
	/** Drawn over the head (hats, glasses, beard). */
	front?: (paint: Paint) => string;
	/** Beards cover the mouth, so the smile switches to the face colour. */
	mouthOnInk?: boolean;
};

/** A light background and a dark ink that pairs with it. */
export const avatarPalette = {
	sky: { background: '#d9e9ff', ink: '#243b66' },
	lilac: { background: '#e4dcff', ink: '#48336e' },
	mint: { background: '#d5eedf', ink: '#244d3b' },
	peach: { background: '#ffe3d1', ink: '#6b3a1e' },
	rose: { background: '#ffdbe4', ink: '#6e2840' },
	butter: { background: '#fff1b8', ink: '#5c4a0f' },
	teal: { background: '#c9eeec', ink: '#1d4f4c' },
	sand: { background: '#ece3d4', ink: '#4a3d2a' }
} as const satisfies Record<(typeof avatarColors)[number], { background: string; ink: string }>;

// Each keeps the face-and-shoulders motif; accessories carry the variety.
const illustrations = {
	classic: { radius: 11 },
	square: { radius: 6 },
	glasses: {
		radius: 11,
		front: ({ ink }) =>
			`<circle cx="19.5" cy="23" r="3.6" fill="none" stroke="${ink}" stroke-width="1.6"/><circle cx="28.5" cy="23" r="3.6" fill="none" stroke="${ink}" stroke-width="1.6"/><path d="M23.1 23h1.8" stroke="${ink}" stroke-width="1.6"/>`
	},
	long: {
		radius: 11,
		back: ({ ink }) =>
			`<path d="M11 22Q11 8 24 8Q37 8 37 22L38.5 38Q34.5 40.5 31 37.5V20H17V37.5Q13.5 40.5 9.5 38Z" fill="${ink}"/>`,
		front: ({ ink }) =>
			`<path d="M13.5 20Q14.5 11 24 11Q33.5 11 34.5 20Q29 14.5 23 16.5Q18 14.5 13.5 20Z" fill="${ink}"/>`
	},
	cap: {
		radius: 11,
		front: ({ ink }) =>
			`<path d="M13 19Q13 9 24 9Q35 9 35 19Z" fill="${ink}"/><rect x="24" y="17" width="16" height="3" rx="1.5" fill="${ink}"/>`
	},
	bun: {
		radius: 11,
		back: ({ ink }) => `<circle cx="24" cy="8" r="4.5" fill="${ink}"/>`,
		front: ({ ink }) =>
			`<path d="M13 20Q13 11 24 11Q35 11 35 20Q31 15 24 15Q17 15 13 20Z" fill="${ink}"/>`
	},
	ponytail: {
		radius: 11,
		back: ({ ink }) =>
			`<path d="M32 13Q42.5 13.5 41.5 26Q41 31.5 37.5 34Q38.5 24.5 33 19.5Z" fill="${ink}"/>`,
		front: ({ ink }) =>
			`<path d="M13 20Q13 11 24 11Q35 11 35 20Q30 15 24 15Q18 15 13 20Z" fill="${ink}"/>`
	},
	beanie: {
		radius: 11,
		front: ({ ink, background }) =>
			`<circle cx="24" cy="6" r="3" fill="${ink}"/><path d="M12.5 19Q12.5 7.5 24 7.5Q35.5 7.5 35.5 19Z" fill="${ink}"/><rect x="11.5" y="16.5" width="25" height="4" rx="2" fill="${background}" stroke="${ink}" stroke-width="1.6"/>`
	},
	curls: {
		radius: 11,
		back: ({ ink }) =>
			[
				[14, 16],
				[16, 11],
				[20.5, 8.5],
				[27.5, 8.5],
				[32, 11],
				[34, 16]
			]
				.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.2" fill="${ink}"/>`)
				.join(''),
		front: ({ ink }) =>
			`<path d="M15 17Q19 13 24 15Q29 13 33 17Q30 11 24 11Q18 11 15 17Z" fill="${ink}"/>`
	},
	bob: {
		radius: 11,
		back: ({ ink }) =>
			`<path d="M10.5 31Q9.5 9 24 9Q38.5 9 37.5 31Q34 33 31 31V18H17V31Q14 33 10.5 31Z" fill="${ink}"/>`,
		front: ({ ink }) => `<path d="M13.5 19.5Q13.5 11 24 11Q34.5 11 34.5 19.5Z" fill="${ink}"/>`
	},
	headphones: {
		radius: 11,
		back: ({ ink }) =>
			`<path d="M11 24Q11 7 24 7Q37 7 37 24" fill="none" stroke="${ink}" stroke-width="2.4"/>`,
		front: ({ ink }) =>
			`<rect x="8.5" y="19.5" width="6" height="9" rx="3" fill="${ink}"/><rect x="33.5" y="19.5" width="6" height="9" rx="3" fill="${ink}"/>`
	},
	braids: {
		radius: 11,
		back: ({ ink }) =>
			[24, 28.5, 33, 37]
				.flatMap((y) => [
					`<circle cx="11.5" cy="${y}" r="2.7" fill="${ink}"/>`,
					`<circle cx="36.5" cy="${y}" r="2.7" fill="${ink}"/>`
				])
				.join(''),
		front: ({ ink, face }) =>
			`<path d="M13 21Q13 11 24 11Q35 11 35 21Q31 14.5 24 14Q17 14.5 13 21Z" fill="${ink}"/><path d="M24 11.5V14" stroke="${face}" stroke-width="1.2"/>`
	},
	sleepy: {
		radius: 11,
		sleepy: true,
		front: ({ ink }) =>
			`<circle cx="17" cy="27.5" r="2" fill="${ink}" opacity=".18"/><circle cx="31" cy="27.5" r="2" fill="${ink}" opacity=".18"/>`
	},
	crown: {
		radius: 11,
		front: ({ ink }) =>
			`<path d="M15.5 14V5.5l4.2 4 4.3-5 4.3 5 4.2-4V14Z" fill="${ink}" stroke="${ink}" stroke-width="1" stroke-linejoin="round"/>`
	},
	headscarf: {
		radius: 11,
		back: ({ ink }) =>
			`<path d="M10 26Q10 6 24 6Q38 6 38 26L39.5 40Q24 43 8.5 40Z" fill="${ink}"/>`,
		front: ({ ink }) =>
			`<path d="M13 18.5Q13 10 24 10Q35 10 35 18.5Q30 14.5 24 14.5Q18 14.5 13 18.5Z" fill="${ink}"/>`
	},
	beard: {
		radius: 11,
		mouthOnInk: true,
		front: ({ ink }) =>
			`<path d="M13 25Q13 39 24 39Q35 39 35 25Q32 30 24 30Q16 30 13 25Z" fill="${ink}"/>`
	},
	bow: {
		radius: 11,
		front: ({ ink }) =>
			`<path d="M13 20Q13 11 24 11Q35 11 35 20Q30 15 24 15Q18 15 13 20Z" fill="${ink}"/><path d="M32 10.5 27 7v7Zm0 0 5-3.5v7Z" fill="${ink}"/><circle cx="32" cy="10.5" r="1.6" fill="${ink}"/><circle cx="12.6" cy="29" r="1.4" fill="${ink}"/><circle cx="35.4" cy="29" r="1.4" fill="${ink}"/>`
	},
	visor: {
		radius: 6,
		front: ({ ink }) =>
			`<path d="M11 18.5Q24 12 37 18.5L38.5 22Q24 15.5 9.5 22Z" fill="${ink}"/><path d="M13 15.5Q24 11 35 15.5" fill="none" stroke="${ink}" stroke-width="1.4"/>`
	}
} satisfies Record<(typeof avatarIllustrations)[number], Illustration>;

const face = '#fffaf3';

export function avatarUri({ illustration, color }: Avatar) {
	const art: Illustration = illustrations[illustration];
	const { background, ink } = avatarPalette[color];
	const paint = { ink, background, face };
	const eyes = art.sleepy
		? `<path d="M17.5 23Q19.5 25 21.5 23M26.5 23Q28.5 25 30.5 23" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>`
		: `<circle cx="19.5" cy="23" r="1.8" fill="${ink}"/><circle cx="28.5" cy="23" r="1.8" fill="${ink}"/>`;
	const mouth = `<path d="M20.5 29Q24 32 27.5 29" fill="none" stroke="${art.mouthOnInk ? face : ink}" stroke-width="1.8" stroke-linecap="round"/>`;
	const front = art.front?.(paint) ?? '';
	const svg = [
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">',
		`<rect width="48" height="48" fill="${background}"/>`,
		`<path d="M8 48Q9 36 24 36Q39 36 40 48Z" fill="${ink}"/>`,
		art.back?.(paint) ?? '',
		`<rect x="13" y="11" width="22" height="25" rx="${art.radius}" fill="${face}" stroke="${ink}" stroke-width="2"/>`,
		eyes,
		// A beard is drawn first so the smile shows on top of it.
		art.mouthOnInk ? front + mouth : mouth + front,
		'</svg>'
	].join('');
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
