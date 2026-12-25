import { describe, it, expect, beforeEach } from 'vitest';
import {
	purgeExpiredGuests,
	seedDemoData,
	markGuest,
	itemCountAfter,
	isGuestUser,
	parseUpgrade,
	upgradeGuest,
	DEMO_ITEMS
} from '../../src/lib/server/demo';
import { applyMutations, pull, searchItems } from '../../src/lib/server/repo';
import { seedDefaultCategories } from '../../src/lib/server/seed';
import type { DB } from '../../src/lib/server/db';
import { makeDb, addUser, cat, item, log } from './helpers';

let db: DB;
beforeEach(() => {
	db = makeDb();
});

const count = (sql: string, ...args: unknown[]) =>
	(db.sqlite.prepare(sql).get(...args) as { n: number }).n;

describe('purgeExpiredGuests', () => {
	it('deletes expired guests and all their data, keeps others', () => {
		const now = Date.now();
		const expired = addUser(db, undefined, { guest: true, guestExpiresAt: now - 1 });
		const fresh = addUser(db, undefined, { guest: true, guestExpiresAt: now + 60_000 });
		const regular = addUser(db);
		for (const u of [expired, fresh, regular]) {
			const c = cat();
			const i = item(c.id, { title: 'Severance', tags: ['x'] });
			applyMutations(
				u,
				[
					{ kind: 'category', row: c },
					{ kind: 'item', row: i },
					{ kind: 'logEntry', row: log(i.id) }
				],
				db
			);
		}
		db.sqlite
			.prepare(
				"INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES ('s1', ?, 't1', ?, ?, ?)"
			)
			.run(now + 1e6, now, now, expired);

		expect(purgeExpiredGuests(db, now)).toBe(1);
		expect(count('SELECT COUNT(*) AS n FROM user WHERE id = ?', expired)).toBe(0);
		for (const t of ['categories', 'items', 'log_entries', 'items_fts', 'session'])
			expect(count(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`, expired)).toBe(0);
		expect(count('SELECT COUNT(*) AS n FROM item_tags')).toBe(2);
		expect(searchItems(fresh, 'severance', 50, db)).toHaveLength(1);
		expect(searchItems(regular, 'severance', 50, db)).toHaveLength(1);
		expect(purgeExpiredGuests(db, now)).toBe(0);
	});
});

describe('demo → real account', () => {
	const to = { email: 'new@example.test', name: 'New', passwordHash: 'hash' };
	const addLogin = (userId: string) =>
		db.sqlite
			.prepare(
				"INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (?, ?, 'credential', ?, 'old', 1, 1)"
			)
			.run(`a-${userId}`, userId, userId);

	it('keeps the lists and stops the purge', () => {
		const now = Date.now();
		const u = addUser(db, undefined, { guest: true, guestExpiresAt: now - 1 });
		addLogin(u);
		seedDemoData(u, db);
		const before = count('SELECT COUNT(*) AS n FROM items WHERE user_id = ?', u);
		upgradeGuest(u, to, db, now);
		expect(purgeExpiredGuests(db, now)).toBe(0);
		expect(isGuestUser(u, db)).toBe(false);
		expect(count('SELECT COUNT(*) AS n FROM items WHERE user_id = ?', u)).toBe(before);
		expect(db.sqlite.prepare('SELECT password FROM account WHERE user_id = ?').get(u)).toEqual({
			password: 'hash'
		});
		expect(() => upgradeGuest(u, { ...to, email: 'x@example.test' }, db)).toThrow(/not a demo/);
	});

	it("refuses an email that's taken and changes nothing", () => {
		const taken = addUser(db);
		const { email } = db.sqlite.prepare('SELECT email FROM user WHERE id = ?').get(taken) as {
			email: string;
		};
		const u = addUser(db, undefined, { guest: true, guestExpiresAt: 1 });
		addLogin(u);
		expect(() => upgradeGuest(u, { ...to, email }, db)).toThrow(/already has an account/);
		expect(isGuestUser(u, db)).toBe(true);
	});

	it('validates like sign-up', () => {
		expect(parseUpgrade({ email: ' Me@Example.test ', password: 'long enough' })).toEqual({
			email: 'me@example.test',
			password: 'long enough',
			name: 'me'
		});
		for (const bad of [null, { email: 'x', password: 'long enough' }])
			expect(() => parseUpgrade(bad)).toThrow(/valid email/);
		expect(() => parseUpgrade({ email: 'a@demo.invalid', password: 'long enough' })).toThrow();
		expect(() => parseUpgrade({ email: 'a@b.test', password: 'short' })).toThrow(/8 characters/);
	});
});

describe('seedDemoData', () => {
	it('creates realistic sample data across default categories', () => {
		const u = addUser(db);
		seedDefaultCategories(u, db);
		markGuest(u, db, 1000, 5000);
		const res = seedDemoData(u, db);
		const p = pull(u, 0, db);
		expect(p.items).toHaveLength(DEMO_ITEMS.length);
		expect(p.items.length).toBeGreaterThanOrEqual(20);
		expect(res.skipped).toBe(0);
		expect(
			new Set(p.items.map((i) => p.categories.find((c) => c.id === i.categoryId)?.name)).size
		).toBe(6);
		expect(p.logEntries.length).toBeGreaterThan(8);
		expect(p.catalogEntries.length).toBeGreaterThanOrEqual(4);
		const tmdb = p.catalogEntries.filter((c) => c.source === 'tmdb');
		expect(tmdb.every((c) => c.imageUrl?.startsWith('https://image.tmdb.org/'))).toBe(true);
		// Eat / Visit / Drink use the places provider; a few demo places carry real OSM entries.
		expect(
			p.categories
				.filter((c) => c.provider === 'osm')
				.map((c) => c.name)
				.sort()
		).toEqual(['Drink', 'Eat', 'Visit']);
		const osm = p.catalogEntries.filter((c) => c.source === 'osm');
		expect(osm.length).toBeGreaterThanOrEqual(3);
		const katz = osm.find((c) => c.externalId === 'node:1915398676');
		expect(katz?.data.formatted_address).toBe(
			'205 East Houston Street, Manhattan, New York 10002, United States'
		);
		expect(katz?.subtitle).toBe('Deli · Manhattan, New York');
		const oldest = Math.min(...p.items.map((i) => i.createdAt));
		expect(Date.now() - oldest).toBeGreaterThan(200 * 86_400_000);
		expect(
			db.sqlite.prepare('SELECT is_guest, guest_expires_at FROM user WHERE id = ?').get(u)
		).toEqual({
			is_guest: 1,
			guest_expires_at: 6000
		});
		// seeding twice for different guests shares catalog rows
		const v = addUser(db);
		seedDemoData(v, db);
		expect(count('SELECT COUNT(*) AS n FROM catalog_entries')).toBe(p.catalogEntries.length);
	});
});

describe('itemCountAfter (guest cap)', () => {
	it('counts only new, non-deleted items', () => {
		const u = addUser(db);
		const c = cat();
		const a = item(c.id);
		applyMutations(
			u,
			[
				{ kind: 'category', row: c },
				{ kind: 'item', row: a }
			],
			db
		);
		const b = item(c.id);
		expect(
			itemCountAfter(
				u,
				[
					{ kind: 'item', row: { ...a, title: 'edit' } },
					{ kind: 'item', row: b },
					{ kind: 'item', row: { ...b, title: 'again' } },
					{ kind: 'item', row: item(c.id, { deletedAt: 1 }) },
					{ kind: 'category', row: cat() }
				],
				db
			)
		).toBe(2);
	});
});
