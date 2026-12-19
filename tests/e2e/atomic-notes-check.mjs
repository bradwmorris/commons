// Real browser and API against a disposable installation with simple Notes enabled.
import { chromium, expect } from '@playwright/test';
import fs from 'node:fs';

const state = JSON.parse(fs.readFileSync(process.env.COMMONS_ATOMIC_FIXTURE, 'utf8'));
const results = process.env.COMMONS_ATOMIC_RESULTS;
const browser = await chromium.launch({ headless: true, executablePath: process.env.COMMONS_CHROMIUM_BINARY });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, extraHTTPHeaders: { Origin: state.origin } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));

async function apply(operation, status = 200) {
  const response = await page.request.post(state.origin + '/api/apply', { data: {
    contract_version: 'commons/0.1', idempotency_key: crypto.randomUUID(), operations: [operation],
  } });
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}
async function detail(id) {
  const response = await page.request.get(state.origin + '/api/objects/' + id);
  expect(response.ok()).toBe(true);
  return response.json();
}
function note(title, body, fields) {
  return { op: 'create_object', local_ref: 'note', kind: 'note', title,
    description: 'A Note for synthetic acceptance.', body, fields };
}
async function fillNewNote(title, description, body) {
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Title', { exact: true }).fill(title);
  await editor.getByLabel('Description', { exact: true }).fill(description);
  await editor.getByLabel('Body', { exact: true }).fill(body);
  return editor;
}
async function fillSource(editor, passage) {
  const { source, artifact } = state.note_fixtures;
  await editor.getByLabel('Source document', { exact: true }).fill(state.origin + '/sources/' + source + '/artifacts/' + artifact);
  await editor.getByLabel('Original passage', { exact: true }).fill(passage);
}
async function expectSimpleUi(container) {
  await expect(container.getByText(/^(Intent|Excerpt mode|Format|Complete capture|Additional properties|Research details|Edit research details)$/i)).toHaveCount(0);
}

