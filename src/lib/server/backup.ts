// Nightly instance backups: a consistent VACUUM INTO snapshot in <data dir>/backups, newest N kept.
// Runs inside the app process. The file name carries the date, so a restart never makes a second one.
import type BetterSqlite3 from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Only files this module made are ever pruned. */
const NAME_RE = /^app-\d{4}-\d{2}-\d{2}\.db$/;

export const backupName = (now: Date) => `app-${now.toISOString().slice(0, 10)}.db`;

/** Backup file names in `dir`, newest first. */
export function listBackups(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((f) => NAME_RE.test(f))
		.sort()
		.reverse();
}

/** Makes today's (UTC) backup unless it exists, then prunes. Returns the new file's path, or null. */
export function runBackup(
	sqlite: BetterSqlite3.Database,
	dir: string,
	keep: number,
	now = new Date()
): string | null {
	if (keep < 1) return null;
	const target = join(dir, backupName(now));
	if (existsSync(target)) return null;
	mkdirSync(dir, { recursive: true });
	// Written under a temporary name first, so a crash can't leave a half backup that looks complete.
	const tmp = `${target}.tmp`;
	rmSync(tmp, { force: true });
	sqlite.prepare('VACUUM INTO ?').run(tmp);
	renameSync(tmp, target);
	for (const old of listBackups(dir).slice(keep)) rmSync(join(dir, old), { force: true });
	return target;
}
