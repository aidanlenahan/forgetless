import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { building } from '$app/env';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { getAuth } from '#lib/server/auth.ts';
import { instanceSettings } from '#lib/server/instance.ts';
import { purgeExpiredGuests } from '#lib/server/demo.ts';
import { runBackup } from '#lib/server/backup.ts';
import { getDb } from '#lib/server/db/index.ts';
import { env } from '#lib/server/env.ts';
import { CLIENT_IP_HEADER, clientIp } from '#lib/server/ratelimit.ts';
import { startScheduler } from '#lib/server/notify/scheduler.ts';

/** Runs once before the first request: purge expired guest accounts and make the daily backup (both then
 * checked hourly), and start the notification scheduler. */
export const init: ServerInit = () => {
	if (building) return;
	const purge = () => {
		try {
			const n = purgeExpiredGuests();
			if (n) console.log(`[demo] purged ${n} expired guest account(s)`);
		} catch (err) {
			console.error('[demo] guest purge failed', err);
		}
	};
	const backup = () => {
		if (env.dbPath === ':memory:') return;
		try {
			const file = runBackup(
				getDb().sqlite,
				join(dirname(resolvePath(env.dbPath)), 'backups'),
				env.backupKeep
			);
			if (file) console.log(`[backup] wrote ${file}`);
		} catch (err) {
			console.error('[backup] failed', err);
		}
	};
	const hourly = () => {
		purge();
		backup();
	};
	hourly();
	const g = globalThis as unknown as { __appPurgeTimer?: ReturnType<typeof setInterval> };
	if (g.__appPurgeTimer) clearInterval(g.__appPurgeTimer); // dev HMR re-runs init
	g.__appPurgeTimer = setInterval(hourly, 60 * 60 * 1000);
	g.__appPurgeTimer.unref?.();
	// Digests and resurface reminders (in-process, every APP_NOTIFY_TICK_MS; single instance only).
	startScheduler();
};

const forbidden = (message: string) =>
	new Response(JSON.stringify({ message }), {
		status: 403,
		headers: { 'content-type': 'application/json' }
	});

export const handle: Handle = async ({ event, resolve }) => {
	if (building) return resolve(event);

	// Public signups can be disabled by config or by an admin (e.g. on the demo instance). Guest/demo
	// accounts are created server-side via /api/demo and are not affected. auth.ts also refuses new
	// accounts from OAuth when sign-ups are off.
	const path = event.url.pathname;
	if (path.startsWith('/api/auth/')) {
		const s = instanceSettings();
		if (!s.allowSignup && path.startsWith('/api/auth/sign-up'))
			return forbidden('Sign-ups are disabled on this instance');
		// An admin can switch off Google/GitHub sign-in without removing the env keys.
		const cb = /^\/api\/auth\/callback\/([a-z]+)/.exec(path)?.[1];
		if (cb && (cb === 'google' || cb === 'github') && !s[cb])
			return forbidden(`${cb} sign-in is turned off`);
		if (path === '/api/auth/sign-in/social' && event.request.method === 'POST') {
			const provider = await event.request
				.clone()
				.json()
				.then((b: { provider?: unknown }) => b?.provider)
				.catch(() => null);
			if ((provider === 'google' || provider === 'github') && !s[provider])
				return forbidden(`${provider} sign-in is turned off`);
		}
	}

	event.request.headers.set(CLIENT_IP_HEADER, clientIp(event));
	const auth = getAuth();
	const session = await auth.api.getSession({ headers: event.request.headers });
	event.locals.user = session?.user ?? null;
	event.locals.session = session?.session ?? null;

	return svelteKitHandler({ event, resolve, auth, building });
};
