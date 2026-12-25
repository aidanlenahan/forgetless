import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listBackups, runBackup } from '../../src/lib/server/backup';

const day = (d: number) => new Date(Date.UTC(2026, 0, d, 3));

describe('runBackup', () => {
	let root: string;
	let dir: string;
	let db: Database.Database;
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), 'forgetless-backup-'));
		dir = join(root, 'backups');
		db = new Database(join(root, 'app.db'));
		db.pragma('journal_mode = WAL');
		db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('kept')");
	});
	afterEach(() => {
		db.close();
		rmSync(root, { recursive: true, force: true });
	});

	it('writes a readable snapshot that includes rows still in the WAL', () => {
		const file = runBackup(db, dir, 7, day(1))!;
		const copy = new Database(file, { readonly: true });
		expect(copy.prepare('SELECT v FROM t').pluck().get()).toBe('kept');
		copy.close();
		expect(readdirSync(dir)).toEqual(['app-2026-01-01.db']);
	});

	it('makes one backup a day', () => {
		expect(runBackup(db, dir, 7, day(1))).not.toBeNull();
		expect(runBackup(db, dir, 7, day(1))).toBeNull();
	});

	it('keeps the newest N and leaves other files alone', () => {
		runBackup(db, dir, 2, day(1));
		writeFileSync(join(dir, 'my-copy.db'), 'mine');
		runBackup(db, dir, 2, day(2));
		runBackup(db, dir, 2, day(3));
		expect(listBackups(dir)).toEqual(['app-2026-01-03.db', 'app-2026-01-02.db']);
		expect(existsSync(join(dir, 'my-copy.db'))).toBe(true);
	});

	it('replaces a leftover temporary file and does nothing when turned off', () => {
		expect(runBackup(db, dir, 0, day(1))).toBeNull();
		expect(existsSync(dir)).toBe(false);
		runBackup(db, dir, 7, day(1));
		writeFileSync(join(dir, 'app-2026-01-02.db.tmp'), 'half');
		expect(runBackup(db, dir, 7, day(2))).not.toBeNull();
		expect(readdirSync(dir).some((f) => f.endsWith('.tmp'))).toBe(false);
	});
});
