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
