import { expect, type Locator } from '@playwright/test';

/**
 * Checks what a prose field shows. These fields (Premise, Synopsis, Pitch…) hide their markdown symbols and are not
 * text boxes, so `toHaveValue` does not apply. Runs of whitespace count as one space; read the project for exact text.
 */
export const expectProse = (field: Locator, text: string | RegExp) =>
  expect(field).toHaveText(text, { useInnerText: true });
