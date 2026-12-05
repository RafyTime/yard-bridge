<script lang="ts">
	// PROTOTYPE variant D "Combined": the owner's picks from A, B and C. It has A's table (seats
	// across the top, piles in the middle, a dock at the thumb) in the app's own style. The top
	// bar is from B, the minimal prompt and waiting dots are from C, and the desktop columns are
	// from C. Round ends stay on the table, and the full breakdown opens in a sheet. Cards fly
	// between the pile, the seats and the hand.
	import { untrack } from 'svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import {
		ArrowLeft01Icon,
		BookOpen01Icon,
		CrownIcon,
		MoreHorizontalIcon
	} from '@hugeicons/core-free-icons';
	import PlayerAvatar from '#lib/components/player-avatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import AbandonNotice from './abandon-notice.svelte';
	import FeedList from './feed-list.svelte';
	import FitHand, { type HandMode } from './fit-hand.svelte';
	import { arrive, deal } from './flight';
	import HostPanel from './host-panel.svelte';
	import { receive } from './motion';
	import PanelDrawer from './panel-drawer.svelte';
	import PlayingCard from './playing-card.svelte';
	import RoundBreakdown from './round-breakdown.svelte';
	import RoundOutcome from './round-outcome.svelte';
	import RulesSummary from './rules-summary.svelte';
	import TurnActions from './turn-actions.svelte';
	import {
		cardKey,
		cardLabel,
		points,
		promptOf,
		suitName,
		suitSymbol,
		t,
		type Table
	} from './table.svelte';

	let { table, hand }: { table: Table; hand: HandMode } = $props();
	const prompt = $derived(promptOf(table));
	const last = $derived(table.feed.at(-1));
	const phase = $derived(table.phase);
	const result = $derived(phase.kind === 'result' ? phase : null);
	const waitingOn = $derived(table.player(table.current));

	let drawPile: HTMLElement | undefined = $state();
	let seats: Record<string, HTMLElement | undefined> = $state({});

	// Round end: each seat shows its Round points and new total in place of its cards.
	function score(id: string) {
		const hand = result?.hands.find((item) => item.id === id);
		if (!result || !hand) return null;
		const round = points(hand, result.multiplier);
		return { round, total: table.player(id).score + round };
	}

	// Your own plays crossfade from the hand. An opponent's play flies in from their seat.
	function toPile(node: Element, key: string) {
		const by = table.feed.at(-1)?.by;
		return by && by !== 'you' ? arrive(node, { from: () => seats[by] }) : receive(node, { key });
	}

	// When an opponent takes cards, card backs fly from the draw pile to their seat.
	let seen = { moves: 0, cards: new Map<string, number>() };
	$effect(() => {
		const moves = table.feed.length;
		const cards = new Map(table.players.map((p) => [p.id, p.cards]));
		untrack(() => {
			if (moves === seen.moves + 1)
				for (const [id, n] of cards) {
					const before = seen.cards.get(id) ?? n;
					if (id !== 'you' && n > before) deal(drawPile, seats[id], Math.min(n - before, 5));
				}
			seen = { moves, cards };
		});
	});
</script>

