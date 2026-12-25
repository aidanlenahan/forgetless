<script lang="ts">
	// Share target (see the manifest in vite.config.ts): opens quick capture with what was shared.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { store } from '#lib/client/store.svelte.ts';
	import { openCapture } from '#lib/client/ui.svelte.ts';
	import { parseShare } from '#lib/shared/share.ts';

	let handled = false;
	$effect(() => {
		if (!store.ready || handled) return;
		handled = true;
		const shared = parseShare(page.url.searchParams);
		const list = shared.provider && store.categories.find((c) => c.provider === shared.provider);
		void goto('/', { replace: true }).then(() =>
			openCapture(list ? list.id : null, shared.text, shared.source)
		);
	});
</script>
