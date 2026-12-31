<script lang="ts">
	// The vote on whether a Game continues without the players who crossed the Score cutoff. Everyone
	// at the table sees the question; the ones who still have to vote get the buttons.
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import * as m from '#lib/paraglide/messages.js';
	import { list, seatOf, type Game, type Result, type Round } from '#lib/round/copy.js';
	import { questionOf } from '#lib/round/result.js';

	let {
		game,
		result,
		decision,
		moving,
		readOnly,
		onvote
	}: {
		game: Game;
		result: Result;
		decision: NonNullable<Round['decision']>;
		/** A vote is on its way. */
		moving: boolean;
		readOnly: boolean;
		onvote: (choice: boolean) => void;
	} = $props();

	const undecided = $derived(decision.remaining.filter((id) => !decision.votes.includes(id)));
	const canVote = $derived(undecided.includes(game.viewerSeatId));
	const waitingFor = $derived(list(undecided.map((id) => seatOf(game, id).username)));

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
	// Equal halves, so "End the game" and the way back trade the same place: a double tap on either
	// never reaches a button that votes.
	const half = 'min-h-12 min-w-0 flex-1 px-1 short:min-h-11';
</script>

{#snippet text(title: string, detail: string, shown: boolean, id?: string)}
	<div
		{id}
		class={cn(
			'col-start-1 row-start-1 transition-opacity duration-200',
			!shown && 'invisible opacity-0'
		)}
	>
		<p class="leading-5 font-semibold text-balance wrap-anywhere">{title}</p>
		<p class="text-sm leading-5 text-muted-foreground">{detail}</p>
	</div>
{/snippet}

<!-- Both texts keep their room, so asking to confirm moves nothing. -->
<div class="grid">
	{@render text(questionOf(game, result), m.round_decision_rule(), !confirming)}
	{@render text(m.round_decision_confirm(), m.round_decision_confirm_hint(), confirming, confirmId)}
</div>
<div>
	{#if confirming}
		<div class="flex gap-2">
			<Button
				variant="destructive"
				class={cn(half, 'text-base')}
				disabled={moving || readOnly}
				onclick={() => onvote(false)}
				>{moving ? m.auth_working() : m.round_decision_confirm_end()}</Button
			>
			<Button
				bind:ref={backButton}
				variant="outline"
				class={half}
				disabled={moving}
				aria-describedby={confirmId}
				onclick={() => ask(false)}>{m.round_cancel_back()}</Button
			>
		</div>
	{:else if canVote}
		<div class="flex gap-2">
			<Button
				class={cn(half, 'text-base')}
				disabled={moving || readOnly}
				onclick={() => onvote(true)}
				>{moving ? m.auth_working() : m.round_decision_continue()}</Button
			>
			<Button
				bind:ref={endButton}
				variant="outline"
				class={half}
				disabled={moving || readOnly}
				onclick={() => ask(true)}>{m.round_decision_end()}</Button
			>
		</div>
	{/if}
	<!-- Always there, so screen readers announce the message when it comes. -->
	<div role="status">
		{#if !canVote}
			<!-- As tall as the buttons it stands in for, so voting moves nothing. -->
			<p
				class="flex h-12 items-center justify-center rounded-2xl bg-muted px-3 text-center text-sm leading-5 short:h-11"
			>
				<span class="line-clamp-2 wrap-anywhere">{m.round_waiting({ name: waitingFor })}</span>
			</p>
		{/if}
	</div>
</div>
