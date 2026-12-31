<script lang="ts">
	// How a Round or its Game ended (#110), in the bottom sheet that held the hand. The lowest height
	// names the winner, compact adds the scores, and expanded adds everyone's cards. What comes next
	// stays pinned below them at every height. Desktop shows it all, without dragging.
	import { tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { Tween } from 'svelte/motion';
	import type { TransitionConfig } from 'svelte/transition';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowUp01Icon, ChampionIcon, Tick02Icon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { tableColumns } from '#lib/media.js';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { Sheet } from '#lib/round/sheet.svelte.js';
	import { cardKey } from '../../../convex/cards';
	import { cardPoints } from '../../../convex/roundScoring';
	import {
		cardLabel,
		list,
		seatOf,
		signedPoints,
		type Game,
		type Result,
		type Round
	} from '../../round/copy';
	import { reflow, still, swap } from '../../round/motion';
	import {
		outcomeOf,
		progressOf,
		questionOf,
		standingsOf,
		type Standing
	} from '../../round/result';
	import SuitIcon, { suitColor, suitTint } from './suit-icon.svelte';

	let {
		game,
		table,
		result,
		from,
		back,
		moving,
		readOnly,
		failed,
		onvote,
		onnext,
		onreserve,
		onposition
	}: {
		game: Game;
		table: Round;
		result: Result;
		/** The hand panel's last height, so this one rises from where it stood. */
		from: number;
		/** Where the player's games are. */
		back: string;
		/** A vote or the next Round is on its way. */
		moving: boolean;
		readOnly: boolean;
		/** The last move didn't go through. */
		failed: boolean;
		onvote: (choice: boolean) => void;
		onnext: () => void;
		/** Told the height that shows the scores, so the table keeps room for it at every height. */
		onreserve: (height: number) => void;
		/** Told how far up the sheet is (see `Sheet.position`), so the table can dim behind it. */
		onposition: (position: number) => void;
	} = $props();

	const cutoff = $derived(game.rules.scoreCutoff);
	const outcome = $derived(outcomeOf(game, table, result));
	const winner = $derived(outcome.winner);
	const own = $derived(winner?.id === game.viewerSeatId);
	const standings = $derived(standingsOf(game, result));
	const final = $derived(game.status === 'finished');
	const scored = $derived(result.ending.kind !== 'stopped');
	const decision = $derived(game.status === 'active' ? table.decision : null);
	const canVote = $derived(
		!!decision?.remaining.includes(game.viewerSeatId) && !decision.votes.includes(game.viewerSeatId)
	);
	const waitingFor = $derived(
		list(
			(decision?.remaining ?? [])
				.filter((id) => !decision?.votes.includes(id))
				.map((id) => seatOf(game, id).username)
		)
	);

	// Ending the Game is confirmed in place, since one tap would end it for everyone.
	let asked = $state(false);
	const confirming = $derived(asked && canVote);
	let endButton: HTMLElement | null = $state(null);
	let backButton: HTMLElement | null = $state(null);
	const confirmId = $props.id();
	async function ask(next: boolean) {
		asked = next;
		await tick();
		(next ? backButton : endButton)?.focus({ preventScroll: true });
	}

	// Scores count up and their bars grow together, once the sheet has risen.
	const count = new Tween(still() ? 1 : 0, { duration: 900, delay: 300, easing: cubicOut });
	void count.set(1);
	const landed = $derived(count.current === 1);

	// The heights are measured from the sheet's parts. The scores take what room the rest leaves.
	let stage = $state(0);
	let head = $state(0);
	let foot = $state(0);
	const scoreHeights = $state<Record<string, number>>({});
	const cardHeights = $state<Record<string, number>>({});
	const total = (heights: Record<string, number>) =>
		standings.reduce((sum, { seat }) => sum + (heights[seat.id] ?? 0), 0);
	const leastRoom = 44;
	const listPadding = 8;
	const borders = 2;
	const room = $derived(Math.max(leastRoom, stage - head - foot - borders));
	const rows = $derived(total(scoreHeights) + listPadding);
	const compact = $derived(Math.min(room, rows));
	const expanded = $derived(Math.min(room, rows + total(cardHeights)));

	const draggable = $derived(!tableColumns.current);
	const drawer = new Sheet('compact', () => ({
		lowest: 0,
		compact,
		// With no room left to grow, the cards still take a short drag to open.
		expanded: Math.max(expanded, compact + leastRoom)
	}));
	const position = $derived(draggable ? drawer.position : 2);
	const open = $derived(draggable ? drawer.open : 1);
	const shown = $derived(draggable ? drawer.shown : 1);
	const listHeight = $derived(compact + (expanded - compact) * open);
	$effect(() => onreserve(head + compact + foot));
	$effect(() => onposition(position));
	// The final ranking is worth seeing, so it raises a sheet left at its lowest.
	$effect(() => {
		if (final)
			untrack(() => {
				if (drawer.level === 'lowest') drawer.settle('compact');
			});
	});

	function tagOf({ seat, hand }: Standing) {
		if (final && seat.removedInRound !== null)
			return m.game_over_removed({ round: seat.removedInRound });
		if (final && seat.eliminatedInRound !== null)
			return m.game_over_eliminated({ round: seat.eliminatedInRound });
		if (hand?.outcome === 'crossed') return m.round_result_crossed({ cutoff });
		if (hand?.outcome === 'reset') return m.round_result_reset({ cutoff });
		return null;
	}

	/** Starts with its top edge where the hand panel's was. */
	function rise(node: Element) {
		// Deferred until the sheet has its measured height.
		return (): TransitionConfig => {
			if (still()) return { duration: 0 };
			const gap = Math.max(0, node.getBoundingClientRect().height - from);
			return {
				duration: 320,
				easing: cubicOut,
				css: (_t, u) => `transform: translateY(${gap * u}px)`
			};
		};
	}
	const burst = (['hearts', 'clubs', 'diamonds', 'spades'] as const).flatMap((suit, index) =>
		[0, 1].map((turn) => ({
			suit,
			angle: index * 45 + turn * 180 + 22,
			far: 34 + ((index + turn) % 3) * 9
		}))
	);
	const action = 'min-h-12 text-base short:min-h-11';
	// As tall as the buttons it stands in for, so voting moves nothing.
	const message =
		'flex h-12 items-center justify-center rounded-2xl bg-muted px-3 text-center text-sm leading-5 short:h-11';
</script>

<div
	class="pointer-events-none absolute inset-0 z-10 mx-auto flex max-w-xl items-end lg:bottom-4"
	bind:clientHeight={stage}
>
	<div class="relative w-full" in:rise>
		<div
			class={cn(
				'glow absolute inset-x-2 -top-3 h-14 rounded-[50%] blur-xl transition-colors duration-700',
				final ? 'bg-amber-300' : 'bg-emerald-400'
			)}
			aria-hidden="true"
		></div>
		<section
			class="pointer-events-auto relative w-full overflow-hidden rounded-t-3xl border-t bg-background shadow-[0_-10px_40px_rgba(0,0,0,0.25)] lg:rounded-3xl lg:border"
			aria-label={final ? m.game_over_title() : m.round_result_title({ number: table.number })}
		>
			<!-- The whole header drags and taps; the arrow does the same for keyboards and screen readers,
			     through the clicks that bubble up from it. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class={cn('px-4 pb-2 select-none', draggable ? 'cursor-grab touch-none' : 'pt-4')}
				bind:offsetHeight={head}
				onpointerdown={draggable ? drawer.down : undefined}
				onpointermove={drawer.move}
				onpointerup={drawer.up}
				onpointercancel={drawer.up}
				onclick={draggable ? drawer.tap : undefined}
			>
				{#if draggable}<div class="grid h-5 place-items-center" aria-hidden="true">
						<span class="h-1 w-10 rounded-full bg-muted-foreground/40"></span>
					</div>{/if}
				<div class="flex min-h-11 items-center gap-3">
					{#if winner}
						{#key final}<div class="relative shrink-0">
								{#if own}<div class="absolute inset-0 grid place-items-center" aria-hidden="true">
										{#each burst as { suit, angle, far } (angle)}<span
												class={cn('burst absolute', suitTint(suit))}
												style:--angle="{angle}deg"
												style:--far="{far}px"><SuitIcon {suit} class="size-3" /></span
											>{/each}
									</div>{/if}
								<div
									class={cn(
										'pop relative rounded-full bg-background p-0.5 ring-[3px]',
										final ? 'ring-amber-400' : 'ring-emerald-500'
									)}
								>
									<PlayerAvatar username={winner.username} avatar={winner.avatar} class="size-9" />
									<span
										class="absolute -top-2.5 -right-1.5 grid size-5 rotate-12 place-items-center rounded-full bg-background text-amber-500 shadow-sm"
										><HugeiconsIcon icon={ChampionIcon} size={14} aria-hidden="true" /></span
									>
								</div>
							</div>{/key}
					{/if}
					<div class="grid min-w-0 flex-1" role="status">
						{#key outcome.title}<div
								class="col-start-1 row-start-1 min-w-0 self-center"
								in:swap
								out:swap
							>
								<p class="leading-5 font-semibold text-balance wrap-anywhere">{outcome.title}</p>
								<p
									class={cn(
										'text-sm leading-5 wrap-anywhere text-muted-foreground',
										// The title already has the winner's name in full.
										winner && 'line-clamp-2'
									)}
								>
									{outcome.detail}
								</p>
							</div>{/key}
					</div>
					{#if draggable}<button
							type="button"
							class="-mr-2 grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring"
							aria-label={drawer.level === 'compact' ? m.round_show_cards() : m.round_show_scores()}
							><span
								class="grid size-8 place-items-center rounded-full bg-muted"
								style:rotate="{open * 180}deg"
								><HugeiconsIcon
									icon={ArrowUp01Icon}
									size={18}
									strokeWidth={2}
									aria-hidden="true"
								/></span
							></button
						>{/if}
				</div>
			</div>

			<div
				class="overflow-hidden"
				style:height="{shown * listHeight}px"
				style:opacity={shown}
				inert={shown < 0.5}
			>
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
				<ol
					class="overflow-y-auto overscroll-contain px-2 pb-2"
					style:height="{listHeight}px"
					aria-label={final ? m.game_over_title() : m.round_scores()}
					onclick={draggable ? drawer.toggle : undefined}
				>
					{#each standings as standing (standing.seat.id)}
						{@const { seat, hand } = standing}
						{@const { score, zone, bar, earlier } = progressOf(standing, cutoff, count.current)}
						{@const over = zone === 'over'}
						{@const mine = seat.id === game.viewerSeatId}
						{@const agreed = decision?.votes.includes(seat.id)}
						{@const tag = tagOf(standing)}
						<li
							class={cn('rounded-xl px-2', mine && 'bg-muted/60')}
							animate:flip={{ duration: reflow }}
						>
							<div
								class="flex min-h-11 items-center gap-2.5 py-1"
								bind:offsetHeight={scoreHeights[seat.id]}
							>
								{#if final}<span
										class={cn(
											'pop -mr-0.5 grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums',
											seat.rank === 1 ? 'bg-amber-400 text-stone-950' : 'text-muted-foreground'
										)}
										>{#if seat.rank !== null}<span class="sr-only"
												>{m.game_over_place({ rank: seat.rank })}</span
											>{/if}<span aria-hidden="true">{seat.rank ?? '–'}</span></span
									>{/if}
								<div class="relative shrink-0">
									<PlayerAvatar
										username={seat.username}
										avatar={seat.avatar}
										class={cn(
											'transition-[filter,opacity] duration-300',
											over && 'opacity-60 grayscale'
										)}
									/>
									{#if decision?.remaining.includes(seat.id)}
										{#if agreed}<span
												class="pop absolute -right-1.5 -bottom-1 grid size-4.5 place-items-center rounded-full bg-emerald-600 text-white ring-2 ring-background"
												><HugeiconsIcon
													icon={Tick02Icon}
													size={12}
													strokeWidth={3}
													aria-hidden="true"
												/></span
											>{:else}<span
												class="absolute -right-1.5 -bottom-1 size-4.5 rounded-full border-2 border-dashed border-muted-foreground/60 bg-background"
											></span>{/if}
										<span class="sr-only"
											>{agreed ? m.round_decision_agreed() : m.round_decision_pending()}</span
										>
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<div class="flex items-baseline gap-2 leading-5">
										<p class="min-w-0 flex-1 truncate text-sm font-semibold">
											{mine ? m.invite_you() : seat.username}
										</p>
										<p class="flex shrink-0 items-baseline gap-2 tabular-nums">
											<span class="sr-only"
												>{hand && scored && !final
													? m.round_result_points({ points: hand.points, score: hand.score })
													: m.round_result_score({ score: hand?.score ?? seat.score })}</span
											>
											{#if hand && scored && !final}<span
													aria-hidden="true"
													class="text-xs text-muted-foreground">{signedPoints(hand.points)}</span
												>{/if}
											<span
												aria-hidden="true"
												class={cn(
													'min-w-8 text-right font-bold',
													over && (final ? 'text-muted-foreground' : 'text-destructive')
												)}>{score}</span
											>
										</p>
									</div>
									<!-- How close to the cutoff: the paler part was there before this Round. -->
									<div
										class="relative mt-1 h-1.5 overflow-hidden rounded-full bg-muted-foreground/15"
										aria-hidden="true"
									>
										<div
											class={cn(
												'absolute inset-y-0 left-0 rounded-full transition-colors duration-300',
												zone === 'clear' && 'bg-foreground/70',
												zone === 'close' && 'bg-amber-500',
												over && (final ? 'bg-destructive/40' : 'bg-destructive'),
												landed && 'transition-[width,background-color]'
											)}
											style:width="{bar}%"
										></div>
										<!-- The final ranking is about the whole Game, so it doesn't set the Round apart. -->
										{#if !final}<div
												class="absolute inset-y-0 left-0 bg-background/55"
												style:width="{earlier}%"
											></div>{/if}
									</div>
									<!-- Its place is kept until the score lands, so nothing below it moves. -->
									{#if tag}<p
											class={cn(
												'mt-1 text-xs leading-4 font-semibold transition-opacity',
												final
													? 'text-muted-foreground'
													: hand?.outcome === 'crossed'
														? 'text-destructive'
														: 'text-emerald-700 dark:text-emerald-400',
												!landed && 'opacity-0'
											)}
										>
											{tag}
										</p>{/if}
								</div>
							</div>
							<div
								class="overflow-hidden"
								style:height="{open * (cardHeights[seat.id] ?? 0)}px"
								style:opacity={open}
								inert={open < 0.5}
							>
								<!-- Nothing here for a player already out before the last Round. -->
								<div bind:offsetHeight={cardHeights[seat.id]}>
									{#if hand}<div
											class={cn(
												'flex flex-col gap-1 pb-2.5 text-xs text-muted-foreground',
												final ? 'pl-18' : 'pl-10.5'
											)}
										>
											{#if hand.cards.length}<ul class="flex flex-wrap gap-1 tabular-nums">
													{#each hand.cards as card (cardKey(card))}
														{@const points = cardPoints(card, game.rules)}
														<li
															class="rounded border bg-white px-1.5 py-0.5 font-semibold dark:bg-stone-100"
														>
															<span class="sr-only"
																>{scored
																	? m.round_result_card({ card: cardLabel(card), points })
																	: cardLabel(card)}</span
															><span aria-hidden="true"
																><span
																	class={cn(
																		'inline-flex items-center gap-px',
																		suitColor(card.suit)
																	)}>{card.rank}<SuitIcon suit={card.suit} class="size-2.5" /></span
																>{#if scored}&nbsp;<span class="font-normal text-stone-500"
																		>{points}</span
																	>{/if}</span
															>
														</li>
													{/each}
												</ul>
											{:else}<p>{m.round_result_out()}</p>{/if}
											{#if hand.finishBonus}<p class="text-emerald-700 dark:text-emerald-400">
													{m.round_result_finish_bonus({ points: hand.finishBonus })}
												</p>{/if}
											{#if result.multiplier > 1 && hand.cards.length}<p>
													{m.round_result_multiplier({ multiplier: result.multiplier })}
												</p>{/if}
										</div>{/if}
								</div>
							</div>
						</li>
					{/each}
				</ol>
			</div>

			<div
				class="flex flex-col gap-2.5 border-t px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
				bind:offsetHeight={foot}
			>
				{#if decision}
					<!-- Both texts keep their room, so asking to confirm moves nothing either. -->
					<div class="grid">
						{#each [{ asks: false, title: questionOf(game, result), detail: m.round_decision_rule() }, { asks: true, title: m.round_decision_confirm(), detail: m.round_decision_confirm_hint() }] as text (text.asks)}
							<div
								id={text.asks ? confirmId : undefined}
								class={cn(
									'col-start-1 row-start-1 transition-opacity duration-200',
									text.asks !== confirming && 'invisible opacity-0'
								)}
							>
								<p class="leading-5 font-semibold text-balance wrap-anywhere">{text.title}</p>
								<p class="text-sm leading-5 text-muted-foreground">{text.detail}</p>
							</div>
						{/each}
					</div>
				{/if}
				{#if failed}<p role="alert" class="text-sm text-destructive">{m.round_move_error()}</p>{/if}
				{#if decision}
					{#if confirming}
						<div class="flex gap-2">
							<!-- The way back sits where "End the game" was, so a double tap ends nothing. -->
							<Button
								variant="destructive"
								class={cn(action, 'flex-1 px-2')}
								disabled={moving || readOnly}
								onclick={() => onvote(false)}
								>{moving ? m.auth_working() : m.round_decision_confirm_end()}</Button
							>
							<Button
								bind:ref={backButton}
								variant="outline"
								class={cn(action, 'flex-1 px-2')}
								disabled={moving}
								aria-describedby={confirmId}
								onclick={() => ask(false)}>{m.round_cancel_back()}</Button
							>
						</div>
					{:else if canVote}
						<div class="flex gap-2">
							<Button
								class={cn(action, 'flex-1 px-2')}
								disabled={moving || readOnly}
								onclick={() => onvote(true)}
								>{moving ? m.auth_working() : m.round_decision_continue()}</Button
							>
							<Button
								bind:ref={endButton}
								variant="outline"
								class="min-h-12 px-3 short:min-h-11"
								disabled={moving || readOnly}
								onclick={() => ask(true)}>{m.round_decision_end()}</Button
							>
						</div>
					{:else}<p role="status" class={message}>
							<span class="line-clamp-2 wrap-anywhere">{m.round_waiting({ name: waitingFor })}</span
							>
						</p>{/if}
				{:else if game.status !== 'active'}
					<Button variant="outline" class={cn(action, 'w-full')} href={back}
						>{m.games_back()}</Button
					>
				{:else if game.isHost}
					<Button class={cn(action, 'w-full')} disabled={moving || readOnly} onclick={onnext}
						>{moving ? m.auth_working() : m.round_next()}</Button
					>
				{:else}<p role="status" class={cn(message, 'text-balance text-muted-foreground')}>
						{m.round_next_waiting()}
					</p>{/if}
			</div>
		</section>
	</div>
</div>

<style>
	.glow {
		opacity: 0.6;
		animation: glow 4s ease-in-out infinite alternate;
	}
	@keyframes glow {
		from {
			opacity: 0.35;
			transform: scaleX(0.92);
		}
		to {
			opacity: 0.75;
		}
	}
	.burst {
		opacity: 0;
		animation: burst 1s 0.25s cubic-bezier(0.15, 0.7, 0.3, 1);
	}
	@keyframes burst {
		0% {
			opacity: 0;
			transform: rotate(var(--angle)) translateX(8px) scale(0.4);
		}
		30% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: rotate(var(--angle)) translateX(var(--far)) scale(1.1);
		}
	}
	.pop {
		animation: pop 0.4s backwards cubic-bezier(0.3, 1.6, 0.5, 1);
	}
	@keyframes pop {
		0% {
			opacity: 0;
			transform: scale(0.5);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.glow,
		.burst,
		.pop {
			animation: none;
		}
	}
</style>
