<script lang="ts">
	// PROTOTYPE variant B "Page + hand sheet": the table reads top to bottom like the rest of
	// the app (seat chips, a compact pile row, the last few moves, folded rules), and a fixed
	// bottom sheet holds the prompt, a scrolling hand and one full-width action.
	// Tapping a seat chip opens that player's sheet, where the Host can remove them.
	// On desktop the sheet becomes a sticky right column.
	import { fly } from 'svelte/transition';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { ArrowLeft01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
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
	let showAll = $state(false);
	const tones = {
		act: 'border-sky-500 bg-sky-50 dark:bg-sky-950',
		alert: 'border-rose-500 bg-rose-50 dark:bg-rose-950',
		wait: 'border-stone-300 bg-muted',
		done: 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950'
	};
</script>

<div class="min-h-svh bg-background lg:grid lg:grid-cols-[1fr_26rem] lg:gap-6 lg:px-6">
	<main class="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 pt-3 pb-[22rem] lg:pb-10">
		<header class="flex items-center gap-2">
			<Button variant="ghost" size="icon-lg" aria-label="Back to games"
				><HugeiconsIcon icon={ArrowLeft01Icon} /></Button
			>
			<div class="flex-1">
				<h1 class="font-semibold">Friday evening</h1>
				<p class="text-xs text-muted-foreground">Round {table.round} · Score cutoff 200</p>
			</div>
			<Button
				variant="ghost"
				size="icon-lg"
				aria-label="Game menu"
				onclick={() => (table.panel = 'host')}><HugeiconsIcon icon={MoreHorizontalIcon} /></Button
			>
		</header>

		<!-- Every Seat, the viewer included, as a chip with the turn highlighted. -->
		<ul class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Players">
			{#each table.players as p (p.id)}
				{@const turn = table.current === p.id && !table.roundOver}
				<li>
					<button
						type="button"
						onclick={() => (table.panel = 'players')}
						class={cn(
							'flex min-h-11 items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-left text-sm whitespace-nowrap',
							turn && 'border-sky-500 bg-sky-50 dark:bg-sky-950',
							p.removed && 'opacity-50'
						)}
					>
						<PlayerAvatar username={p.username} avatar={p.avatar} size="sm" />
						<span>
							<span class="font-semibold">{p.id === 'you' ? 'You' : p.username}</span>
							<span class="text-muted-foreground"
								>· {p.removed ? 'removed' : t.cards(table.lang, p.cards)}</span
							>
						</span>
						{#if turn}<span class="size-2 rounded-full bg-sky-500 motion-safe:animate-ping"
							></span>{/if}
					</button>
				</li>
			{/each}
		</ul>

		<section
			class="flex items-center gap-4 rounded-2xl border bg-[#f6f1e7] p-4 dark:bg-stone-900"
			aria-label="Table"
		>
			{#key cardKey(table.top)}
				<div
					in:receive={{ key: cardKey(table.top) }}
					role="img"
					aria-label="Top card {cardLabel(table.top)}"
				>
					<PlayingCard card={table.top} size="lg" class="shadow-lg" />
				</div>
			{/key}
			<dl class="grid flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
				<dt class="text-muted-foreground">On top</dt>
				<dd class="font-semibold">{cardLabel(table.top)}</dd>
				{#if table.activeSuit}<dt class="text-muted-foreground">Suit</dt>
					<dd class="font-semibold">
						{suitSymbol[table.activeSuit]}
						{suitName[table.activeSuit]}
					</dd>{/if}
				<dt class="text-muted-foreground">Draw pile</dt>
				<dd>{table.drawPile ? t.cards(table.lang, table.drawPile) : 'empty'}</dd>
			</dl>
		</section>

		<AbandonNotice {table} />

		<section class="flex flex-col gap-3" aria-labelledby="b-recent">
			<div class="flex items-center justify-between">
				<h2 id="b-recent" class="font-semibold">Recent moves</h2>
				<Button variant="link" size="sm" onclick={() => (showAll = !showAll)}
					>{showAll ? 'Show fewer' : 'Show all'}</Button
				>
			</div>
			<FeedList {table} limit={showAll ? undefined : 3} />
		</section>

		<Collapsible.Root class="rounded-xl border">
			<Collapsible.Trigger
				class="flex min-h-11 w-full items-center justify-between px-4 font-semibold"
				>Table rules <span class="text-sm font-normal text-muted-foreground">Same rank · 200</span
				></Collapsible.Trigger
			>
			<Collapsible.Content class="px-4 pb-4"><RulesSummary /></Collapsible.Content>
		</Collapsible.Root>

		<div class="hidden lg:block"><HostPanel {table} /></div>
	</main>

	<!-- Phone: fixed bottom sheet. Desktop: sticky column. -->
	<section
		class="fixed inset-x-0 bottom-0 z-10 flex max-h-[75svh] flex-col gap-3 rounded-t-2xl border-t bg-background px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgba(0,0,0,0.12)] lg:sticky lg:top-6 lg:bottom-auto lg:mt-6 lg:max-h-[calc(100svh-3rem)] lg:self-start lg:rounded-2xl lg:border"
		aria-label="Your hand"
	>
		<div role="status" class={cn('rounded-lg border-l-4 px-3 py-2', tones[prompt.tone])}>
			<p class="font-semibold">{prompt.title}</p>
			{#if prompt.detail}<p class="text-sm text-muted-foreground">{prompt.detail}</p>{/if}
		</div>
		{#if table.roundOver}
			<div class="overflow-y-auto"><RoundOutcome {table} /></div>
		{:else if !table.viewerRemoved}
			<ul
				class="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pt-3 pb-1 lg:flex-wrap"
				aria-label="Hand"
			>
				{#each table.hand as card (cardKey(card))}
					{@const order = table.selected(card)}
					{@const selectable = table.selectable(card)}
					{@const marked = table.fresh.some((item) => same(item, card))}
					<li
						class="snap-start"
						in:fly={{ x: 30, duration: 250 }}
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
								order > 0 && '-translate-y-2'
							)}
						>
							<PlayingCard {card} size="md" {order} {marked} dim={table.isTurn && !selectable} />
						</button>
					</li>
				{/each}
			</ul>
			<TurnActions {table} />
		{/if}
	</section>
</div>

<PanelDrawer {table} panel="host" title="Game"><HostPanel {table} /></PanelDrawer>
<PanelDrawer {table} panel="players" title="Players">
	<ul class="flex flex-col gap-2 pb-4">
		{#each table.players as p (p.id)}<li class="flex items-center gap-3">
				<PlayerAvatar username={p.username} avatar={p.avatar} />
				<p class="flex-1">
					<span class="font-semibold">{p.username}</span>{p.host ? ' · Host' : ''}<br /><span
						class="text-sm text-muted-foreground"
						>{p.removed ? 'Removed' : `${t.cards(table.lang, p.cards)} · ${p.score} points`}</span
					>
				</p>
			</li>{/each}
	</ul>
	<HostPanel {table} />
</PanelDrawer>
