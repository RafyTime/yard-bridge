// PROTOTYPE (#48, variant D): cards travel between the draw pile, the seats, the hand and the
// discard pile. Both helpers measure live positions, so they follow whatever layout is on screen.
import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const centre = (rect: DOMRect) => [rect.left + rect.width / 2, rect.top + rect.height / 2];

/** `in:` transition: the node lands in place coming from wherever `from` sits on screen. */
export function arrive(
	node: Element,
	{ from, delay = 0 }: { from: () => Element | null | undefined; delay?: number }
): TransitionConfig {
	const source = from()?.getBoundingClientRect();
	if (!source || reduced()) return { duration: 0 };
	const target = node.getBoundingClientRect();
	const [sx, sy] = centre(source);
	const [tx, ty] = centre(target);
	const scale = Math.min(1, source.width / Math.max(target.width, 1));
	return {
		delay,
		duration: 420,
		easing: cubicOut,
		css: (t, u) =>
			`transform: translate(${(sx - tx) * u}px, ${(sy - ty) * u}px) scale(${scale + (1 - scale) * t}) rotate(${u * -8}deg)`
	};
}

/** Sends `count` copies of `from` (a face-down card) over to `to`, then removes them. */
export function deal(from: Element | undefined, to: Element | undefined, count: number) {
	if (!from || !to || reduced()) return;
	const source = from.getBoundingClientRect();
	const [sx, sy] = centre(source);
	const [tx, ty] = centre(to.getBoundingClientRect());
	for (let i = 0; i < count; i++) {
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
		document.body.append(ghost);
		ghost
			.animate(
				[
					{ transform: 'none', opacity: 1 },
					{ transform: `translate(${tx - sx}px, ${ty - sy}px) scale(0.35)`, opacity: 0.3 }
				],
				{ duration: 450, delay: i * 90, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' }
			)
			.finished.finally(() => ghost.remove());
	}
}
