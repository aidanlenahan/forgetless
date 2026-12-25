// Books provider (id 'openlibrary') backed by Open Library. No API key.
// - Search: /search.json, one hit per work (all editions of a book share one).
// - Details: the search result the user picked (remembered in memory for a few hours, otherwise looked up
//   again by key) plus the work record, which has the description. A failed work lookup is not fatal.
// External ids are work ids such as "OL45804W".
import type { CatalogHit } from '../../shared/types';
import { LruCache } from '../lru';
import { Throttle } from './throttle';
import {
	ProviderError,
	type FetchLike,
	type Provider,
	type ProviderEntry,
	type SearchOpts
} from './types';

const COVERS = 'https://covers.openlibrary.org/b/id';
const FIELDS = [
	'key',
	'title',
	'subtitle',
	'author_name',
	'first_publish_year',
	'cover_i',
	'number_of_pages_median'
].join(',');
const DAY = 24 * 60 * 60 * 1000;
export const BOOKS_DETAILS_TTL_MS = 30 * DAY;

export interface OpenLibraryDoc {
	key?: string;
	title?: string;
	subtitle?: string;
	author_name?: string[];
	first_publish_year?: number;
	cover_i?: number;
	number_of_pages_median?: number;
}

export interface OpenLibraryWork {
	description?: string | { value?: string };
	subjects?: string[];
}

/** "OL45804W" or "/works/OL45804W" -> "OL45804W" */
export function parseWorkId(externalId: string): string {
	const m = /^(?:\/works\/)?(OL\d{1,12}W)$/i.exec(externalId.trim());
	if (!m) throw new ProviderError('invalid Open Library id', 400);
	return m[1].toUpperCase();
}

/** "Terry Pratchett, Neil Gaiman", or "A, B and 3 more" for long lists. */
export function authorLine(names: string[] | undefined): string | null {
	const list = [...new Set((names ?? []).map((n) => n.trim()).filter(Boolean))];
	if (!list.length) return null;
	return list.length > 3
		? `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`
		: list.join(', ');
}

const coverUrl = (id: number | undefined, size: 'M' | 'L') =>
	id && id > 0 ? `${COVERS}/${id}-${size}.jpg` : null;

export function mapBookHit(d: OpenLibraryDoc): CatalogHit | null {
	if (!d.title || !/^\/works\/OL\d+W$/.test(d.key ?? '')) return null;
	return {
		source: 'openlibrary',
		externalId: parseWorkId(d.key!),
		kind: 'book',
		title: d.title,
		subtitle: authorLine(d.author_name),
		year: d.first_publish_year ?? null,
		imageUrl: coverUrl(d.cover_i, 'M')
	};
}

const MAX_DESCRIPTION = 1200;

/** Descriptions are Markdown; the app shows plain text. */
const stripMarkdown = (s: string) =>
	s
		.replace(/!?\[([^\]]*)\]\s?(\([^)\s]*\)|\[[^\]]*\])/g, '$1')
		.replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, '')
		.replace(/^[ \t]*(>[ \t]*)+/gm, '')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/(\*\*|__)(?=\S)(.+?)\1/g, '$2')
		.replace(/(^|[\s("“])([*_])(?=\S)(.+?)\2(?=[\s.,;:!?)"”]|$)/gm, '$1$3');

/** Cuts a long text after the last full sentence that fits. */
function shorten(s: string, max: number): string {
	if (s.length <= max) return s;
	const cut = s.slice(0, max);
	const end = Math.max(...['. ', '! ', '? ', '.\n', '!\n', '?\n'].map((x) => cut.lastIndexOf(x)));
	return end > max / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' ')).trim()}…`;
}

/** Descriptions often end with a source link or a list of related editions after a "----" rule. */
export function cleanDescription(d: OpenLibraryWork['description']): string | null {
	const text = typeof d === 'string' ? d : d?.value;
	if (!text) return null;
	const body = text
		.replace(/\r\n/g, '\n')
		.split(/\n\s*-{4,}/)[0]
		.replace(/\(\[source\]\[\d+\]\)|\[source\]\[\d+\]/gi, '');
	const plain = stripMarkdown(body)
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	return shorten(plain, MAX_DESCRIPTION) || null;
}

export function mapBookDetails(
	d: OpenLibraryDoc,
	work: OpenLibraryWork | null,
	now = Date.now()
): ProviderEntry {
	const hit = mapBookHit(d);
	if (!hit) throw new ProviderError('Not found on Open Library', 404);
	return {
		...hit,
		imageUrl: coverUrl(d.cover_i, 'L'),
		data: {
			overview: cleanDescription(work?.description),
			author: hit.subtitle,
			subtitle: d.subtitle ?? null,
			pages: d.number_of_pages_median ?? null,
			openlibrary_url: `https://openlibrary.org/works/${hit.externalId}`
		},
		fetchedAt: now
	};
}