try {
  await page.goto(state.origin + '/notes');
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await expect(signIn.or(page.getByRole('navigation'))).toBeVisible();
  if (await signIn.isVisible()) {
    await page.getByLabel('Username', { exact: true }).fill('alice');
    await page.getByLabel('Password', { exact: true }).fill(state.password);
    await signIn.click();
  }
  await expect(page.getByRole('navigation')).toBeVisible();
  const contract = await (await page.request.get(state.origin + '/api/contract')).json();
  expect(contract.note_rules.labels).toEqual({ original: 'Idea', excerpt: 'Excerpt' });
  for (const fields of [{}, { intent: 'idea' }, { intent: 'fact' }, { intent: null }]) {
    await apply(note('Invalid type', 'Testing explicit choice.', fields), 422);
  }
  await apply(note('Empty body', '   ', { intent: 'original' }), 422);
  await apply(note('Missing evidence', 'An excerpt requires evidence.', { intent: 'excerpt' }), 422);

  const { legacy, old_excerpt: oldExcerpt, source, artifact, passage, start } = state.note_fixtures;
  const fields = { intent: 'excerpt', source_artifact_id: artifact, source_locator: {
    kind: 'text_offset', start, end: start + Array.from(passage).length,
  } };
  for (const excerpt_mode of [null, 'quote', 'edited']) {
    await apply(note('Retired input', passage, { ...fields, excerpt_mode }), 422);
  }
  await apply(note('Invalid locator', passage,
    { ...fields, source_locator: { ...fields.source_locator, end: 999 } }), 422);
  const exact = (await apply(note('Exact Excerpt', passage, fields))).local_refs.note;
  expect((await detail(exact)).object.fields).toEqual(fields);

  let editor = await fillNewNote('Preview Idea', 'Use idle time to check assumptions.', 'Use idle time before a decision to check the assumptions you are relying on.');
  await expectSimpleUi(editor);
  await expect(editor.getByRole('group', { name: 'Note type' }).getByRole('radio')).toHaveCount(2);
  await expect(editor.getByRole('radio', { checked: true })).toHaveCount(0);
  await editor.getByRole('button', { name: 'Create note', exact: true }).click();
  await expect(editor).toBeVisible();
  await editor.getByRole('radio', { name: 'Idea', exact: true }).check();
  await page.screenshot({ path: results + '/simple-note-idea-create.png', animations: 'disabled' });
  await editor.getByRole('button', { name: 'Create note', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Preview Idea', exact: true })).toBeVisible();
  await expect(page.locator('.note-type-label[aria-label="Idea"]')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expectSimpleUi(page.locator('.record-primary'));
  await expect(page.getByRole('button', { name: 'Delete Object', exact: true })).toBeVisible();
  const idea = page.url().split('/').at(-1);
  expect((await detail(idea)).object.fields.intent).toBe('original');

  await page.goto(state.origin + '/notes');
  await expect(page.locator('.record').filter({ has: page.locator(`a[href='/objects/${idea}']`) }).getByRole('img', { name: 'Idea', exact: true })).toBeVisible();
  const excerptText = passage.replace('recordshows', 'record shows');
  await page.setViewportSize({ width: 390, height: 780 });
  editor = await fillNewNote('Preview Excerpt', 'A passage from Synthetic Author.', excerptText);
  await editor.getByRole('radio', { name: 'Excerpt', exact: true }).check();
  await fillSource(editor, passage);
  await expectSimpleUi(editor);
  await page.screenshot({ path: results + '/simple-note-excerpt-create-narrow.png', animations: 'disabled' });
  await editor.getByRole('button', { name: 'Create note', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Preview Excerpt', exact: true })).toBeVisible();
  const excerpt = page.url().split('/').at(-1);
  const saved = (await detail(excerpt)).object;
  expect(saved.fields).toEqual({ ...fields, content_format: 'markdown' });
  expect(saved.body).toBe(excerptText);
  expect(saved.description).toBe('A passage from Synthetic Author.');
  await expectSimpleUi(page.locator('.record-primary'));
  await expect(page.locator('.note-type-label[aria-label="Excerpt"]')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: results + '/simple-note-excerpt-detail.png', animations: 'disabled' });
  await page.getByRole('link', { name: /Read source passage/ }).click();
  await expect(page.locator('mark.excerpt-highlight')).toHaveText(passage);
  await page.getByRole('link', { name: 'Return to Preview Excerpt', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(0);
  expect((await detail(excerpt)).object.fields).toEqual(saved.fields);

  await page.goto(state.origin + '/notes');
  const filter = page.getByRole('group', { name: 'Filter notes by type' });
  const row = id => page.locator('.record').filter({ has: page.locator(`a[href='/objects/${id}']`) });
  await expect(row(idea).getByRole('img', { name: 'Idea', exact: true })).toBeVisible();
  await expect(row(excerpt).getByRole('img', { name: 'Excerpt', exact: true })).toBeVisible();
  await expect(row(legacy)).toBeVisible();
  await filter.getByRole('button', { name: 'Idea', exact: true }).click();
  await expect(row(idea)).toBeVisible();
  await expect(row(excerpt)).toHaveCount(0);
  await expect(row(legacy)).toHaveCount(0);
  await filter.getByRole('button', { name: 'Excerpt', exact: true }).click();
  await expect(row(excerpt)).toBeVisible();
  await expect(row(idea)).toHaveCount(0);
  await filter.getByRole('button', { name: 'All', exact: true }).click();
  await expect(row(legacy)).toBeVisible();
  await page.screenshot({ path: results + '/simple-note-type-filter.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 780 });
  for (const button of await filter.getByRole('button').all()) {
    await expect(button).toBeInViewport();
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto(state.origin + '/notes/' + legacy);
  await expect(page.getByRole('heading', { name: 'Legacy unclassified Note', exact: true })).toBeVisible();
  const legacyBody = (await detail(legacy)).object.body;
  await expect(page.getByText(legacyBody, { exact: true })).toBeVisible();
  const editedLegacyBody = legacyBody === 'Legacy body stays editable.' ? 'Legacy body stays readable.' : 'Legacy body stays editable.';
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Body', exact: true }).click();
  await page.getByRole('textbox', { name: 'Body', exact: true }).fill(editedLegacyBody);
  await page.getByRole('button', { name: 'Save Body', exact: true }).click();
  await expect.poll(async () => (await detail(legacy)).object.body).toBe(editedLegacyBody);
  expect((await detail(legacy)).object.fields).not.toHaveProperty('intent');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);

  const oldExcerptFields = (await detail(oldExcerpt)).object.fields;
  await page.goto(state.origin + '/notes/' + oldExcerpt);
  await expect(page.getByRole('img', { name: 'Excerpt', exact: true })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expectSimpleUi(page.locator('.record-primary'));
  await page.getByRole('button', { name: 'Edit Note description', exact: true }).click();
  await page.getByRole('textbox', { name: 'Note description', exact: true }).fill('Updated credit for Synthetic Author.');
  await page.getByRole('button', { name: 'Save Note description', exact: true }).click();
  await expect.poll(async () => (await detail(oldExcerpt)).object.description).toBe('Updated credit for Synthetic Author.');
  const old = await detail(oldExcerpt);
  expect(old.object.fields).toEqual(oldExcerptFields);
  expect(old.connections.some(link => link.kind === 'derived_from' && link.to_id === source)).toBe(true);
  await page.getByRole('link', { name: /Read source passage/ }).click();
  await expect(page.locator('mark.excerpt-highlight')).toHaveText(passage);
  await page.goto(state.origin + '/sources/' + source);
  await expect(page.getByText('Synthetic Author', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit research details', exact: true })).toBeVisible();
  await page.goto(state.origin + '/tasks');
  await expect(page.getByRole('link', { name: 'Open Synthetic task', exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
  console.log('Passed: simplified Note API, both create journeys, read-only Note types, legacy preservation, source reader, Sources and Tasks');
} finally {
  await browser.close();
}
