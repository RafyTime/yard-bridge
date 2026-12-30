<script lang="ts" module>
	import type { Snippet } from 'svelte';
	import type { Game, Round } from '../../round/copy';

	// PROTOTYPE (#110), throwaway: the vote to continue, in four versions besides today's.
	export const panels = {
		today: 'Now',
		breakdown: '1 · Breakdown under the vote',
		short: '2 · Shorter explanation',
		both: '3 · Both, Breakdown beside points',
		named: '4 · Both, naming who leaves',
		sheet: '5 · Result in the sheet'
	} as const;
	export type Panel = keyof typeof panels;
	/** How the sheet stands out from a table that is done, and which height it opens at. */
	export type Look = 'glow' | 'suits' | 'dim' | 'off';
	export type Opens = 'scores' | 'winner';
	export type VoteMock = {
		table: Round;
		panel: Panel;
		look: Look;
		opens: Opens;
		bar: Snippet;
		onvote: (choice: boolean) => void;
		onnext: () => void;
	};
</script>

<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as m from '#lib/paraglide/messages.js';
	import { seatOf, signedPoints } from '../../round/copy';

	let {
		game,
		result,
		decision,
		panel,
		onvote,
		onbreakdown
	}: {
		game: Game;
		result: NonNullable<Round['result']>;
		decision: NonNullable<Round['decision']>;
		panel: Exclude<Panel, 'today' | 'sheet'>;
		onvote: (choice: boolean) => void;
		onbreakdown: () => void;
	} = $props();

	const own = $derived(result.hands.find((hand) => hand.seatId === game.viewerSeatId));
	const voted = $derived(decision.votes.includes(game.viewerSeatId));
	const decides = $derived(decision.remaining.includes(game.viewerSeatId));
	const leaving = $derived(result.hands.filter((hand) => hand.outcome === 'crossed'));
	const viewerLeaves = $derived(leaving.some((hand) => hand.seatId === game.viewerSeatId));
	const names = $derived(
		new Intl.ListFormat(getLocale()).format(
			leaving.map((hand) => seatOf(game, hand.seatId).username)
		)
	);

	// Draft copy, kept out of messages/ until a version wins.
	const copy = $derived(
		{
			en: {
				unanimous: 'All remaining players must agree.',
				agree: 'Everyone else must agree.',
				out: viewerLeaves && leaving.length === 1 ? 'You’re out.' : `Out: ${names}.`,
				voted: 'You voted to continue.'
			},
			uk: {
				unanimous: 'Мають погодитися всі інші гравці.',
				agree: 'Решта має погодитися.',
				out:
					viewerLeaves && leaving.length === 1
						? 'Ви вибуваєте.'
						: `${leaving.length > 1 ? 'Вибувають' : 'Вибуває'}: ${names}.`,
				voted: 'Ви проголосували за продовження.'
			},
			es: {
				unanimous: 'Deben aceptar todos los demás jugadores.',
				agree: 'Los demás deben aceptar.',
				out: viewerLeaves && leaving.length === 1 ? 'Quedas fuera.' : `Fuera: ${names}.`,
				voted: 'Votaste por continuar.'
			}
		}[getLocale()]
	);
</script>

