// All runtime config in one place. Read from process.env so the same image works anywhere.
const e = process.env;
const bool = (v: string | undefined, d: boolean) =>
	v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(v);

/** Empty -> default; "off" / "false" / "none" -> null (disabled). */
const url = (v: string | undefined, d: string): string | null =>
	v == null || v.trim() === '' ? d : /^(off|false|none|0)$/i.test(v.trim()) ? null : v.trim();

export const env = {
	origin: e.APP_ORIGIN ?? e.ORIGIN ?? 'http://localhost:3000',
	authSecret:
		e.APP_AUTH_SECRET ?? e.BETTER_AUTH_SECRET ?? 'dev-insecure-secret-change-me-please-0123456789',
	dbPath: e.APP_DB_PATH ?? './data/app.db',
	/** Daily snapshots kept in <data dir>/backups. 0 turns backups off. */
	backupKeep: /^\d+$/.test(e.APP_BACKUP_KEEP?.trim() ?? '') ? Number(e.APP_BACKUP_KEEP) : 7,
	allowSignup: bool(e.APP_ALLOW_SIGNUP, true),
	/** Emails (comma-separated) that can open /admin. Empty = no admin page. */
	adminEmails: (e.APP_ADMIN_EMAILS ?? '')
		.split(',')
		.map((s) => s.trim().toLowerCase())
		.filter(Boolean),
	demoEnabled: bool(e.APP_DEMO_ENABLED, true),
	tmdbKey: e.TMDB_API_KEY || '',
	google:
		e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
			? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET }
			: null,
	github:
		e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET
			? { clientId: e.GITHUB_CLIENT_ID, clientSecret: e.GITHUB_CLIENT_SECRET }
			: null,
	smtpUrl: e.SMTP_URL || '',
	smtpFrom: e.SMTP_FROM || '',
	/** Web Push (VAPID). When unset, a key pair is generated once and kept in the DB (notify/push.ts). */
	vapid: {
		publicKey: e.APP_VAPID_PUBLIC_KEY || '',
		privateKey: e.APP_VAPID_PRIVATE_KEY || '',
		subject: e.APP_VAPID_SUBJECT || ''
	},
	/** How often the in-process notification scheduler runs (ms). 0 disables it. */
	notifyTickMs: Number(e.APP_NOTIFY_TICK_MS ?? 5 * 60 * 1000),
	/** Places provider ('osm'): Photon for search, optional Nominatim lookup for details. */
	places: {
		enabled: bool(e.APP_PLACES_ENABLED, true),
		photonUrl: url(e.PHOTON_URL, 'https://photon.komoot.io'),
		nominatimUrl: url(e.NOMINATIM_URL, 'https://nominatim.openstreetmap.org'),
		contactEmail: e.APP_CONTACT_EMAIL || ''
	},
	/** Books provider ('openlibrary'), no key needed; "off" disables it. */
	openLibraryUrl: url(e.OPENLIBRARY_URL, 'https://openlibrary.org'),
	/** Map tiles on place pages ({z}/{x}/{y}); "off" hides the map. */
	mapTilesUrl: url(e.APP_MAP_TILES_URL, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
	appVersion: e.npm_package_version || '0.0.1',
	guestTtlMs: 24 * 60 * 60 * 1000,
	guestItemCap: Number(e.APP_GUEST_ITEM_CAP ?? 500),
	/** Raises Better Auth's per-window request limit (incl. sign-up/sign-in). Unset = Better Auth defaults.
	 * For test environments, where every request shares one bucket because no client IP is visible. */
	authRateLimitMax: Number(e.APP_AUTH_RATE_LIMIT_MAX) || 0
};

/** What the client needs to know (safe to expose). The admin toggles (instance.ts) apply on top of env. */
export function publicConfig(s: {
	allowSignup: boolean;
	demoEnabled: boolean;
	google: boolean;
	github: boolean;
	email: boolean;
}) {
	return {
		allowSignup: s.allowSignup,
		demoEnabled: s.demoEnabled,
		oauth: { google: s.google, github: s.github },
		providers: {
			tmdb: !!env.tmdbKey,
			osm: env.places.enabled && !!env.places.photonUrl,
			openlibrary: !!env.openLibraryUrl
		},
		mapTilesUrl: env.mapTilesUrl,
		passwordResetEmail: s.email,
		notifications: { email: s.email, push: true }
	};
}
export type PublicConfig = ReturnType<typeof publicConfig>;
