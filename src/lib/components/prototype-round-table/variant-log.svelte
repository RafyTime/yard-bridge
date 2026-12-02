<script lang="ts">
	// PROTOTYPE variant C "Move log": the table is a conversation. Moves stream in like messages
	// with the cards each player put down, and the current prompt is the newest bubble, with its
	// buttons inline. A slim header carries the pile and whose turn it is; the hand is grouped
	// into rank stacks so a Same rank group is one tap. Desktop adds side columns for seats and rules.
	import { tick } from 'svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { BookOpen01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import AbandonNotice from './abandon-notice.svelte';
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
		type Card,
		type Table
	} from './table.svelte';

	let { table }: { table: Table } = $props();
	const prompt = $derived(promptOf(table));
	const order = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
	const stacks = $derived(
		Object.values(Object.groupBy(table.hand, (card) => card.rank))
			.filter((stack): stack is Card[] => !!stack)
			.toSorted((a, b) => order.indexOf(a[0].rank) - order.indexOf(b[0].rank))
	);
	// Tapping a stack's count selects every card of that rank that may join the group.
	function takeStack(stack: Card[]) {
		for (const card of stack) if (!table.selected(card)) table.toggle(card);
	}
	let log: HTMLOListElement | undefined = $state();
	$effect(() => {
		void table.feed.length;
		void prompt.title;
		tick().then(() => log?.scrollTo({ top: log.scrollHeight, behavior: 'smooth' }));
	});
	const waitingOn = $derived(table.player(table.current));
</script>

