import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAuth } from '#lib/server/auth.ts';
import { DemoUpgradeError, parseUpgrade, upgradeGuest } from '#lib/server/demo.ts';
import { requireUser } from '#lib/server/guard.ts';
import { instanceSettings } from '#lib/server/instance.ts';
import { clientIp, limits, rateLimit } from '#lib/server/ratelimit.ts';

/**
 * POST /api/demo/upgrade { email, password, name? } → 204. Turns the signed-in demo account into a normal
 * one: same user id, so the lists, history and session stay as they are.
 */
export const POST: RequestHandler = async (event) => {
	const user = requireUser(event);
	const limited = rateLimit([limits.demoUpgradeIp, clientIp(event)]);
	if (limited) return limited;
	if (!instanceSettings().allowSignup) error(403, 'Sign-ups are disabled on this instance');
	try {
		const input = parseUpgrade(await event.request.json().catch(() => null));
		const { password } = await getAuth().$context;
		upgradeGuest(user.id, { ...input, passwordHash: await password.hash(input.password) });
	} catch (e) {
		if (e instanceof DemoUpgradeError) return json({ message: e.message }, { status: e.status });
		throw e;
	}
	return new Response(null, { status: 204 });
};
