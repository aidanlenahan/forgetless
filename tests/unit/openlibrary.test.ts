import { describe, it, expect, vi } from 'vitest';
import {
	authorLine,
	cleanDescription,
	createOpenLibraryProvider,
	mapBookHit,
	parseWorkId
} from '../../src/lib/server/providers/openlibrary';
import { Throttle } from '../../src/lib/server/providers/throttle';
import { ProviderError } from '../../src/lib/server/providers/types';

const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});

const omens = {
	key: '/works/OL453936W',
	title: 'Good Omens',
	author_name: ['Terry Pratchett', 'Neil Gaiman'],
	first_publish_year: 1990,
	cover_i: 123,
	number_of_pages_median: 400
};

const provider = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) =>
	createOpenLibraryProvider({
		baseUrl: 'https://books.test/',
		userAgent: 'Forgetless/test',
		fetchImpl,
		throttle: new Throttle(0)
	});

describe('mapping', () => {
	it('maps a work to a hit with authors, year and cover', () => {
		expect(mapBookHit(omens)).toEqual({
			source: 'openlibrary',
			externalId: 'OL453936W',
			kind: 'book',
			title: 'Good Omens',
			subtitle: 'Terry Pratchett, Neil Gaiman',
			year: 1990,
			imageUrl: 'https://covers.openlibrary.org/b/id/123-M.jpg'
		});
	});

	it('copes with missing fields and rejects anything that is not a titled work', () => {
		expect(mapBookHit({ key: '/works/OL1W', title: 'Bare', cover_i: -1 })).toMatchObject({
			subtitle: null,
			year: null,
			imageUrl: null
		});
		expect(mapBookHit({ key: '/works/OL1W' })).toBeNull();
		expect(mapBookHit({ key: '/authors/OL1A', title: 'Nope' })).toBeNull();
	});

	it('shortens long author lists and drops repeats', () => {
		expect(authorLine(['A', 'A', ' B '])).toBe('A, B');
		expect(authorLine(['A', 'B', 'C', 'D'])).toBe('A, B and 2 more');
		expect(authorLine(undefined)).toBeNull();
	});

	it('reads both description shapes and trims the footer', () => {
		expect(cleanDescription('An angel.\r\n\r\n----------\r\nAlso in: X')).toBe('An angel.');
		expect(cleanDescription({ value: ' A demon. ([source][1])' })).toBe('A demon.');
		expect(cleanDescription(undefined)).toBeNull();
	});

	it('turns Markdown descriptions into plain text and shortens long ones', () => {
		expect(
			cleanDescription(
				'[Comment by A. Critic](https://x.test/a):\n> A *great* book.\n> **Read it.**\n\n[1]: https://x.test/b'
			)
		).toBe('Comment by A. Critic:\nA great book.\nRead it.');
		expect(cleanDescription('Find snake_case_name [sic] at 3 * 4.')).toBe(
			'Find snake_case_name [sic] at 3 * 4.'
		);
		const long = cleanDescription('One more sentence. '.repeat(200))!;
		expect(long.length).toBeLessThanOrEqual(1200);
		expect(long.endsWith('sentence.')).toBe(true);
	});

	it('accepts work ids only', () => {
		expect(parseWorkId('/works/OL453936W')).toBe('OL453936W');
		for (const bad of ['OL1A', '../admin', 'OL1W/../x', ''])
			expect(() => parseWorkId(bad)).toThrow(ProviderError);
	});
});

describe('provider', () => {
	it('searches, then builds details without searching again', async () => {
		const f = vi.fn(async (url: string, _init?: RequestInit) =>
			url.includes('/search.json')
				? jsonRes({ docs: [omens, { key: '/works/OL2W' }] })
				: jsonRes({ description: 'The world ends on Saturday.' })
		);
		const p = provider(f);
		const hits = await p.search(' good omens ');
		expect(hits.map((h) => h.externalId)).toEqual(['OL453936W']);
		const url = new URL(f.mock.calls[0][0]);
		expect(url.origin + url.pathname).toBe('https://books.test/search.json');
		expect(url.searchParams.get('q')).toBe('good omens');
		expect(f.mock.calls[0][1]?.headers).toMatchObject({ 'user-agent': 'Forgetless/test' });

		const entry = await p.getDetails('OL453936W');
		expect(f).toHaveBeenCalledTimes(2);
		expect(entry).toMatchObject({
			title: 'Good Omens',
			imageUrl: 'https://covers.openlibrary.org/b/id/123-L.jpg',
			data: {
				overview: 'The world ends on Saturday.',
				author: 'Terry Pratchett, Neil Gaiman',
				pages: 400
			}
		});
	});

	it('looks an unseen work up by key and survives a failed description request', async () => {
		const f = vi.fn(async (url: string) =>
			url.includes('/search.json') ? jsonRes({ docs: [omens] }) : jsonRes({}, 500)
		);
		const entry = await provider(f).getDetails('OL453936W');
		expect(new URL(f.mock.calls[0][0]).searchParams.get('q')).toBe('key:/works/OL453936W');
		expect(entry).toMatchObject({ title: 'Good Omens', data: { overview: null } });
	});

	it('reports missing works, rate limits and outages', async () => {
		await expect(
			provider(async () => jsonRes({ docs: [] })).getDetails('OL9W')
		).rejects.toMatchObject({ status: 404 });
		await expect(
			provider(async () => jsonRes({}, 429, { 'retry-after': '7' })).search('dune')
		).rejects.toMatchObject({ status: 429, retryAfter: 7 });
		await expect(
			provider(async () => {
				throw new Error('down');
			}).search('dune')
		).rejects.toMatchObject({ status: 502 });
	});
});
