// Instance settings an admin can change in the UI (/admin). Only on/off toggles: keys, client secrets and
// the SMTP URL stay in env. A toggle can turn off something env configured, never turn on something env
// didn't. Overrides live in app_settings under one key; no row = everything follows env.
import { eq } from 'drizzle-orm';
import { getDb, schema, type DB } from './db';
import { env } from './env';

const KEY = 'instance';

export interface InstanceOverrides {
	allowSignup?: boolean;
	demoEnabled?: boolean;
	google?: boolean;
	github?: boolean;
	email?: boolean;
}
export const OVERRIDE_KEYS = ['allowSignup', 'demoEnabled', 'google', 'github', 'email'] as const;
export type OverrideKey = (typeof OVERRIDE_KEYS)[number];

/** What env provides: the defaults, and which features env made possible at all. */
export function envDefaults() {
	return {
		allowSignup: env.allowSignup,
		demoEnabled: env.demoEnabled,
		google: !!env.google,
		github: !!env.github,
		email: !!env.smtpUrl
	};
}
export type InstanceSettings = ReturnType<typeof envDefaults>;

const g = globalThis as unknown as { __appInstance?: { db: DB; overrides: InstanceOverrides } };

export function readOverrides(db: DB = getDb()): InstanceOverrides {
	if (g.__appInstance?.db === db) return g.__appInstance.overrides;
	const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY)).get();
	const overrides = cleanOverrides(row?.value);
	g.__appInstance = { db, overrides };
	return overrides;
}

/** Keeps known boolean keys only. */
export function cleanOverrides(v: unknown): InstanceOverrides {
	const out: InstanceOverrides = {};
	if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
	for (const k of OVERRIDE_KEYS) {
		const x = (v as Record<string, unknown>)[k];
		if (typeof x === 'boolean') out[k] = x;
	}
	return out;
}

/** Effective settings: env, then the admin's overrides. Features env didn't configure stay off. */
export function instanceSettings(db: DB = getDb()): InstanceSettings {
	const d = envDefaults();
	const o = readOverrides(db);
	return {
		allowSignup: o.allowSignup ?? d.allowSignup,
		demoEnabled: o.demoEnabled ?? d.demoEnabled,
		google: d.google && o.google !== false,
		github: d.github && o.github !== false,
		email: d.email && o.email !== false
	};
}

/** Merges a patch into the stored overrides. A value equal to the env default clears the override. */
export function saveOverrides(patch: unknown, db: DB = getDb()): InstanceOverrides {
	const d = envDefaults();
	const next: InstanceOverrides = { ...readOverrides(db), ...cleanOverrides(patch) };
	for (const k of OVERRIDE_KEYS) if (next[k] === d[k]) delete next[k];
	db.insert(schema.appSettings)
		.values({ key: KEY, value: next, updatedAt: Date.now() })
		.onConflictDoUpdate({
			target: schema.appSettings.key,
			set: { value: next, updatedAt: Date.now() }
		})
		.run();
	g.__appInstance = { db, overrides: next };
	return next;
}

/** Admins are the emails listed in APP_ADMIN_EMAILS. Guests never are. */
export function isAdmin(u: { email?: string | null; isGuest?: boolean | null } | null | undefined) {
	if (!u?.email || u.isGuest) return false;
	return env.adminEmails.includes(u.email.trim().toLowerCase());
}
