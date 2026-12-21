<script lang="ts">
	import { fade } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import * as m from '#lib/paraglide/messages.js';
</script>

<!-- Prerendered in each language, so it is the first paint before the app's scripts run. It
	covers the screen, so the next one mounts beneath it and shows through as it fades; taps pass
	through to it. -->
<div
	class="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background px-5"
	out:fade={{ duration: prefersReducedMotion.current ? 0 : 250 }}
>
	<!-- The app icon, inline so its front card can move; the status names the app. -->
	<svg
		class="logo mb-3 size-24 rounded-3xl shadow-lg"
		viewBox="0 0 512 512"
		aria-hidden="true"
		focusable="false"
	>
		<rect width="512" height="512" fill="#292524" />
		<rect class="back" x="142" y="128" width="204" height="272" rx="20" fill="#a8a29e" />
		<g class="front">
			<rect x="166" y="112" width="204" height="272" rx="20" fill="#fafaf9" />
			<path
				d="M268 180 224 226C196 256 218 286 246 274L240 306H296L290 274C318 286 340 256 312 226Z"
				fill="#292524"
			/>
		</g>
	</svg>
	<p class="wordmark text-4xl font-bold tracking-tight" aria-hidden="true">Yard Bridge</p>
	<p role="status" class="status text-sm text-muted-foreground">{m.app_starting()}</p>
</div>

<style>
	/* A quick start never shows the screen: it stays blank until a start runs this long. */
	div {
		--reveal: 300ms;
	}
	.logo,
	.wordmark,
	.status {
		animation: appear 0s var(--reveal) both;
	}

	/* Motion only where the player allows it; otherwise the screen is still. */
	@media (prefers-reduced-motion: no-preference) {
		.logo,
		.wordmark,
		.status {
			animation: rise 600ms cubic-bezier(0.2, 0.8, 0.2, 1) var(--reveal) both;
		}
		.wordmark {
			animation-delay: calc(var(--reveal) + 120ms);
		}
		.status {
			animation-delay: calc(var(--reveal) + 240ms);
		}
		/* The front card fans out from the back one, like a hand being looked over. */
		.front {
			transform-box: fill-box;
			transform-origin: 30% 100%;
			animation: fan 2.4s ease-in-out calc(var(--reveal) + 600ms) infinite;
		}
		.back {
			transform-box: fill-box;
			transform-origin: 70% 100%;
			animation: fan-back 2.4s ease-in-out calc(var(--reveal) + 600ms) infinite;
		}
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}

	@keyframes fan {
		50% {
			transform: rotate(6deg) translateY(-6px);
		}
	}

	@keyframes fan-back {
		50% {
			transform: rotate(-4deg);
		}
	}
</style>
