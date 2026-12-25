// Matches import records to provider entries. Films and shows (TMDB): IMDb ids use the exact /find lookup;
// everything else searches by title and accepts a result whose normalised title is equal and year is within
// ±1. Books (Open Library): by ISBN, then by title and author.
// Calls go through the shared search LRU and the catalog_entries cache (selectEntry), are limited to a few
// at a time and back off on 429.
import type { DB } from '../db';
import { cachedSearch, selectEntry, ProviderError, type Provider } from '../providers';
import type { CatalogEntry, CatalogHit } from '../../shared/types';
import type { ImportRecord } from './types';
import { normTitle } from './util';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface MatchOptions {
	db: DB;
	provider: Provider | null;
	sleep?: (ms: number) => Promise<void>;
	maxRetries?: number;
}

export async function withRetry<T>(
	fn: () => Promise<T>,
	opts: Pick<MatchOptions, 'sleep' | 'maxRetries'> = {}
): Promise<T> {
	const wait = opts.sleep ?? sleep;
	const max = opts.maxRetries ?? 5;
	for (let attempt = 0; ; attempt++) {
		try {
			return await fn();
		} catch (e) {
			// 503 with a retry time is our own throttle saying the queue is full.
			const busy =
				e instanceof ProviderError && (e.status === 429 || (e.status === 503 && !!e.retryAfter));
			if (busy && attempt < max) {
				await wait(e.retryAfter ? e.retryAfter * 1000 : Math.min(500 * 2 ** attempt, 10_000));
				continue;
			}
			throw e;
		}
	}
}

/** Runs `fn` over `items` with at most `n` in flight. Results keep input order. */
export async function mapLimit<T, R>(
	items: T[],
	n: number,
	fn: (x: T, i: number) => Promise<R>
): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i], i);
		}
	};
	await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
	return out;
}

/** Best search hit: same normalised title and year within ±1 (closest year first). */
export function bestHit(hits: CatalogHit[], title: string, year: number | null): CatalogHit | null {
	const t = normTitle(title);
	const ok = hits.filter(
		(h) =>
			normTitle(h.title) === t && (year == null || (h.year != null && Math.abs(h.year - year) <= 1))
	);
	if (!ok.length) return null;
	if (year == null) return ok[0];
	return [...ok].sort((a, b) => Math.abs(a.year! - year) - Math.abs(b.year! - year))[0];
}

export const matchable = (rec: ImportRecord) =>
	rec.kind === 'movie' || rec.kind === 'tv' || rec.kind === 'book';

/** Goodreads adds the series to titles: "The Left Hand of Darkness (Hainish Cycle, #4)". */
export const bookTitle = (title: string) => title.replace(/\s*\([^()]*#[^()]*\)\s*$/, '').trim();

/** First hit with the same title (a subtitle may be missing on either side) and the author's last name. */
export function bestBookHit(hits: CatalogHit[], title: string, author: string): CatalogHit | null {
	const forms = (t: string) => new Set([normTitle(t), normTitle(t.split(':')[0])]);
	const want = forms(title);
	const last = normTitle(author).split(' ').at(-1);
	if (!last) return null;
	return (
		hits.find(
			(h) =>
				[...forms(h.title)].some((t) => t && want.has(t)) &&
				normTitle(h.subtitle ?? '')
					.split(' ')
					.includes(last)
		) ?? null
	);
}

async function findBook(
	rec: ImportRecord,
	provider: Provider,
	opts: MatchOptions
): Promise<CatalogHit | null> {
	const { isbn, author } = rec.customFields;
	if (typeof isbn === 'string' && isbn && provider.findByExternalId) {
		const [hit] = await withRetry(() => provider.findByExternalId!('isbn', isbn), opts);
		if (hit) return hit;
	}
	if (typeof author !== 'string' || !author) return null; // a title alone is too vague for books
	const title = bookTitle(rec.title);
	const hits = await withRetry(() => cachedSearch(provider, `${title} ${author}`), opts);
	return bestBookHit(hits, title, author);
}

/** Returns the catalog entry for a record, or null when there's no confident match (or no provider). */
export async function matchRecord(
	rec: ImportRecord,
	opts: MatchOptions
): Promise<CatalogEntry | null> {
	const { provider, db } = opts;
	if (!provider || !matchable(rec)) return null;
	const select = (hit: CatalogHit) =>
		withRetry(() => selectEntry(provider, hit.externalId, hit.kind, db), opts);
	try {
		if (rec.kind === 'book') {
			if (!provider.kinds.includes('book')) return null;
			const book = await findBook(rec, provider, opts);
			return book ? await select(book) : null;
		}
		const kind = rec.kind as 'movie' | 'tv';
		if (rec.imdbId && provider.findByExternalId) {
			const hits = await withRetry(() => provider.findByExternalId!('imdb', rec.imdbId!), opts);
			const hit = hits.find((h) => h.kind === kind) ?? hits[0];
			if (hit) return await select(hit);
		}
		if (!provider.kinds.includes(kind)) return null;
		let hit: CatalogHit | null = null;
		if (rec.year) {
			const hits = await withRetry(
				() => cachedSearch(provider, rec.title, { kind, year: rec.year! }),
				opts
			);
			hit = bestHit(hits, rec.title, rec.year);
		}
		if (!hit) {
			const hits = await withRetry(() => cachedSearch(provider, rec.title, { kind }), opts);
			hit = bestHit(hits, rec.title, rec.year);
		}
		return hit ? await select(hit) : null;
	} catch (e) {
		if (e instanceof ProviderError) return null; // provider down / not found: import as custom
		throw e;
	}
}
