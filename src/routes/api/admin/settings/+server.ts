import { json, error, type RequestEvent } from '@sveltejs/kit';
import { requireUser } from '#lib/server/guard.ts';
import {
	envDefaults,
	instanceSettings,
	isAdmin,
	readOverrides,
	saveOverrides
} from '#lib/server/instance.ts';

/**
 * GET /api/admin/settings -> AdminSettingsResponse (403 unless the user is in APP_ADMIN_EMAILS)
 * PUT /api/admin/settings { allowSignup?, demoEnabled?, google?, github?, email? } -> AdminSettingsResponse
 */
function requireAdmin(event: Pick<RequestEvent, 'locals'>) {
	const u = requireUser(event);
	if (!isAdmin(u)) error(403, 'Admins only');
	return u;
}

function body() {
	return {
		settings: instanceSettings(),
		/** What env set: the defaults, and which features are possible at all (env keys present). */
		env: envDefaults(),
		overrides: readOverrides()
	};
}

export const GET = (event: RequestEvent) => {
	requireAdmin(event);
	return json(body());
};

export const PUT = async (event: RequestEvent) => {
	requireAdmin(event);
	const patch = await event.request.json().catch(() => null);
	if (!patch || typeof patch !== 'object' || Array.isArray(patch)) error(400, 'Expected an object');
	saveOverrides(patch);
	return json(body());
};
