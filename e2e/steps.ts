import type { Page } from '@playwright/test';

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** From a written premise to an empty story. Without a chosen look it gets the default one. */
export async function startStory(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip to the story', exact: true });
  const write = page.getByRole('button', { name: 'Write it myself', exact: true });
  await skip.or(write).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await write.click();
}

/** Writes all three parts of the story. The opening is `synopsis`. */
export async function writeStory(page: Page, synopsis: string, { middle = 'Every night it gets harder to stay away.', ending = 'She answers.' } = {}) {
  await page.getByLabel(/^Opening: /).fill(synopsis);
  await page.getByLabel(/^Middle: /).fill(middle);
  await page.getByLabel(/^Ending: /).fill(ending);
}

/** From a written story to a script with one empty scene. */
export const startScript = (page: Page) => press(page, 'Write it myself');

type Kind = 'Look' | 'Story' | 'Screenplay' | 'Scene' | 'Previs' | 'Take' | 'Cut';
/** The pill beside a title, which names the variant in use. `of` is the scene or shot it belongs to. */
export const variantPill = (page: Page, kind: Kind, of = '') =>
  page.getByRole('button', { name: new RegExp(`^${kind} variant${of && ` of ${of}`}: `) });
/** Opens the pill's box, which closes again after each choice. */
export async function openVariants(page: Page, kind: Kind, of = '') {
  const box = page.getByRole('group', { name: `${kind} variants${of && ` of ${of}`}`, exact: true });
  if (!(await box.isVisible())) await variantPill(page, kind, of).click();
  await box.waitFor();
  return box;
}
export const switchTo = async (page: Page, kind: Kind, name: string, of = '') =>
  (await openVariants(page, kind, of)).getByRole('button', { name: `Switch to ${kind.toLowerCase()} ${name}`, exact: true }).click();
export const newVariant = async (page: Page, kind: Kind, of = '') =>
  (await openVariants(page, kind, of)).getByRole('button', { name: `New ${kind.toLowerCase()}`, exact: true }).click();
/** Renames, duplicates, archives or deletes the variant in use. */
export async function actOnVariant(page: Page, kind: Kind, action: 'Rename' | 'Duplicate' | 'Archive' | 'Delete', of = '') {
  await (await openVariants(page, kind, of)).getByRole('button', { name: /^Actions for / }).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}
export async function renameVariant(page: Page, kind: Kind, name: string, of = '') {
  await actOnVariant(page, kind, 'Rename', of);
  await (await openVariants(page, kind, of)).getByRole('textbox', { name: /^Rename / }).fill(name);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
}
