<script lang="ts">
	// PROTOTYPE variant A "Felt table": an immersive felt surface. Opponents sit across the top,
	// the piles fill the middle, and a fanned hand plus Play/Draw sit in a dock at the thumb.
	// Moves, rules and Host controls live behind top-bar sheets on phones and in a rail on desktop.
	import { fly } from 'svelte/transition';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { BookOpen01Icon, Message01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import AbandonNotice from './abandon-notice.svelte';
	import FeedList from './feed-list.svelte';
	import HostPanel from './host-panel.svelte';
	import { receive, send } from './motion';
	import PanelDrawer from './panel-drawer.svelte';
	import PlayingCard from './playing-card.svelte';
	import RoundOutcome from './round-outcome.svelte';
	import RulesSummary from './rules-summary.svelte';
	import TurnActions from './turn-actions.svelte';
	import {
		cardKey,
		cardLabel,
		promptOf,
		same,
		suitName,
		suitSymbol,
		t,
		type Table
	} from './table.svelte';

	let { table }: { table: Table } = $props();
	const prompt = $derived(promptOf(table));
	const last = $derived(table.feed.at(-1));
	const overlap = $derived(table.hand.length > 7 ? '-2.1rem' : '-1.4rem');
</script>

<div class="flex h-svh flex-col bg-[#1f4d3f] text-white lg:grid lg:grid-cols-[1fr_22rem]">
	<div class="flex min-h-0 flex-1 flex-col">
		<header class="flex items-center gap-2 px-3 pt-3">
			<div class="flex-1">
				<p class="text-sm font-semibold">Friday evening</p>
				<p class="text-xs text-white/70">Round {table.round}</p>
			</div>
			<div class="flex gap-1 lg:hidden">
				<Button
					variant="ghost"
					size="icon-lg"
					class="text-white hover:bg-white/10"
					aria-label="Recent moves"
					onclick={() => (table.panel = 'feed')}><HugeiconsIcon icon={Message01Icon} /></Button
				>
				<Button
					variant="ghost"
					size="icon-lg"
					class="text-white hover:bg-white/10"
					aria-label="Table rules"
					onclick={() => (table.panel = 'rules')}><HugeiconsIcon icon={BookOpen01Icon} /></Button
				>
			</div>
			<Button
				variant="ghost"
				size="icon-lg"
				class="text-white hover:bg-white/10 lg:hidden"
				aria-label="Game menu"
				onclick={() => (table.panel = 'host')}><HugeiconsIcon icon={MoreHorizontalIcon} /></Button
			>
		</header>

		<!-- Opponents across the top, like across a real table. -->
		<ul class="flex justify-center gap-4 px-3 pt-3 sm:gap-8" aria-label="Players">
			{#each table.opponents as p (p.id)}
				{@const turn = table.current === p.id && !table.roundOver}
				<li class={cn('flex flex-col items-center gap-1', p.removed && 'opacity-40')}>
					<div
						class={cn(
							'rounded-full p-0.5 ring-2 ring-transparent transition-shadow',
							turn && 'ring-amber-300 motion-safe:animate-pulse'
						)}
					>
						<PlayerAvatar username={p.username} avatar={p.avatar} size="lg" />
					</div>
					<p class="text-sm font-semibold">{p.username}{p.host ? ' ★' : ''}</p>
					{#if p.removed}<p class="text-xs text-white/70">Removed</p>
					{:else}
						<div class="flex h-9 items-end" aria-hidden="true">
							{#each Array.from({ length: Math.min(p.cards, 7) }, (_, i) => i) as i (i)}<PlayingCard
									size="xs"
									class="-ml-3.5 first:ml-0"
								/>{/each}
						</div>
						<p class="text-xs text-white/80">{t.cards(table.lang, p.cards)} · {p.score} pts</p>
					{/if}
				</li>
			{/each}
		</ul>

		<!-- The felt: piles, active suit and the last move. -->
		<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-3">
			<div class="flex items-center gap-8">
				<div class="flex flex-col items-center gap-1">
					<div class="relative">
						{#if table.drawPile}<PlayingCard size="md" class="absolute top-1 left-1" /><PlayingCard
								size="md"
							/>{:else}<div
								class="aspect-[5/7] w-15 rounded-lg border-2 border-dashed border-white/30"
							></div>{/if}
					</div>
					<p class="text-xs text-white/70">{t.cards(table.lang, table.drawPile)}</p>
				</div>
				<div
					class="relative grid place-items-center"
					role="img"
					aria-label="Top card {cardLabel(table.top)}"
				>
					{#each table.under as card, i (cardKey(card) + i)}<div
							class="absolute opacity-80"
							style:rotate="{(i - 1) * 9}deg"
						>
							<PlayingCard {card} size="lg" />
						</div>{/each}
					{#key cardKey(table.top)}
						<div in:receive={{ key: cardKey(table.top) }} class="relative">
							<PlayingCard card={table.top} size="lg" class="shadow-xl lg:w-28" />
						</div>
					{/key}
				</div>
			</div>
			{#if table.activeSuit}<p
					class="rounded-full bg-white/15 px-3 py-1 text-sm"
					aria-label="Active suit {suitName[table.activeSuit]}"
				>
					Suit: <span class="text-lg">{suitSymbol[table.activeSuit]}</span>
					{suitName[table.activeSuit]}
				</p>{/if}
			{#if last}
				{@const who = table.player(last.by)}
				<button
					type="button"
					class="flex items-center gap-2 rounded-full bg-black/20 py-1 pr-3 pl-1 text-sm lg:pointer-events-none"
					onclick={() => (table.panel = 'feed')}
				>
					<PlayerAvatar username={who.username} avatar={who.avatar} size="sm" />
					<span class="line-clamp-1"
						>{who.id === 'you' ? 'You' : who.username} {last.text(table.lang)}</span
					>
				</button>
			{/if}
			<AbandonNotice {table} class="w-full max-w-sm" />
		</div>

		<!-- The dock: prompt, hand and actions stay within thumb reach (#58). -->
		<section
			class="relative z-10 mx-auto flex max-h-[70svh] w-full max-w-xl flex-col gap-3 rounded-t-3xl bg-background px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-foreground shadow-[0_-8px_30px_rgba(0,0,0,0.25)]"
			aria-label="Your hand"
		>
			<div role="status" class="flex items-start gap-3">
				<PlayerAvatar username={table.viewer.username} avatar={table.viewer.avatar} />
				<div class="flex-1">
					<p
						class={cn(
							'font-semibold',
							prompt.tone === 'alert' && 'text-rose-600',
							prompt.tone === 'wait' && 'text-muted-foreground'
						)}
					>
						{prompt.title}
					</p>
					{#if prompt.detail}<p class="text-sm text-muted-foreground">{prompt.detail}</p>{/if}
				</div>
			</div>
			{#if table.roundOver}
				<div class="overflow-y-auto"><RoundOutcome {table} /></div>
			{:else if !table.viewerRemoved}
				<ul class="flex justify-center pt-4" aria-label="Hand">
					{#each table.hand as card (cardKey(card))}
						{@const order = table.selected(card)}
						{@const selectable = table.selectable(card)}
						{@const marked = table.fresh.some((item) => same(item, card))}
						<li
							style:margin-left={overlap}
							class="first:ml-0!"
							in:fly={{ y: -40, duration: 300 }}
							out:send={{ key: cardKey(card) }}
						>
							<button
								type="button"
								aria-pressed={order > 0}
								aria-label="{cardLabel(card)}{marked ? ', just drawn' : ''}{selectable
									? ''
									: ', not playable now'}"
								aria-disabled={!selectable}
								onclick={() => table.toggle(card)}
								class={cn(
									'block transition-transform duration-200 motion-reduce:transition-none',
									order ? '-translate-y-4' : selectable && table.isTurn ? '-translate-y-1' : ''
								)}
							>
								<PlayingCard
									{card}
									size="md"
									{order}
									{marked}
									dim={table.isTurn && !selectable}
									class="shadow-md lg:w-18"
								/>
							</button>
						</li>
					{/each}
				</ul>
				<TurnActions {table} row />
			{/if}
		</section>
	</div>

	<!-- Desktop rail: everything the phone keeps in sheets. -->
	<aside class="hidden flex-col gap-6 overflow-y-auto bg-background p-5 text-foreground lg:flex">
		<section class="flex flex-col gap-3">
			<h2 class="font-semibold">Recent moves</h2>
			<FeedList {table} limit={8} />
		</section>
		<details class="group">
			<summary class="cursor-pointer font-semibold">Table rules</summary>
			<div class="pt-3"><RulesSummary /></div>
		</details>
		<HostPanel {table} />
	</aside>
</div>

<PanelDrawer {table} panel="feed" title="Recent moves"><FeedList {table} /></PanelDrawer>
<PanelDrawer {table} panel="rules" title="Table rules"><RulesSummary /></PanelDrawer>
<PanelDrawer {table} panel="host" title="Game"><HostPanel {table} /></PanelDrawer>
