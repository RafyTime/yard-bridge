import { MediaQuery } from 'svelte/reactivity';

/** Wide screens get centred dialogs; phones get bottom drawers. Matches Tailwind's `md`. */
export const desktop = new MediaQuery('(min-width: 768px)');

/** The Round table's side columns, and its panel without a sheet. Matches Tailwind's `lg`. */
export const tableColumns = new MediaQuery('(min-width: 1024px)');