export interface OpenLibraryOptions {
	baseUrl: string;
	userAgent: string;
	fetchImpl?: FetchLike;
	throttle?: Throttle;
}

export function createOpenLibraryProvider(opts: OpenLibraryOptions): Provider {
	const base = opts.baseUrl.replace(/\/+$/, '');
	const fetchImpl = opts.fetchImpl ?? ((u, i) => fetch(u, i));
	// Open Library allows 1 request/s, or 3/s for clients whose User-Agent names a contact.
	const throttle =
		opts.throttle ??
		new Throttle(opts.userAgent.includes('@') ? 350 : 1000, 3000, undefined, undefined, 'Book');
	const seen = new LruCache<OpenLibraryDoc>(2000, 6 * 60 * 60 * 1000);

	async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
		let res: Response;
		try {
			res = await throttle.run(() =>
				fetchImpl(`${base}${path}`, {
					headers: { 'user-agent': opts.userAgent, accept: 'application/json' },
					signal: signal ?? AbortSignal.timeout(8000)
				})
			);
		} catch (e) {
			if (e instanceof ProviderError) throw e;
			throw new ProviderError(`Open Library request failed: ${(e as Error).message}`, 502);
		}
		if (res.status === 404) throw new ProviderError('Not found on Open Library', 404);
		if (res.status === 429) {
			const err = new ProviderError('Open Library rate limit hit', 429);
			err.retryAfter = Number(res.headers.get('retry-after')) || null;
			throw err;
		}
		if (!res.ok) throw new ProviderError(`Open Library responded ${res.status}`, 502);
		return (await res.json()) as T;
	}

	const search = async (q: string, limit: number, signal?: AbortSignal) => {
		const params = new URLSearchParams({ q, limit: String(limit), fields: FIELDS });
		const body = await get<{ docs?: OpenLibraryDoc[] }>(`/search.json?${params}`, signal);
		return body.docs ?? [];
	};

	const toHits = (docs: OpenLibraryDoc[]) => {
		const hits: CatalogHit[] = [];
		for (const d of docs) {
			const hit = mapBookHit(d);
			if (!hit) continue;
			seen.set(hit.externalId, d);
			hits.push(hit);
		}
		return hits;
	};

	return {
		id: 'openlibrary',
		kinds: ['book'],
		attribution: { text: 'Book data from Open Library', url: 'https://openlibrary.org/' },
		detailsTtlMs: BOOKS_DETAILS_TTL_MS,
		async search(q: string, o: SearchOpts = {}) {
			const query = q.trim();
			if (!query) return [];
			return toHits(await search(query, o.limit ?? 8, o.signal));
		},
		async findByExternalId(source: 'imdb' | 'isbn', id: string) {
			const isbn = id.replace(/[\s-]/g, '').toUpperCase();
			if (source !== 'isbn' || !/^(\d{9}[\dX]|\d{13})$/.test(isbn)) return [];
			return toHits(await search(`isbn:${isbn}`, 1));
		},
		async getDetails(externalId: string) {
			const id = parseWorkId(externalId);
			const doc = seen.get(id) ?? (await search(`key:/works/${id}`, 1))[0];
			if (!doc) throw new ProviderError('Not found on Open Library', 404);
			const work = await get<OpenLibraryWork>(`/works/${id}.json`).catch(() => null);
			return mapBookDetails(doc, work);
		}
	};
}
