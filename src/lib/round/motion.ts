// One motion language for the Round table (#48): every change eases in and out the same way, and
// cards travel between the draw pile, the Seats, the hand and the discard pile. Every helper
// measures live positions, so it follows whatever layout is on screen. Reduced motion turns all
// of it into instant changes.
import { cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import { crossfade, type TransitionConfig } from 'svelte/transition';

const duration = 220;
const travel = 420;
const still = () => prefersReducedMotion.current;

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

/** Your own played cards crossfade from the hand to the discard pile, keyed by card. */
export const [send, receive] = crossfade({
	duration: () => (still() ? 0 : 320),
	easing: cubicOut,
	fallback: (node) => appear(node)
});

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
