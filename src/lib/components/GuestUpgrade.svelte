<script lang="ts">
	// Turns the signed-in demo account into a normal one, keeping its lists.
	import { initSession } from '#lib/client/session.svelte.ts';

	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			const r = await fetch('/api/demo/upgrade', {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify({ email, password })
			});
			if (!r.ok) {
				const body = (await r.json().catch(() => null)) as { message?: string } | null;
				error = body?.message || "Couldn't create the account. Try again in a moment.";
				return;
			}
			await initSession();
		} catch {
			error = navigator.onLine
				? "Couldn't reach the server. Try again in a moment."
				: "You're offline. Connect to create an account.";
		} finally {
			busy = false;
		}
	}
</script>

<form class="stack upgrade" onsubmit={submit} data-testid="guest-upgrade">
	<h3>Keep your lists</h3>
	<p class="small muted">
		Create an account and everything here stays, including the sample items you haven't deleted.
	</p>
	<div class="field">
		<label for="up-email">Email</label>
		<input
			id="up-email"
			class="input"
			type="email"
			bind:value={email}
			autocomplete="email"
			required
		/>
	</div>
	<div class="field">
		<label for="up-password">Password</label>
		<input
			id="up-password"
			class="input"
			type="password"
			bind:value={password}
			autocomplete="new-password"
			minlength="8"
			maxlength="128"
			required
			aria-describedby="up-hint"
		/>
		<span class="hint" id="up-hint">At least 8 characters.</span>
	</div>
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	<div>
		<button type="submit" class="btn primary" disabled={busy}>
			{#if busy}<span class="spinner"></span>{/if} Create account
		</button>
	</div>
</form>

<style>
	.upgrade {
		max-width: 420px;
		margin-bottom: var(--s-5);
	}
</style>
