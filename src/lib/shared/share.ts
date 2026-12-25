// Turns what the OS share sheet sends (Web Share Target) into a capture draft.
export interface SharedCapture {
	/** Text for the capture box. */
	text: string;
	/** Link for the item's Source field. */
	source: string;
	/** Provider whose list the link most likely belongs to. */
	provider: 'tmdb' | 'openlibrary' | 'osm' | null;
}

const URL_RE = /https?:\/\/[^\s<>"]+/i;
const SITE_SUFFIX =
	/\s+[-–—|•·]\s+(?:IMDb|YouTube|Letterboxd|Goodreads|Open Library|The Movie Database(?: \(TMDB\))?|Google Maps)\s*$/i;
const HOSTS: [RegExp, NonNullable<SharedCapture['provider']>][] = [
	[/(^|\.)(imdb\.com|letterboxd\.com|boxd\.it|themoviedb\.org)$/, 'tmdb'],
	[/(^|\.)(goodreads\.com|openlibrary\.org)$/, 'openlibrary'],
	[/(^|\.)(maps\.app\.goo\.gl|maps\.google\.com|maps\.apple\.com|openstreetmap\.org)$/, 'osm']
];

function parseUrl(raw: string): URL | null {
	try {
		const u = new URL(raw);
		return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
	} catch {
		return null;
	}
}

/** Android apps usually put the link in `text`, often after a title; `url` is mostly empty there. */
export function parseShare(params: Pick<URLSearchParams, 'get'>): SharedCapture {
	const field = (k: string) => (params.get(k) ?? '').trim();
	const body = field('text');
	const inText = URL_RE.exec(body)?.[0] ?? '';
	const link = parseUrl(field('url')) ?? parseUrl(inText.replace(/[).,!?]+$/, ''));
	const rest = (inText ? body.replace(inText, ' ') : body).replace(/\s+/g, ' ').trim();
	const text = (field('title') || rest).replace(URL_RE, '').replace(SITE_SUFFIX, '').trim();
	const host = link?.hostname.toLowerCase() ?? '';
	const googleMaps = /(^|\.)google\.[a-z.]+$/.test(host) && link!.pathname.startsWith('/maps');
	return {
		text: text.slice(0, 200),
		source: link?.href ?? '',
		provider: googleMaps ? 'osm' : (HOSTS.find(([re]) => re.test(host))?.[1] ?? null)
	};
}
