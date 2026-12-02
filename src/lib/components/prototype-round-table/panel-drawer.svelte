<script lang="ts">
	// PROTOTYPE (#48): a bottom sheet bound to one of the table's panels.
	import type { Snippet } from 'svelte';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import type { Panel, Table } from './table.svelte';

	let {
		table,
		panel,
		title,
		children
	}: { table: Table; panel: NonNullable<Panel>; title: string; children: Snippet } = $props();
</script>

<Drawer.Root
	shouldScaleBackground={false}
	bind:open={() => table.panel === panel, (open) => (table.panel = open ? panel : null)}
>
	<Drawer.Content>
		<Drawer.Header><Drawer.Title>{title}</Drawer.Title></Drawer.Header>
		<div class="overflow-y-auto px-4 pb-6">{@render children()}</div>
	</Drawer.Content>
</Drawer.Root>