<div class="flex h-svh bg-stone-100 lg:grid lg:grid-cols-[16rem_1fr_20rem] dark:bg-stone-950">
	<!-- Desktop: seats column. -->
	<aside class="hidden flex-col gap-4 overflow-y-auto border-r bg-background p-4 lg:flex">
		<h2 class="font-semibold">Players</h2>
		<ul class="flex flex-col gap-3">
			{#each table.players as p (p.id)}<li
					class={cn('flex items-center gap-2', p.removed && 'opacity-50')}
				>
					<PlayerAvatar username={p.username} avatar={p.avatar} />
					<p class="flex-1 text-sm">
						<span class="font-semibold">{p.username}</span>{p.host ? ' · Host' : ''}<br /><span
							class="text-muted-foreground"
							>{p.removed ? 'Removed' : `${t.cards(table.lang, p.cards)} · ${p.score} pts`}</span
						>
					</p>
				</li>{/each}
		</ul>
		<HostPanel {table} />
	</aside>

	<div class="flex min-w-0 flex-1 flex-col">
		<header class="flex items-center gap-3 border-b bg-background px-3 py-2">
			{#key cardKey(table.top)}
				<div
					in:receive={{ key: cardKey(table.top) }}
					role="img"
					aria-label="Top card {cardLabel(table.top)}"
				>
					<PlayingCard card={table.top} size="sm" />
				</div>
			{/key}
			<div class="min-w-0 flex-1">
				<p class="truncate text-sm font-semibold">
					{#if table.activeSuit}{suitSymbol[table.activeSuit]} {suitName[table.activeSuit]} ·
					{/if}{table.drawPile
						? `${t.cards(table.lang, table.drawPile)} to draw`
						: 'Draw pile empty'}
				</p>
				<!-- Opponents as a compact avatar row with counts. -->
				<ul class="flex gap-3 text-xs text-muted-foreground lg:hidden" aria-label="Players">
					{#each table.opponents as p (p.id)}<li
							class={cn(
								'flex items-center gap-1',
								table.current === p.id && !table.roundOver && 'font-semibold text-sky-600',
								p.removed && 'line-through'
							)}
						>
							{p.username}
							{p.cards}
						</li>{/each}
				</ul>
			</div>
			<Button
				variant="ghost"
				size="icon-lg"
				class="lg:hidden"
				aria-label="Table rules"
				onclick={() => (table.panel = 'rules')}><HugeiconsIcon icon={BookOpen01Icon} /></Button
			>
			<Button
				variant="ghost"
				size="icon-lg"
				class="lg:hidden"
				aria-label="Game menu"
				onclick={() => (table.panel = 'host')}><HugeiconsIcon icon={MoreHorizontalIcon} /></Button
			>
		</header>

		<ol
			bind:this={log}
			class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4"
			aria-label="Recent moves"
		>
			{#each table.feed as move (move.id)}
				{@const p = table.player(move.by)}
				{@const own = p.id === 'you'}
				<li class={cn('flex items-end gap-2', own && 'flex-row-reverse')}>
					<PlayerAvatar username={p.username} avatar={p.avatar} size="sm" />
					<div
						class={cn(
							'flex max-w-[80%] flex-col gap-1.5 rounded-2xl px-3 py-2 text-sm',
							own ? 'rounded-br-sm bg-sky-600 text-white' : 'rounded-bl-sm bg-background'
						)}
					>
						<p>
							<span class="font-semibold">{own ? 'You' : p.username}</span>
							{move.text(table.lang)}
						</p>
						{#if move.cards}<div class="flex gap-1">
								{#each move.cards as card (cardKey(card))}<PlayingCard {card} size="sm" />{/each}
							</div>{/if}
					</div>
				</li>
			{/each}
			<!-- The prompt is the newest message, and its buttons sit right under it. -->
			<li
				class="flex flex-col gap-2 rounded-2xl border-2 border-dashed bg-background p-3"
				class:border-rose-400={prompt.tone === 'alert'}
			>
				<div class="flex items-center gap-2" role="status">
					{#if prompt.tone === 'wait'}<PlayerAvatar
							username={waitingOn.username}
							avatar={waitingOn.avatar}
							size="sm"
						/>{/if}
					<div>
						<p class="font-semibold">{prompt.title}</p>
						{#if prompt.detail}<p class="text-sm text-muted-foreground">{prompt.detail}</p>{/if}
					</div>
				</div>
				{#if prompt.tone === 'wait'}<span class="flex gap-1 pl-9" aria-hidden="true"
						>{#each [0, 1, 2] as i (i)}<span
								class="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-bounce"
								style:animation-delay="{i * 120}ms"
							></span>{/each}</span
					>{/if}
				{#if table.roundOver}<RoundOutcome {table} />{/if}
			</li>
		</ol>
		<AbandonNotice {table} class="mx-3 mb-2" />

		{#if !table.roundOver && !table.viewerRemoved}
			<section
				class="flex flex-col gap-3 border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
				aria-label="Your hand"
			>
				<!-- Rank stacks: cards of one rank fan upward, so a group is visible at a glance. -->
				<ul class="flex items-end gap-3 overflow-x-auto pt-6" aria-label="Hand">
					{#each stacks as stack (stack[0].rank)}
						{@const canTake = stack.length > 1 && stack.some((card) => table.selectable(card))}
						<li class="flex shrink-0 flex-col items-center gap-1">
							<div class="flex flex-col-reverse">
								{#each stack as card, i (cardKey(card))}
									{@const order = table.selected(card)}
									{@const selectable = table.selectable(card)}
									{@const marked = table.fresh.some((item) => same(item, card))}
									<button
										type="button"
										out:send={{ key: cardKey(card) }}
										aria-pressed={order > 0}
										aria-label="{cardLabel(card)}{marked ? ', just drawn' : ''}{selectable
											? ''
											: ', not playable now'}"
										aria-disabled={!selectable}
										onclick={() => table.toggle(card)}
										style:z-index={stack.length - i}
										class={cn(
											'relative block transition-transform duration-200 motion-reduce:transition-none',
											// Selected cards stay put in a stack so the strip above stays tappable.
											i > 0 && '-mb-12'
										)}
									>
										<PlayingCard
											{card}
											size="md"
											{order}
											{marked}
											dim={table.isTurn && !selectable}
										/>
									</button>
								{/each}
							</div>
							{#if canTake}<button
									type="button"
									class="rounded-full bg-muted px-2 text-xs font-semibold"
									onclick={() => takeStack(stack)}>All {stack.length}</button
								>{/if}
						</li>
					{/each}
				</ul>
				<TurnActions {table} row />
			</section>
		{/if}
	</div>

	<!-- Desktop: rules column. -->
	<aside class="hidden flex-col gap-3 overflow-y-auto border-l bg-background p-4 lg:flex">
		<h2 class="font-semibold">Table rules</h2>
		<RulesSummary />
	</aside>
</div>

<PanelDrawer {table} panel="rules" title="Table rules"><RulesSummary /></PanelDrawer>
<PanelDrawer {table} panel="host" title="Game"><HostPanel {table} /></PanelDrawer>
