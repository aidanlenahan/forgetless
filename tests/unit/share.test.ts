import { describe, it, expect } from 'vitest';
import { parseShare } from '../../src/lib/shared/share';

const share = (o: Record<string, string>) => parseShare(new URLSearchParams(o));

describe('parseShare', () => {
	it('splits a title and link sent together as text (Android)', () => {
		expect(share({ text: 'Arrival (2016) https://www.imdb.com/title/tt2543164/' })).toEqual({
			text: 'Arrival (2016)',
			source: 'https://www.imdb.com/title/tt2543164/',
			provider: 'tmdb'
		});
	});

	it('prefers the title and url fields and drops the site name', () => {
		expect(
			share({
				title: 'Piranesi - Goodreads',
				text: 'Check this out',
				url: 'https://www.goodreads.com/book/show/1'
			})
		).toEqual({
			text: 'Piranesi',
			source: 'https://www.goodreads.com/book/show/1',
			provider: 'openlibrary'
		});
	});

	it('recognises map links but not other Google pages or lookalike hosts', () => {
		expect(share({ url: 'https://www.google.com/maps/place/Katz' }).provider).toBe('osm');
		expect(share({ url: 'https://maps.app.goo.gl/abc' }).provider).toBe('osm');
		expect(share({ url: 'https://www.google.com/search?q=maps' }).provider).toBeNull();
		expect(share({ url: 'https://notimdb.com/x' }).provider).toBeNull();
	});

	it('handles plain text, a bare link, nothing, and unsafe schemes', () => {
		expect(share({ text: 'Try the ramen place' })).toMatchObject({
			text: 'Try the ramen place',
			source: ''
		});
		expect(share({ text: 'https://example.com/a.' })).toMatchObject({
			text: '',
			source: 'https://example.com/a'
		});
		expect(share({})).toEqual({ text: '', source: '', provider: null });
		expect(share({ url: 'javascript:alert(1)' }).source).toBe('');
	});
});
