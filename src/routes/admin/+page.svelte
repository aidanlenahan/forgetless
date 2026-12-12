<script lang="ts">
	import { session } from '#lib/client/session.svelte.ts';
	import { toast } from '#lib/client/ui.svelte.ts';
	import { APP_NAME } from '#lib/shared/config.ts';
	import type { AdminSettingsResponse, InstanceSettings } from '#lib/client/admin.svelte.ts';

	type Key = keyof InstanceSettings;
	interface Row {
		key: Key;
		label: string;
		on: string;
		off: string;
		/** Shown when env didn't configure the feature, so the switch can't turn it on. */
		missing?: string;
	}
	const groups: { title: string; rows: Row[] }[] = [
		{
			title: 'Accounts',
			rows: [
				{
					key: 'allowSignup',
					label: 'New sign-ups',
					on: 'Anyone who finds this instance can create an account.',
					off: 'Only existing accounts can sign in. Covers email, Google and GitHub.'
				},
				{
					key: 'demoEnabled',
					label: 'Demo accounts',
					on: 'The sign-in page offers “Try the demo”. Guest accounts are deleted after 24 hours.',
					off: 'No demo button, and /api/demo is closed.'
				}
			]
		},
		{
			title: 'Sign-in methods',
			rows: [
				{
					key: 'google',
					label: 'Google',
					on: 'People can sign in with Google.',
					off: 'The Google button is hidden and Google sign-ins are refused.',
					missing: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to make this available.'
				},
				{
					key: 'github',
					label: 'GitHub',
					on: 'People can sign in with GitHub.',
					off: 'The GitHub button is hidden and GitHub sign-ins are refused.',
					missing: 'Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET to make this available.'
				}
			]
		},
		{
			title: 'Email',
			rows: [
				{
					key: 'email',
					label: 'Outgoing email',
					on: 'Password resets, digests and reminders are sent.',
					off: 'No email goes out. Push notifications still work.',
					missing: 'Set SMTP_URL to make this available.'
				}
			]
		}
	];

	let phase = $state<'loading' | 'forbidden' | 'error' | 'ready'>('loading');
	let data = $state<AdminSettingsResponse | null>(null);
	let saving = $state<Key | null>(null);

	async function load() {
		try {
			const r = await fetch('/api/admin/settings');
			if (r.status === 401 || r.status === 403) phase = 'forbidden';
			else if (!r.ok) phase = 'error';
			else {
				data = (await r.json()) as AdminSettingsResponse;
				phase = 'ready';
			}
		} catch {
			phase = 'error';
		}
	}
	void load();

	async function set(key: Key, value: boolean) {
		saving = key;
		try {
			const r = await fetch('/api/admin/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ [key]: value })
			});
			if (!r.ok) throw new Error(String(r.status));
			data = (await r.json()) as AdminSettingsResponse;
			// The sign-in page and menus read /api/config; refresh this device's copy.
			const c = await fetch('/api/config');
			if (c.ok) session.config = { ...session.config, ...(await c.json()) };
		} catch {
			toast('Couldn’t save that setting. Check your connection and try again.', { kind: 'error' });
		} finally {
			saving = null;
		}
	}
</script>

<svelte:head><title>Admin · {APP_NAME}</title></svelte:head>

<div class="admin">
	<h1>Admin</h1>
	<p class="muted small sub">
		Settings for everyone on this instance. They take effect right away and override the
		environment. Keys and passwords stay in the environment.
	</p>

	{#if phase === 'loading'}
		<p class="muted small"><span class="spinner"></span> Loading…</p>
	{:else if phase === 'forbidden'}
		<div class="notice quiet" role="note" data-testid="admin-forbidden">
			<span
				>Only admins can see this page. Admins are the emails listed in <code>APP_ADMIN_EMAILS</code
				>.</span
			>
		</div>
	{:else if phase === 'error'}
		<div class="notice" role="alert">
			<span>Couldn’t load the settings.</span>
			<button type="button" class="btn sm" onclick={() => ((phase = 'loading'), load())}
				>Retry</button
			>
		</div>
	{:else if data}
		{#each groups as g (g.title)}
			<section class="card pad" aria-labelledby="h-{g.rows[0].key}">
				<h2 id="h-{g.rows[0].key}">{g.title}</h2>
				<ul class="rows">
					{#each g.rows as row (row.key)}
						{@const available = row.missing ? data.env[row.key] : true}
						{@const on = data.settings[row.key]}
						{@const changed = data.overrides[row.key] !== undefined}
						<li class="row-item">
							<div class="text">
								<label class="label" for="t-{row.key}">{row.label}</label>
								<p class="xs muted" id="d-{row.key}">
									{#if !available}{row.missing}{:else if on}{row.on}{:else}{row.off}{/if}
									{#if changed}<span class="faint"
											>Environment default: {data.env[row.key] ? 'on' : 'off'}.</span
										>{/if}
								</p>
							</div>
							<input
								id="t-{row.key}"
								class="switch"
								type="checkbox"
								role="switch"
								checked={on}
								disabled={!available || saving === row.key}
								aria-describedby="d-{row.key}"
								onchange={(e) => set(row.key, e.currentTarget.checked)}
								data-testid="admin-{row.key}"
							/>
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	{/if}
</div>

<style>
	.admin {
		display: flex;
		flex-direction: column;
		gap: var(--s-5);
		max-width: 46rem;
	}
	.admin > h1 {
		margin-bottom: calc(var(--s-2) * -1);
	}
	@media (min-width: 900px) {
		.admin > h1 {
			font-size: 2.25rem;
		}
	}
	.sub {
		max-width: 60ch;
	}
	section h2 {
		margin-bottom: var(--s-2);
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.row-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s-4);
		padding: var(--s-3) 0;
		min-height: 56px;
	}
	.row-item + .row-item {
		border-top: 1px solid var(--border);
	}
	.text {
		min-width: 0;
	}
	.label {
		font-weight: 650;
		cursor: pointer;
	}
	.text p {
		margin-top: 2px;
		max-width: 52ch;
		text-wrap: pretty;
	}
	.text .faint {
		display: block;
	}
	/* Native checkbox restyled as a switch: keeps keyboard, form and screen-reader behaviour. */
	.switch {
		appearance: none;
		flex: none;
		position: relative;
		width: 44px;
		height: 26px;
		margin: 0;
		border-radius: var(--r-pill);
		background: var(--surface-2);
		border: 1px solid var(--border);
		cursor: pointer;
		transition: background-color var(--dur-2) ease;
	}
	.switch::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--text-2);
		transition:
			transform var(--dur-2) ease,
			background-color var(--dur-2) ease;
	}
	.switch:checked {
		background: var(--accent);
		border-color: var(--accent);
	}
	.switch:checked::after {
		transform: translateX(18px);
		background: var(--surface);
	}
	.switch:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.switch:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	@media (pointer: coarse) {
		.switch {
			width: 52px;
			height: 32px;
		}
		.switch::after {
			width: 26px;
			height: 26px;
		}
		.switch:checked::after {
			transform: translateX(20px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.switch,
		.switch::after {
			transition: none;
		}
	}
</style>
