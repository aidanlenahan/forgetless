import { expect, test, type Page } from '@playwright/test';

// Open Library is stubbed with page.route, so CI never calls the public server.
const BOOK = {
	source: 'openlibrary',
	externalId: 'OL4242W',
	kind: 'book',
	title: 'The Paper Harbor',
	subtitle: 'Ada Example',
	year: 2019,
	imageUrl: null
};

async function startDemo(page: Page) {
	await page.goto('/');
	await page.getByTestId('demo-button').click();
	await expect(page.getByTestId('item-card').first()).toBeVisible({ timeout: 15_000 });
	await page.route('**/api/providers/openlibrary/search**', (r) =>
		r.fulfill({ json: { hits: [BOOK] } })
	);
	await page.route('**/api/providers/openlibrary/select', (r) =>
		r.fulfill({
			json: {
				entry: {
					...BOOK,
					id: '01900000-0000-7000-8000-00000000b00c',
					fetchedAt: Date.now(),
					data: { overview: 'A made-up book.', author: 'Ada Example', pages: 321 }
				}
			}
		})
	);
}

test('capture a book into Read with its author and details', async ({ page }) => {
	await startDemo(page);
	await page.getByTestId('capture-open').click();
	await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /Read/ }).click();
	await page.getByTestId('capture-input').fill('paper harbor');
	await expect(page.getByTestId('provider-group')).toContainText('From Open Library');
	const hit = page.getByTestId('capture-result-provider');
	await expect(hit).toContainText('Ada Example · 2019');
	await hit.click();
	await page.getByTestId('capture-save').click();

	await page.getByTestId('item-card').filter({ hasText: 'The Paper Harbor' }).first().click();
	await expect(page.getByText('A made-up book.')).toBeVisible();
	await expect(page.getByText('321')).toBeVisible();
	await expect(page.getByLabel('Author')).toHaveValue('Ada Example');
	await expect(page.getByTestId('book-attribution').getByRole('link')).toHaveAttribute(
		'href',
		'https://openlibrary.org/works/OL4242W'
	);
});

test('a shared Goodreads link opens capture on Read and keeps the link', async ({ page }) => {
	await startDemo(page);
	const link = 'https://www.goodreads.com/book/show/4242';
	await page.goto(`/share?text=${encodeURIComponent(`The Paper Harbor ${link}`)}`);
	await expect(page.getByTestId('capture-input')).toHaveValue('The Paper Harbor');
	await expect(page.getByTestId('capture-source')).toContainText(link);
	await expect(
		page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /Read/ })
	).toHaveAttribute('aria-pressed', 'true');
	await page.getByTestId('capture-result-provider').click();
	await expect(page.locator('#cap-src')).toHaveValue(link);
});
