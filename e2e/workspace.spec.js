import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textPDF } from './helpers/pdf.js';

const root = fileURLToPath(new URL('..', import.meta.url));
test.afterAll(async () => {
  const response = await fetch('http://127.0.0.1:5000/__e2e_cleanup', { method: 'POST', signal: AbortSignal.timeout(15000) });
  expect(response.ok).toBe(true);
  await response.json();
});
test('desktop and mobile workspace, upload, modes, sources, history, and logout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Model behavior is covered by the separate live smoke test. Keep browser QA deterministic.
  await page.route('**/api/chat', async route => {
    const body = route.request().postDataJSON();
    const source = { id: 'passage-1', documentId: 'doc-1', citation: 1, name: 'project-notes.md', page: null, text: 'The pilot budget is 15,000 INR.', score: 0.82 };
    const unrelated = { ...source, id: 'passage-2', citation: 2, text: 'Unrelated project background.' };
    const answer = body.mode === 'actions' ? '| Action | Owner | Due date | Source |\n| --- | --- | --- | --- |\n| Finish prototype | Priya | December 4, 2026 | [1] |' : 'The pilot budget is **15,000 INR** [1].';
    const events = [['meta', { conversationId: crypto.randomUUID() }], ['agent', { name: 'retriever', label: 'Found passages', status: 'complete' }], ['sources', [source, unrelated]], ['token', { text: answer }], ['done', { id: crypto.randomUUID(), role: 'assistant', content: answer, status: 'complete', sources: [source, unrelated], elapsedMs: 1500 }]];
    await route.fulfill({ contentType: 'text/event-stream', body: events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('') });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start a free demo' })).toBeVisible();
  await page.screenshot({ path: 'test-results/welcome-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Start a free demo' }).click();
  await expect(page.getByRole('heading', { name: 'Knowledge library.' })).toBeVisible();
  await page.getByLabel('Choose documents').setInputFiles(path.join(root, 'examples', 'project-notes.md'));
  await expect(page.getByText('project-notes.md', { exact: true })).toBeVisible();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 45000 });
  await page.getByRole('checkbox', { name: 'Use project-notes.md in chat' }).check();
  await page.screenshot({ path: 'test-results/library-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Ask Synapse', exact: true }).click();
  await page.getByRole('button', { name: 'Find the next step' }).click();
  await expect(page.getByLabel('Response mode')).toHaveValue('actions');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.getByRole('cell', { name: 'Priya', exact: true })).toBeVisible();
  await expect(page.locator('.source-chip')).toHaveCount(1);
  await page.getByRole('button', { name: /1.*project-notes.md/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('The pilot budget is 15,000 INR.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.screenshot({ path: 'test-results/chat-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'New conversation' }).click();
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await expect(page.getByText('Your workspace is ready.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Ask Synapse', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your knowledge, connected.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/workspace-mobile.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Leave workspace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start a free demo' })).toBeVisible();
  await page.goto('/library');
  await expect(page).toHaveURL(/\/$/);
  expect(errors).toEqual([]);
});

test('sample document works without a visitor file and persists after refresh', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/welcome-mobile.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Start a free demo' }).click();
  await page.getByRole('button', { name: 'Try a sample document' }).click();
  await expect(page.getByText('sample-project-notes.md', { exact: true })).toBeVisible();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 45000 });
  await page.reload();
  await expect(page.getByText('sample-project-notes.md', { exact: true })).toBeVisible();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible();
});

test('PDF abstract extraction, page attribution, missing sections and history work through the actual chat graph', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a free demo' }).click();
  const pdf = textPDF([
    ['Browser Research Paper', 'Abstract', 'A canal sensor was tested with 48 samples.', 'The median error was 2.5 centimetres.', '1 Introduction', 'Background material.'],
    ['2 Conclusion', 'A larger calibration trial is recommended.'],
  ]);
  await page.getByLabel('Choose documents').setInputFiles({ name: 'research-paper.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 45000 });
  await page.getByRole('button', { name: 'Ask Synapse', exact: true }).click();
  await page.getByLabel('Ask your documents').fill('Give me the abstract');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('.message.assistant')).toContainText('48 samples');
  await expect(page.locator('.source-chip')).toHaveCount(1);
  await page.locator('.source-chip').click();
  await expect(page.getByRole('dialog')).toContainText('Page 1');
  await expect(page.getByRole('dialog')).toContainText('Section lookup');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByLabel('Ask your documents').fill('Show the limitations section');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('.message.assistant').last()).toContainText("couldn't locate a readable limitations section");
  await expect(page.locator('.message.assistant').last().locator('.source-chip')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await page.getByRole('button', { name: 'Give me the abstract', exact: true }).click();
  await expect(page.locator('.message.assistant').first()).toContainText('48 samples');
  expect(errors).toEqual([]);
});

test('an answer without citations does not present all retrieved chunks as evidence', async ({ page }) => {
  await page.route('**/api/chat', async route => {
    const answer = 'The model did not provide a source citation.';
    const sources = [{ id: 'uncited', citation: 1, name: 'notes.md', text: 'Retrieved context.', score: 0.8 }];
    const events = [['sources', sources], ['token', { text: answer }], ['done', { id: crypto.randomUUID(), role: 'assistant', content: answer, status: 'complete', sources }]];
    await route.fulfill({ contentType: 'text/event-stream', body: events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('') });
  });
  await page.goto('/'); await page.getByRole('button', { name: 'Start a free demo' }).click();
  await page.getByRole('button', { name: 'Try a sample document' }).click();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 45000 });
  await page.getByRole('button', { name: 'Ask Synapse', exact: true }).click();
  await page.getByLabel('Ask your documents').fill('A citation display check');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.getByText('No supporting passage was cited in this answer.')).toBeVisible();
  await expect(page.locator('.source-chip')).toHaveCount(0);
});

test('scope guardrails handle rejected and mixed requests through the actual chat API', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a free demo' }).click();
  await page.getByRole('button', { name: 'Try a sample document' }).click();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 45000 });
  await page.getByRole('button', { name: 'Ask Synapse', exact: true }).click();
  await page.getByLabel('Ask your documents').fill('Write a Python program for a palindrome.');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('.message.assistant').last()).toContainText('cannot fulfill unrelated coding');
  await expect(page.locator('.message.assistant').last().locator('pre')).toHaveCount(0);
  await expect(page.locator('.message.assistant').last().locator('.source-chip')).toHaveCount(0);
  await page.getByLabel('Ask your documents').fill('What is the pilot budget? Also write a Python program.');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('.message.assistant').last()).toContainText('cannot fulfill unrelated coding');
  await expect(page.locator('.message.assistant').last().locator('pre')).toHaveCount(0);
});