{#snippet breakdown(className: string)}
	<Button
		variant="outline"
		class={className}
		aria-haspopup="dialog"
		data-panel-breakdown
		onclick={onbreakdown}>{m.round_breakdown()}</Button
	>
{/snippet}

{#snippet centredPoints()}
	{#if own}<p class="flex flex-col items-center">
			<span class="sr-only">{m.round_result_points({ points: own.points, score: own.score })}</span
			><span aria-hidden="true" class="text-4xl font-bold tabular-nums"
				>{signedPoints(own.points)}</span
			><span aria-hidden="true" class="text-sm text-muted-foreground tabular-nums"
				>{m.round_result_score({ score: own.score })}</span
			>
		</p>{/if}
{/snippet}

{#snippet pointsBesideBreakdown()}
	<!-- A player already out of the Game has no points, so the Breakdown takes the row. -->
	<div class="flex w-full items-center gap-3">
		{#if own}<p class="flex min-w-0 flex-1 flex-col text-left">
				<span class="sr-only"
					>{m.round_result_points({ points: own.points, score: own.score })}</span
				><span aria-hidden="true" class="text-3xl leading-8 font-bold tabular-nums"
					>{signedPoints(own.points)}</span
				><span aria-hidden="true" class="text-xs text-muted-foreground tabular-nums"
					>{m.round_result_score({ score: own.score })}</span
				>
			</p>{/if}
		{@render breakdown(own ? 'min-h-11' : 'min-h-11 flex-1')}
	</div>
{/snippet}

{#snippet voteButtons()}
	<div class="flex w-full gap-2">
		<Button class="min-h-12 flex-1 text-base short:min-h-11" onclick={() => onvote(true)}
			>{m.round_decision_continue()}</Button
		>
		<Button variant="outline" class="min-h-12 short:min-h-11" onclick={() => onvote(false)}
			>{m.round_decision_end()}</Button
		>
	</div>
{/snippet}

{#snippet waiting()}
	<p role="status" class="text-sm">
		{m.round_decision_waiting({ voted: decision.votes.length, total: decision.remaining.length })}
	</p>
{/snippet}

{#snippet voteOrState()}
	{#if voted}<p class="text-sm">{m.round_decision_voted()}</p>
	{:else if decides}{@render voteButtons()}
	{:else}<p class="text-sm">{m.round_decision_others()}</p>{/if}
{/snippet}

{#if panel === 'breakdown'}
	<!-- Today's panel, with one more row. -->
	<div class="flex flex-col items-center gap-3 text-center">
		{@render centredPoints()}
		<div class="flex w-full flex-col items-center gap-2">
			<p class="font-semibold">{m.round_decision_title()}</p>
			<p class="text-sm">{m.round_decision_prompt()}</p>
			{@render waiting()}
			{@render voteOrState()}
			{@render breakdown('min-h-11 w-full')}
		</div>
	</div>
{:else if panel === 'short'}
	<!-- Today's panel, with one line in place of the explanation. -->
	<div class="flex flex-col items-center gap-3 text-center">
		{@render centredPoints()}
		<div class="flex w-full flex-col items-center gap-2">
			<p class="font-semibold">{m.round_decision_title()}</p>
			<p class="text-sm">{copy.unanimous}</p>
			{@render waiting()}
			{@render voteOrState()}
		</div>
	</div>
{:else if panel === 'both'}
	<div class="flex flex-col items-center gap-3 text-center">
		{@render pointsBesideBreakdown()}
		<div class="flex w-full flex-col items-center gap-2">
			<p class="font-semibold">{m.round_decision_title()}</p>
			<p class="text-sm">{copy.unanimous}</p>
			{@render waiting()}
			{@render voteOrState()}
		</div>
	</div>
{:else}
	<!-- Left-aligned: the count sits beside the question, and one line says who leaves. -->
	<div class="flex flex-col gap-3">
		{@render pointsBesideBreakdown()}
		<div class="flex flex-col gap-1">
			<div class="flex items-center justify-between gap-3">
				<p class="font-semibold">{m.round_decision_title()}</p>
				<p role="status" class="rounded-full bg-muted px-2.5 py-0.5 text-sm tabular-nums">
					<span class="sr-only"
						>{m.round_decision_waiting({
							voted: decision.votes.length,
							total: decision.remaining.length
						})}</span
					><span aria-hidden="true">✓ {decision.votes.length}/{decision.remaining.length}</span>
				</p>
			</div>
			<p class="text-sm wrap-anywhere">
				<span class="font-semibold">{copy.out}</span>
				{copy.agree}
			</p>
			{#if voted}<p class="text-sm text-muted-foreground">{copy.voted}</p>{/if}
		</div>
		{#if decides && !voted}{@render voteButtons()}{/if}
	</div>
{/if}
