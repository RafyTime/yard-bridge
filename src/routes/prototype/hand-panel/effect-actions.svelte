<script lang="ts">
	// PROTOTYPE (#107): what you can do about a Pending effect while holding several Aces. Today's
	// stacked buttons and three rows that stay one button tall, whatever the number of Aces.
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowLeft01Icon } from '@hugeicons/core-free-icons';
	import { Button } from '#lib/components/ui/button/index.js';
	import SuitIcon, { suitTint } from '#lib/components/round/suit-icon.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { cardLabel, type Round } from '#lib/round/copy.js';
	import { appear } from '#lib/round/motion.js';
	import { cardKey, type Card } from '../../../convex/cards';
	import type { Command } from './mock-round.svelte';
	import type { Settings } from './settings.svelte';

	let {
		table,
		effect,
		actions,
		picked,
		onclear,
		onmove
	}: {
		table: Round;
		effect: NonNullable<Round['effect']>;
		actions: Settings['actions'];
		/** The Ace chosen in the hand, for `pick`. */
		picked: Card | undefined;
		onclear: () => void;
		onmove: (command: Command) => void;
	} = $props();

	// Not in the message files yet: only the winner's copy needs translating properly.
	const copy = {
		en: { accept: 'Accept', use: 'Use an Ace', back: 'Back' },
		es: { accept: 'Aceptar', use: 'Usar un as', back: 'Volver' },
		uk: { accept: 'Прийняти', use: 'Зіграти туза', back: 'Назад' }
	}[getLocale()];
	const aces = $derived(table.cancelWith);
	const long = $derived(
		effect.drawCount
			? m.round_effect_accept({ cards: m.round_cards_taken({ count: effect.drawCount }) })
			: m.round_effect_accept_miss()
	);
	let asking = $state(false);
	const accept = () => onmove({ kind: 'accept' });
	const cancel = (card: Card) => onmove({ kind: 'cancel', card });
	const tall = 'min-h-12 text-base short:min-h-11';
</script>

{#snippet aceButton(ace: Card, className: string)}
	<Button
		variant="outline"
		class="{tall} gap-1 px-2 {className}"
		aria-label={m.round_cancel_with({ card: cardLabel(ace) })}
		onclick={() => cancel(ace)}
		><span class={suitTint(ace.suit)}>{ace.rank}</span><SuitIcon
			suit={ace.suit}
			class="size-4 {suitTint(ace.suit)}"
		/></Button
	>
{/snippet}

{#if actions === 'stacked' || !aces.length}
	<div class="flex flex-wrap gap-2">
		<Button class="{tall} flex-1" onclick={accept}>{long}</Button>
		{#each aces as ace (cardKey(ace))}<Button
				variant="outline"
				class="{tall} flex-1"
				onclick={() => cancel(ace)}>{m.round_cancel_with({ card: cardLabel(ace) })}</Button
			>{/each}
	</div>
{:else if actions === 'pick'}
	<!-- Like any other card: choose it in the hand, then confirm with the main button. -->
	{#if picked}
		<div class="flex gap-2">
			<Button
				class="{tall} min-w-0 flex-1 gap-1 px-2"
				aria-label={m.round_cancel_with({ card: cardLabel(picked) })}
				onclick={() => cancel(picked)}
				>{m.round_cancel_with({ card: picked.rank })}<SuitIcon
					suit={picked.suit}
					class="size-4"
				/></Button
			>
			<Button variant="ghost" class="{tall} px-3" onclick={onclear}>{copy.back}</Button>
		</div>
	{:else}<Button class={tall} onclick={accept}>{long}</Button>{/if}
{:else if actions === 'ask'}
	<div class="grid">
		{#if asking}
			<div class="col-start-1 row-start-1 flex gap-2" transition:appear>
				<Button
					variant="ghost"
					class="{tall} w-12 px-0"
					aria-label={copy.back}
					onclick={() => (asking = false)}
					><HugeiconsIcon icon={ArrowLeft01Icon} size={22} strokeWidth={2} /></Button
				>
				{#each aces as ace (cardKey(ace))}{@render aceButton(ace, 'min-w-11 flex-1')}{/each}
			</div>
		{:else}
			<div class="col-start-1 row-start-1 flex gap-2" transition:appear>
				<Button class="{tall} min-w-0 flex-1 px-2" onclick={accept}>{copy.accept}</Button>
				<Button
					variant="outline"
					class="{tall} min-w-0 flex-1 gap-1 px-2"
					onclick={() => (aces.length === 1 ? cancel(aces[0]) : (asking = true))}
					>{copy.use}{#if aces.length === 1}<SuitIcon
							suit={aces[0].suit}
							class="size-4 {suitTint(aces[0].suit)}"
						/>{/if}</Button
				>
			</div>
		{/if}
	</div>
{:else}
	<div class="flex gap-2">
		<Button class="{tall} min-w-0 flex-1 px-2" onclick={accept}>{copy.accept}</Button>
		{#each aces as ace (cardKey(ace))}{@render aceButton(ace, 'min-w-11')}{/each}
	</div>
{/if}
