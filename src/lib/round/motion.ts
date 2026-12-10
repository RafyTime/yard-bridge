// One motion language for the Round table (#48): every change eases in and out the same way, and
// cards travel between the draw pile, the Seats, the hand and the discard pile. Every helper
// measures live positions, so it follows whatever layout is on screen. Reduced motion turns all
// of it into instant changes.
import { cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import { mount, unmount } from 'svelte';
import type { TransitionConfig } from 'svelte/transition';
import PlayingCard from '#lib/components/round/playing-card.svelte';
import { cardKey, type Card } from '../../convex/cards';

const duration = 220;
const travel = 420;
export const still = () => prefersReducedMotion.current;

/** The table's one appear/disappear: a short fade with a slight lift and scale. */
export function appear(_node: Element, { delay = 0 }: { delay?: number } = {}): TransitionConfig {
	if (still()) return { duration: 0 };
	return {
		delay,
		duration,
		easing: cubicOut,
		css: (t, u) => `opacity: ${t}; transform: translateY(${u * 6}px) scale(${0.96 + 0.04 * t})`
	};
}

/** `in:` and `out:` for text that replaces other text in the same spot: the old line fades out
 * quickly, and the new one waits until it has gone, so the two never overlap. */
export function swap(
	_node: Element,
	_params: unknown,
	{ direction }: { direction: 'in' | 'out' | 'both' }
): TransitionConfig {
	if (still()) return { duration: 0 };
	if (direction === 'out') return { duration: duration / 2, css: (t) => `opacity: ${t}` };
	// The first 40% of the intro outlasts the outro, keeping the new line hidden until then.
	return {
		duration: duration + 40,
		css: (t) => {
			const shown = cubicOut(Math.max(0, (t - 0.4) / 0.6));
			return `opacity: ${shown}; transform: translateY(${(1 - shown) * 4}px)`;
		}
	};
}

/** `out:` transition for a card that leaves your hand: it vanishes at once, and `fly` takes over
 * from where it sat. */
export const departed = new Map<string, DOMRect>();
export function leave(node: Element, { card }: { card: Card }): TransitionConfig {
	departed.set(cardKey(card), node.getBoundingClientRect());
	return { duration: 0 };
}

/** `out:` transition for the discard pile's old top card: it fades out under the new one. */
export function sink(node: Element): TransitionConfig {
	// Timed like `appear`, but it only fades, and stays beneath the card that replaces it.
	return { ...appear(node), css: (t) => `opacity: ${t}; z-index: 0` };
}

const centre = (rect: DOMRect) => [rect.left + rect.width / 2, rect.top + rect.height / 2];

/** `in:` transition: the node lands in place, coming from wherever `from` sits on screen. */
export function arrive(
	node: Element,
	{ from, delay = 0 }: { from: () => Element | null | undefined; delay?: number }
): TransitionConfig {
	const source = from()?.getBoundingClientRect();
	if (!source) return appear(node, { delay });
	if (still()) return { duration: 0 };
	const target = node.getBoundingClientRect();
	const [sx, sy] = centre(source);
	const [tx, ty] = centre(target);
	const scale = Math.min(1, source.width / Math.max(target.width, 1));
	return {
		delay,
		duration: travel,
		easing: cubicOut,
		css: (t, u) =>
			`transform: translate(${(sx - tx) * u}px, ${(sy - ty) * u}px) scale(${scale + (1 - scale) * t}) rotate(${u * -8}deg)`
	};
}

/** Sends `count` face-down copies of `from` over to `to`, such as cards an opponent draws. */
export function deal(from: Element | undefined, to: Element | undefined, count: number) {
	if (!from || !to || still()) return;
	const source = from.getBoundingClientRect();
	const [sx, sy] = centre(source);
	const [tx, ty] = centre(to.getBoundingClientRect());
	for (let index = 0; index < count; index++) {
		const ghost = from.cloneNode(true) as HTMLElement;
		Object.assign(ghost.style, {
			position: 'fixed',
			left: `${source.left}px`,
			top: `${source.top}px`,
			width: `${source.width}px`,
			margin: '0',
			zIndex: '50',
			pointerEvents: 'none'
		});
		ghost.setAttribute('aria-hidden', 'true');
		ghost.removeAttribute('id');
		document.body.append(ghost);
		const flight = ghost.animate(
			[
				{ transform: 'none', opacity: 1 },
				{ transform: `translate(${tx - sx}px, ${ty - sy}px) scale(0.35)`, opacity: 0.3 }
			],
			{
				duration: travel,
				delay: index * 90,
				easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
				fill: 'both'
			}
		);
		flight.onfinish = flight.oncancel = () => ghost.remove();
	}
}

/** Duration for `animate:flip` when cards reflow. */
export const reflow = () => (still() ? 0 : 250);

/** Flies a face-up copy of `card` from `from` onto `to`, in `layer` above the whole page, so it
 * crosses panels and pills instead of passing under them. The copy stays where it lands until
 * `remove` is called, so the caller can swap in the real card underneath first. */
export function fly(
	layer: HTMLElement,
	card: Card,
	from: DOMRect,
	to: Element,
	{ delay = 0, tilt = 0 }: { delay?: number; tilt?: number } = {}
) {
	const target = to.getBoundingClientRect();
	const ghost = document.createElement('div');
	Object.assign(ghost.style, {
		position: 'absolute',
		left: `${target.left}px`,
		top: `${target.top}px`,
		width: `${target.width}px`,
		height: `${target.height}px`
	});
	layer.append(ghost);
	const face = mount(PlayingCard, {
		target: ghost,
		props: { card, size: 'xl', class: 'shadow-xl' }
	});
	const [sx, sy] = centre(from);
	const [tx, ty] = centre(target);
	const flight = ghost.animate(
		[
			{
				transform: `translate(${sx - tx}px, ${sy - ty}px) scale(${from.width / Math.max(target.width, 1)}) rotate(-6deg)`
			},
			{ transform: `rotate(${tilt}deg)` }
		],
		{ duration: travel, delay, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' }
	);
	return {
		// A cancelled flight counts as landed, so a waiting caller never hangs.
		landed: flight.finished.then(
			() => {},
			() => {}
		),
		remove() {
			flight.cancel();
			void unmount(face);
			ghost.remove();
		}
	};
}