{#snippet dots(className = '')}
	<span class={cn('flex gap-1', className)} aria-hidden="true"
		>{#each [0, 1, 2] as i (i)}<span
				class="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-bounce"
				style:animation-delay="{i * 120}ms"
			></span>{/each}</span
	>
{/snippet}

<div class="flex h-svh bg-background lg:grid lg:grid-cols-[17rem_1fr_20rem]">
	<!-- Desktop: seats and Host controls (C). -->
	<aside class="hidden flex-col gap-4 overflow-y-auto border-r p-4 lg:flex">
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

	<div class="flex min-h-0 min-w-0 flex-1 flex-col">
		<!-- Top bar (B), with the rules one tap away (A). -->
		<header class="flex items-center gap-1 px-2 pt-2">
			<Button variant="ghost" size="icon-lg" aria-label="Back to games"
				><HugeiconsIcon icon={ArrowLeft01Icon} /></Button
			>
			<div class="flex-1 px-1">
				<h1 class="leading-tight font-semibold">Friday evening</h1>
				<p class="text-xs text-muted-foreground">Round {table.round} · Score cutoff 200</p>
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

		<!-- Opponents across the top (A), larger, with the turn and the Host marked. -->
		<ul class="flex justify-center gap-5 px-3 pt-3 sm:gap-10" aria-label="Players">
			{#each table.opponents as p (p.id)}
				{@const turn = table.current === p.id && !table.roundOver}
				{@const scored = score(p.id)}
				<li
					bind:this={seats[p.id]}
					class={cn('flex w-20 flex-col items-center gap-1', p.removed && 'opacity-40')}
					aria-current={turn ? 'true' : undefined}
				>
					<div class="relative">
						<div
							class={cn(
								'rounded-full p-0.5 ring-[3px] ring-transparent transition-shadow',
								turn && 'ring-amber-400',
								result?.by === p.id && 'ring-emerald-500'
							)}
						>
							<PlayerAvatar username={p.username} avatar={p.avatar} class="size-14" />
						</div>
						{#if p.host}<span
								class="absolute -top-1 -right-1 grid size-6 place-items-center rounded-full border bg-background text-amber-500"
								title="Host"><HugeiconsIcon icon={CrownIcon} size={14} aria-label="Host" /></span
							>{/if}
						{#if turn && !table.viewerRemoved}<span
								class="absolute -right-3 -bottom-1 rounded-full border bg-background px-1.5 py-1 shadow-sm"
								>{@render dots()}</span
							>{/if}
					</div>
					<p class="max-w-full truncate text-sm font-semibold">{p.username}</p>
					{#if p.removed}<p class="text-xs text-muted-foreground">Removed</p>
					{:else if scored}
						<p class="text-xs tabular-nums">
							<span class="font-semibold">{scored.round > 0 ? '+' : ''}{scored.round}</span>
							<span class="text-muted-foreground">→ {scored.total}</span>
						</p>
					{:else}
						<!-- A few backs suggest the hand; the count carries the number. -->
						<div class="flex items-center gap-1.5">
							<div class="flex" aria-hidden="true">
								{#each Array.from({ length: Math.min(p.cards, 4) }, (_, i) => i) as i (i)}<PlayingCard
										size="xs"
										class="-ml-4 first:ml-0"
									/>{/each}
							</div>
							<span class="text-xs text-muted-foreground tabular-nums"
								><span class="sr-only">{t.cards(table.lang, p.cards)}</span><span aria-hidden="true"
									>{p.cards}</span
								></span
							>
						</div>
					{/if}
				</li>
			{/each}
		</ul>

		<!-- The table: piles, active suit, the last move, or the Round's winner. -->
		<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-3 py-2">
			{#if result && result.ending !== 'stopped'}
				{@const winner = table.player(result.by ?? 'you')}
				<div class="flex flex-col items-center gap-2 text-center" role="status">
					<div class="rounded-full p-1 ring-[3px] ring-emerald-500">
						<PlayerAvatar username={winner.username} avatar={winner.avatar} class="size-16" />
					</div>
					<p class="text-lg font-semibold">
						{winner.id === 'you' ? 'You win' : `${winner.username} wins`} Round {table.round}
					</p>
					<p class="text-sm text-muted-foreground">
						{result.ending === 'bridge' ? 'Bridge declared' : 'Hand emptied'}
					</p>
					<Button variant="outline" size="sm" onclick={() => (table.panel = 'breakdown')}
						>Full breakdown</Button
					>
				</div>
			{:else}
				<div class="flex items-center gap-8">
					<div class="flex flex-col items-center gap-1">
						<div class="relative" bind:this={drawPile}>
							{#if table.drawPile}<PlayingCard
									size="md"
									class="absolute top-1 left-1 w-18"
								/><PlayingCard size="md" class="w-18" />{:else}<div
									class="aspect-[5/7] w-18 rounded-lg border-2 border-dashed border-muted-foreground/30"
								></div>{/if}
						</div>
						<p class="text-xs text-muted-foreground">{t.cards(table.lang, table.drawPile)}</p>
					</div>
					<div
						class="relative grid place-items-center"
						role="img"
						aria-label="Top card {cardLabel(table.top)}"
					>
						{#each table.under as card, i (cardKey(card) + i)}<div
								class="absolute opacity-90"
								style:rotate="{(i - 1) * 9}deg"
							>
								<PlayingCard {card} size="xl" />
							</div>{/each}
						{#key cardKey(table.top)}
							<div in:toPile={cardKey(table.top)} class="relative">
								<PlayingCard card={table.top} size="xl" class="shadow-xl" />
							</div>
						{/key}
					</div>
				</div>
				{#if table.activeSuit}<p
						class="rounded-full bg-muted px-3 py-1 text-sm"
						aria-label="Active suit {suitName[table.activeSuit]}"
					>
						Suit <span class="text-lg">{suitSymbol[table.activeSuit]}</span>
					</p>{/if}
				{#if last}
					{@const who = table.player(last.by)}
					<button
						type="button"
						class="flex max-w-full items-center gap-2 rounded-full bg-muted py-1 pr-3 pl-1 text-sm lg:pointer-events-none"
						onclick={() => (table.panel = 'feed')}
						aria-label="Last move: {who.id === 'you' ? 'You' : who.username}
						{last.text(table.lang)}. Show recent moves"
					>
						<PlayerAvatar username={who.username} avatar={who.avatar} size="sm" />
						<span class="line-clamp-1 text-left"
							><span class="font-semibold">{who.id === 'you' ? 'You' : who.username}</span>
							{last.text(table.lang)}</span
						>
					</button>
				{/if}
			{/if}
			<AbandonNotice {table} class="w-full max-w-sm" />
		</div>

		<!-- The dock: prompt, hand and actions within thumb reach (#58). -->
		<section
			class="relative z-10 mx-auto flex max-h-[70svh] w-full max-w-xl flex-col gap-3 rounded-t-3xl border-t bg-background px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.08)] lg:mb-4 lg:rounded-3xl lg:border"
			aria-label="Your hand"
		>
			<!-- Prompt: A's avatar layout, C's minimal type and waiting dots. -->
			<div role="status" class="flex items-center gap-3">
				{#if prompt.tone === 'wait'}<PlayerAvatar
						username={waitingOn.username}
						avatar={waitingOn.avatar}
					/>
				{:else}<PlayerAvatar username={table.viewer.username} avatar={table.viewer.avatar} />{/if}
				<div class="min-w-0 flex-1">
					<p
						class={cn(
							'flex items-center gap-2 font-semibold',
							prompt.tone === 'alert' && 'text-rose-600'
						)}
					>
						{prompt.title}{#if prompt.tone === 'wait'}{@render dots('pt-1')}{/if}
					</p>
					{#if prompt.detail}<p class="text-sm text-muted-foreground">{prompt.detail}</p>{/if}
				</div>
			</div>
			{#if phase.kind === 'over'}
				<div class="overflow-y-auto"><RoundOutcome {table} /></div>
			{:else if result}
				{@const own = score('you')}
				{@const voted = result.votes.includes('you')}
				{#if own}<p class="text-sm">
						Your round <span class="font-semibold tabular-nums"
							>{own.round > 0 ? '+' : ''}{own.round}</span
						>
						<span class="text-muted-foreground">→ {own.total} points</span>
					</p>{/if}
				{#if result.ending !== 'stopped'}
					<div class="flex gap-2">
						<Button
							class="min-h-12 flex-1 text-base"
							disabled={voted}
							onclick={() => table.voteContinue()}
							>{voted
								? `Waiting for the others · ${result.votes.length} of ${table.inPlay.length}`
								: `Continue to Round ${table.round + 1}`}</Button
						>
						{#if !voted}<Button variant="outline" class="min-h-12">End game</Button>{/if}
					</div>
				{:else if table.isHost}<Button
						class="min-h-12 text-base"
						onclick={() => table.voteContinue()}>Deal Round {table.round + 1}</Button
					>{/if}
			{:else if !table.viewerRemoved}
				<FitHand {table} mode={hand} from={() => drawPile} />
				<TurnActions {table} row />
			{/if}
		</section>
	</div>

	<!-- Desktop: recent moves and the folded rules (C's column, A's collapsible). -->
	<aside class="hidden flex-col gap-6 overflow-y-auto border-l p-4 lg:flex">
		<section class="flex flex-col gap-3">
			<h2 class="font-semibold">Recent moves</h2>
			<FeedList {table} limit={10} />
		</section>
		<details>
			<summary class="cursor-pointer font-semibold">Table rules</summary>
			<div class="pt-3"><RulesSummary /></div>
		</details>
	</aside>
</div>

<PanelDrawer {table} panel="feed" title="Recent moves"><FeedList {table} /></PanelDrawer>
<PanelDrawer {table} panel="rules" title="Table rules"><RulesSummary /></PanelDrawer>
<PanelDrawer {table} panel="host" title="Game"><HostPanel {table} /></PanelDrawer>
<PanelDrawer {table} panel="breakdown" title="Round {table.round} breakdown"
	><RoundBreakdown {table} /></PanelDrawer
>
