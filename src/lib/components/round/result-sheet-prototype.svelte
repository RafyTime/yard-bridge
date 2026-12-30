<script lang="ts">
	// PROTOTYPE (#110), throwaway: the Round's result in the hand's sheet, in place of the winner card
	// and the Breakdown drawer. Lowest names the winner, compact adds the standings, and expanded adds
	// everyone's cards. What comes next stays pinned below at every height. A finished Game keeps the
	// sheet and turns the standings into the final ranking.
	import { untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { page } from '$app/state';
	import { cubicOut } from 'svelte/easing';
	import { Tween } from 'svelte/motion';
	import type { TransitionConfig } from 'svelte/transition';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowUp01Icon, ChampionIcon, Tick02Icon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { tableColumns } from '#lib/media.js';
	import { cn } from '#lib/utils.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cardKey } from '../../../convex/cards';
	import { cardPoints } from '../../../convex/roundScoring';
	import {
		cardLabel,
		seatOf,
		signedPoints,
		winnerOf,
		type Game,
		type Round,
		type Seat,
		type SeatId,
		type Status
	} from '../../round/copy';
	import { positionOf, startDrag, type Level } from '../../round/hand-sheet';
	import { reflow, still, swap } from '../../round/motion';
	import SuitIcon, { suitColor, suitTint } from './suit-icon.svelte';
	import type { Look, Opens } from './vote-panel-prototype.svelte';

	let {
		game,
		table,
		result,
		line,
		from,
		look,
		opens,
		onvote,
		onnext,
		onreserve,
		onposition
	}: {
		game: Game;
		table: Round;
		result: NonNullable<Round['result']>;
		line: Status;
		/** The hand sheet's last height, so this one rises from where it stood. */
		from: number;
		look: Look;
		opens: Opens;
		onvote: (choice: boolean) => void;
		onnext: () => void;
		/** Told the compact height, so the table behind holds still as the sheet moves. */
		onreserve: (height: number) => void;
		/** Told how far the sheet is up, from 0 at its lowest, so the table can dim behind it. */
		onposition: (position: number) => void;
	} = $props();

	const cutoff = $derived(game.rules.scoreCutoff);
	const winner = $derived(winnerOf(result));
	const winnerSeat = $derived(winner && seatOf(game, winner));
	const decision = $derived(table.decision);
	const crossed = $derived(result.hands.filter((hand) => hand.outcome === 'crossed'));
	const viewerLeaves = $derived(crossed.some((hand) => hand.seatId === game.viewerSeatId));
	const decides = $derived(!!decision?.remaining.includes(game.viewerSeatId));
	const voted = $derived(!!decision?.votes.includes(game.viewerSeatId));
	const canVote = $derived(decides && !voted);
	const final = $derived(game.status === 'finished');
	type Hand = (typeof result.hands)[number];
	type Entry = { seat: Seat; hand?: Hand };
	// Lowest score leads; whoever crossed the cutoff comes last. The final ranking has every Seat,
	// with removed ones unranked at the end.
	const standings = $derived.by((): Entry[] => {
		if (final)
			return game.seats
				.map((seat) => ({ seat, hand: result.hands.find((hand) => hand.seatId === seat.id) }))
				.toSorted((a, b) => (a.seat.rank ?? Infinity) - (b.seat.rank ?? Infinity));
		return result.hands
			.toSorted(
				(a, b) =>
					Number(a.outcome === 'crossed') - Number(b.outcome === 'crossed') || a.score - b.score
			)
			.map((hand) => ({ seat: seatOf(game, hand.seatId), hand }));
	});
	const champions = $derived(game.seats.filter((seat) => seat.rank === 1));
	/** Who the headline celebrates; nobody when players share the win. */
	const star = $derived(final ? (champions.length === 1 ? champions[0] : undefined) : winnerSeat);
	const own = $derived(star?.id === game.viewerSeatId);
	const forfeit = $derived(final && table.recentMoves[0]?.event.kind === 'remove');
	const list = (ids: readonly SeatId[]) =>
		new Intl.ListFormat(getLocale()).format(ids.map((id) => seatOf(game, id).username));
	const waitingFor = $derived(
		decision ? list(decision.remaining.filter((id) => !decision.votes.includes(id))) : ''
	);
	const names = $derived(list(crossed.map((hand) => hand.seatId)));
	const many = $derived(crossed.length > 1);

	// Draft copy, kept out of messages/ until a version wins.
	const copy = $derived(
		{
			en: {
				question: viewerLeaves
					? 'Will the others play on without you?'
					: `Continue without ${names}?`,
				rule: 'If anyone says no, the game ends.',
				over: `Over ${cutoff}`,
				reset: `Exactly ${cutoff} · back to 0`,
				waiting: `Waiting for ${waitingFor}`,
				voted: 'You voted to continue',
				sure: 'End the game for everyone?',
				final: 'This can’t be undone.',
				end: 'Yes, end it',
				cards: 'Show everyone’s cards',
				scores: 'Show scores',
				won: own
					? 'You win the game!'
					: star
						? `${star.username} wins the game`
						: `${list(champions.map((seat) => seat.id))} share the win`,
				out: (round: number) => `Out in round ${round}`
			},
			uk: {
				question: viewerLeaves
					? 'Ви вибуваєте. Чи гратимуть інші далі?'
					: `${names} ${many ? 'вибувають' : 'вибуває'}. Граємо далі?`,
				rule: 'Якщо хтось проти, гра завершиться.',
				over: `Понад ${cutoff}`,
				reset: `Рівно ${cutoff} · знову 0`,
				waiting: `Чекаємо: ${waitingFor}`,
				voted: 'Ви за продовження',
				sure: 'Завершити гру для всіх?',
				final: 'Це не можна скасувати.',
				end: 'Так, завершити',
				cards: 'Показати карти всіх гравців',
				scores: 'Показати рахунок',
				won: own
					? 'Ви виграли гру!'
					: star
						? `${star.username} виграє гру`
						: `Спільна перемога: ${list(champions.map((seat) => seat.id))}`,
				out: (round: number) => `Вибув(-ла) у раунді ${round}`
			},
			es: {
				question: viewerLeaves ? '¿Seguirán los demás sin ti?' : `¿Seguir sin ${names}?`,
				rule: 'Si alguien dice que no, la partida termina.',
				over: `Más de ${cutoff}`,
				reset: `${cutoff} exactos · vuelve a 0`,
				waiting: `Esperando a ${waitingFor}`,
				voted: 'Votaste por continuar',
				sure: '¿Terminar la partida para todos?',
				final: 'No se puede deshacer.',
				end: 'Sí, terminar',
				cards: 'Mostrar las cartas de todos',
				scores: 'Mostrar la puntuación',
				won: own
					? '¡Ganaste la partida!'
					: star
						? `${star.username} gana la partida`
						: `Victoria compartida: ${list(champions.map((seat) => seat.id))}`,
				out: (round: number) => `Fuera en la ronda ${round}`
			}
		}[getLocale()]
	);

	// Scores count up and bars grow together, once the sheet has risen.
	const count = new Tween(still() ? 1 : 0, { duration: 900, delay: 300, easing: cubicOut });
	void count.set(1);
	function progress({ seat, hand }: Entry) {
		const score = hand?.score ?? seat.score;
		const points = hand?.points ?? 0;
		const before = (hand?.outcome === 'reset' ? cutoff : score) - points;
		const now = count.current === 1 ? score : Math.round(before + points * count.current);
		const share = (score: number) => `${Math.min(100, Math.max(0, (score / cutoff) * 100))}%`;
		return {
			now,
			over: now > cutoff,
			close: now >= cutoff * 0.75,
			bar: share(now),
			// The final ranking is about the whole Game, so its bars don't set this Round apart.
			old: final ? '0%' : share(Math.min(before, now))
		};
	}

	let confirming = $state(false);

	// The sheet's three heights, measured from its parts.
	const sheet = $derived(!tableColumns.current);
	// The final ranking always opens in full.
	let level = $state<Level>(untrack(() => (opens === 'winner' && !final ? 'lowest' : 'compact')));
	const position = new Tween(
		untrack(() => positionOf(level)),
		{ duration: 220, easing: cubicOut }
	);
	const at = $derived(sheet ? position.current : 2);
	const open = $derived(Math.max(0, at - 1));
	const shown = $derived(Math.min(1, at));
	let stage = $state(0);
	let head = $state(0);
	let foot = $state(0);
	const details = $state<Record<string, number>>({});
	const row = 44;
	const rows = $derived(standings.length * row + 8);
	const detail = $derived(standings.reduce((sum, { seat }) => sum + (details[seat.id] ?? 0), 0));
	const room = $derived(Math.max(row, stage - head - foot - 1));
	const compact = $derived(Math.min(room, rows));
	const expanded = $derived(Math.min(room, rows + detail));
	const scores = $derived(compact + (expanded - compact) * open);
	$effect(() => onreserve(head + compact + foot));
	$effect(() => onposition(at));
	$effect(() => {
		if (final)
			untrack(() => {
				confirming = false;
				if (level === 'lowest') settle('compact');
			});
	});
	function settle(next: Level) {
		level = next;
		void position.set(positionOf(next), still() ? { duration: 0 } : undefined);
	}
	const toggle = () => settle(level === 'compact' ? 'expanded' : 'compact');

	let press: { id: number; y: number; at: number } | null = null;
	let drag: ReturnType<typeof startDrag> | null = null;
	let dragged = false;
	function down(event: PointerEvent) {
		if (!sheet || drag || !event.isPrimary || event.button) return;
		press = { id: event.pointerId, y: event.clientY, at: event.timeStamp };
		dragged = false;
	}
	function move(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (press?.id !== event.pointerId) return;
		if (!drag) {
			// Smaller movements are still a tap, so the pointer is captured only from here.
			if (Math.abs(event.clientY - press.y) < 6) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			drag = startDrag({
				level,
				position: position.current,
				heights: {
					lowest: 0,
					compact,
					expanded: Math.max(expanded, compact + 1)
				},
				...press
			});
			dragged = true;
		}
		void position.set(drag.move(event.clientY, event.timeStamp), { duration: 0 });
	}
	function up(event: PointerEvent) {
		if (press?.id !== event.pointerId) return;
		press = null;
		if (!drag) return;
		settle(event.type === 'pointercancel' ? drag.cancel() : drag.release(event.timeStamp));
		drag = null;
	}
	function tap() {
		// A drag ends in a click too.
		if (dragged) return void (dragged = false);
		if (sheet) toggle();
	}

	/** Starts with its top edge where the hand sheet's was. */
	function rise(node: Element): TransitionConfig {
		if (still()) return { duration: 0 };
		const gap = Math.max(0, node.getBoundingClientRect().height - from);
		return {
			duration: 320,
			easing: cubicOut,
			css: (_t, u) => `transform: translateY(${gap * u}px)`
		};
	}
	const burst = (['hearts', 'clubs', 'diamonds', 'spades'] as const).flatMap((suit, index) =>
		[0, 1].map((turn) => ({
			suit,
			angle: index * 45 + turn * 180 + 22,
			far: 34 + ((index + turn) % 3) * 9
		}))
	);
</script>

<div
	class="pointer-events-none absolute inset-0 z-10 mx-auto flex max-w-xl items-end lg:bottom-4"
	bind:clientHeight={stage}
>
	<div class="relative w-full" in:rise>
		{#if look === 'glow' || look === 'suits'}<div
				class={cn(
					'glow absolute inset-x-2 -top-3 h-14 rounded-[50%] blur-xl transition-colors duration-700',
					final ? 'bg-amber-300' : 'bg-emerald-400'
				)}
				aria-hidden="true"
			></div>{/if}
		<section
			data-result-sheet
			class={cn(
				'pointer-events-auto relative w-full overflow-hidden rounded-t-3xl border-t bg-background lg:rounded-3xl lg:border',
				look === 'off'
					? 'shadow-[0_-8px_30px_rgba(0,0,0,0.08)]'
					: 'shadow-[0_-10px_40px_rgba(0,0,0,0.25)]'
			)}
			aria-label={final ? m.game_over_title() : m.round_breakdown_title({ number: table.number })}
		>
			<!-- The whole header drags and taps; the arrow does the same for keyboards and screen readers. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class={cn('px-4 pb-2 select-none', sheet ? 'cursor-grab touch-none' : 'pt-4')}
				bind:offsetHeight={head}
				onpointerdown={down}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
				onclick={tap}
			>
				{#if sheet}<div class="grid h-5 place-items-center" aria-hidden="true">
						<span class="h-1 w-10 rounded-full bg-muted-foreground/40"></span>
					</div>{/if}
				<div class="flex min-h-11 items-center gap-3">
					{#if star}
						{#key final}<div class="relative shrink-0">
								{#if own || final}
									<div class="absolute inset-0 grid place-items-center" aria-hidden="true">
										{#each burst as { suit, angle, far } (angle)}<span
												class={cn('burst absolute', suitTint(suit))}
												style:--angle="{angle}deg"
												style:--far="{far}px"><SuitIcon {suit} class="size-3" /></span
											>{/each}
									</div>
								{/if}
								<div
									class={cn(
										'crowned relative rounded-full bg-background p-0.5 ring-[3px]',
										final ? 'ring-amber-400' : 'ring-emerald-500'
									)}
								>
									<PlayerAvatar
										username={star.username}
										avatar={star.avatar}
										class={final ? 'size-11' : 'size-9'}
									/>
									<span
										class="absolute -top-2.5 -right-1.5 grid size-5 rotate-12 place-items-center rounded-full bg-background text-amber-500 shadow-sm"
										><HugeiconsIcon icon={ChampionIcon} size={14} aria-hidden="true" /></span
									>
								</div>
							</div>{/key}
					{/if}
					<div class="grid min-w-0 flex-1" role="status">
						{#key final}<div class="col-start-1 row-start-1 min-w-0 self-center" in:swap out:swap>
								<p class="line-clamp-2 leading-5 font-semibold text-balance wrap-anywhere">
									{#if final}{copy.won}{:else if !winnerSeat}{line.title}{:else if winnerSeat.id === game.viewerSeatId}{m.round_wins_you(
											{ number: table.number }
										)}{:else}{m.round_wins({
											name: winnerSeat.username,
											number: table.number
										})}{/if}
								</p>
								<p class="truncate text-sm leading-5 text-muted-foreground">
									{#if forfeit && star}{m.game_over_forfeit({
											name: star.username
										})}{:else if final}{m.game_over_title()}{:else}{winnerSeat
											? line.title
											: line.detail}{/if}
								</p>
							</div>{/key}
					</div>
					{#if sheet}<button
							type="button"
							class="-mr-2 grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring"
							aria-label={level === 'lowest' ? copy.scores : copy.cards}
							aria-expanded={level === 'expanded'}
							onclick={(event) => {
								event.stopPropagation();
								if (dragged) return void (dragged = false);
								toggle();
							}}
							><span
								class="grid size-8 place-items-center rounded-full bg-muted transition-transform duration-200"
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
				style:height="{shown * scores}px"
				style:opacity={shown}
				inert={shown < 0.5}
			>
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
				<ol
					class="overflow-y-auto overscroll-contain px-2 pb-2"
					style:height="{scores}px"
					aria-label={final ? m.game_over_title() : m.round_breakdown()}
					onclick={() => sheet && toggle()}
				>
					{#each standings as entry (entry.seat.id)}
						{@const { seat, hand } = entry}
						{@const { now, over, close, bar, old } = progress(entry)}
						{@const landed = count.current === 1}
						{@const mine = seat.id === game.viewerSeatId}
						{@const votes = decision?.remaining.includes(seat.id)}
						{@const out = seat.eliminatedInRound ?? seat.removedInRound}
						<li
							class={cn('rounded-xl px-2', mine && 'bg-muted/60')}
							animate:flip={{ duration: reflow }}
						>
							<div class="flex items-center gap-2.5" style:height="{row}px">
								{#if final}<span
										class={cn(
											'pop -mr-0.5 grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums',
											seat.rank === 1 ? 'bg-amber-400 text-stone-950' : 'text-muted-foreground'
										)}>{seat.rank ?? '–'}</span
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
									{#if votes}
										{@const agreed = decision?.votes.includes(seat.id)}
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
												aria-hidden="true"
											></span>{/if}
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<div class="flex items-baseline gap-2 leading-5">
										<p class="min-w-0 truncate text-sm font-semibold">
											{mine ? m.invite_you() : seat.username}
										</p>
										{#if final && out !== null}<span class="shrink-0 text-xs text-muted-foreground"
												>{seat.removedInRound === null
													? copy.out(out)
													: m.round_removed_seat()}</span
											>{:else if hand?.outcome && landed}<span
												class={cn(
													'pop shrink-0 text-xs font-semibold',
													over
														? final
															? 'text-muted-foreground'
															: 'text-destructive'
														: 'text-emerald-700 dark:text-emerald-400'
												)}>{over ? copy.over : copy.reset}</span
											>{/if}
										<p class="ml-auto flex shrink-0 items-baseline gap-2 tabular-nums">
											<span class="sr-only"
												>{m.round_result_points({
													points: hand?.points ?? 0,
													score: hand?.score ?? seat.score
												})}</span
											>
											{#if hand && !final}<span
													aria-hidden="true"
													class="text-xs text-muted-foreground">{signedPoints(hand.points)}</span
												>{/if}
											<span
												aria-hidden="true"
												class={cn(
													'w-8 text-right font-bold',
													over && (final ? 'text-muted-foreground' : 'text-destructive')
												)}>{now}</span
											>
										</p>
									</div>
									<!-- How close to the cutoff: the faded part was there before this Round. -->
									<div
										class="relative mt-1 h-1.5 overflow-hidden rounded-full bg-muted-foreground/15"
										aria-hidden="true"
									>
										<div
											class={cn(
												'absolute inset-y-0 left-0 rounded-full transition-colors duration-300',
												over
													? final
														? 'bg-destructive/40'
														: 'bg-destructive'
													: close
														? 'bg-amber-500'
														: 'bg-foreground/70',
												landed && 'transition-[width,background-color]'
											)}
											style:width={bar}
										></div>
										<div class="absolute inset-y-0 left-0 bg-background/55" style:width={old}></div>
									</div>
								</div>
							</div>
							<div
								class="overflow-hidden"
								style:height="{open * (details[seat.id] ?? 0)}px"
								style:opacity={open}
								aria-hidden={open < 0.5}
							>
								<div
									class={cn('pb-2.5', final ? 'pl-18' : 'pl-10.5')}
									bind:offsetHeight={details[seat.id]}
								>
									{#if !hand}<!-- Out before the last Round, so no cards to show. -->
									{:else if hand.cards.length}<ul class="flex flex-wrap gap-1 text-xs tabular-nums">
											{#each hand.cards as card (cardKey(card))}<li
													class="rounded border bg-white px-1.5 py-0.5 font-semibold dark:bg-stone-100"
												>
													<span class="sr-only"
														>{m.round_result_card({
															card: cardLabel(card),
															points: cardPoints(card, game.rules)
														})}</span
													><span aria-hidden="true"
														><span
															class={cn('inline-flex items-center gap-px', suitColor(card.suit))}
															>{card.rank}<SuitIcon suit={card.suit} class="size-2.5" /></span
														>
														<span class="font-normal text-stone-500"
															>{cardPoints(card, game.rules)}</span
														></span
													>
												</li>{/each}
										</ul>
									{:else}<p class="text-xs text-muted-foreground">{m.round_result_out()}</p>{/if}
									{#if hand?.finishBonus}<p
											class="mt-1 text-xs text-emerald-700 dark:text-emerald-400"
										>
											{m.round_result_finish_bonus({ points: hand.finishBonus })}
										</p>{/if}
									{#if result.multiplier > 1 && hand?.cards.length}<p
											class="mt-1 text-xs text-muted-foreground"
										>
											{m.round_result_multiplier({ multiplier: result.multiplier })}
										</p>{/if}
								</div>
							</div>
						</li>
					{/each}
				</ol>
			</div>

			<div
				class={cn(
					'border-t px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-colors',
					shown < 0.5 ? 'border-transparent pt-0.5' : 'pt-2.5'
				)}
				bind:offsetHeight={foot}
			>
				{#if decision}
					<div class="mb-2.5 grid min-h-10">
						{#key confirming}<div class="col-start-1 row-start-1" in:swap out:swap>
								<p class="leading-5 font-semibold text-balance wrap-anywhere">
									{confirming ? copy.sure : copy.question}
								</p>
								<p class="text-sm leading-5 text-muted-foreground">
									{confirming ? copy.final : copy.rule}
								</p>
							</div>{/key}
					</div>
					{#if canVote}
						<div class="flex gap-2">
							{#if confirming}
								<Button
									variant="outline"
									class="min-h-12 flex-1 text-base short:min-h-11"
									onclick={() => (confirming = false)}>{m.round_cancel_back()}</Button
								>
								<Button
									variant="destructive"
									class="min-h-12 flex-1 text-base short:min-h-11"
									onclick={() => onvote(false)}>{copy.end}</Button
								>
							{:else}
								<Button
									class="min-h-12 flex-1 text-base short:min-h-11"
									onclick={() => onvote(true)}>{m.round_decision_continue()}</Button
								>
								<Button
									variant="outline"
									class="min-h-12 short:min-h-11"
									onclick={() => (confirming = true)}>{m.round_decision_end()}</Button
								>
							{/if}
						</div>
					{:else}
						<!-- As tall as the buttons it replaces, so voting moves nothing. -->
						<p
							role="status"
							class="flex min-h-12 items-center justify-center gap-x-2 rounded-2xl bg-muted px-3 text-center text-sm short:min-h-11"
						>
							<span class="wrap-anywhere"
								>{#if voted}<span class="font-semibold">{copy.voted}</span
									>&nbsp;·&#32;{/if}{copy.waiting}</span
							>
						</p>
					{/if}
				{:else if final}
					<Button
						variant="outline"
						class="min-h-12 w-full text-base short:min-h-11"
						href={page.url.pathname}>{m.games_back()}</Button
					>
				{:else if game.isHost}
					<Button class="min-h-12 w-full text-base short:min-h-11" onclick={onnext}
						>{m.round_next()}</Button
					>
				{:else}
					<p
						role="status"
						class="flex min-h-12 items-center justify-center rounded-2xl bg-muted px-3 text-center text-sm text-balance text-muted-foreground short:min-h-11"
					>
						{m.round_next_waiting()}
					</p>
				{/if}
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
	.crowned {
		animation: pop 0.45s 0.15s backwards cubic-bezier(0.3, 1.6, 0.5, 1);
	}
	.pop {
		animation: pop 0.3s backwards cubic-bezier(0.3, 1.6, 0.5, 1);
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
		.crowned,
		.pop {
			animation: none;
		}
	}
</style>
