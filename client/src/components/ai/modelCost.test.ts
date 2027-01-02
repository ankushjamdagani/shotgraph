import { describe, expect, it } from 'vitest';
import { shortModel } from './modelCost';

describe('shortModel', () => {
  it('names the service behind a default agent and leaves other models as they are', () => {
    expect(shortModel('Default CLI Image Agent · ChatGPT (Codex CLI)')).toBe('ChatGPT');
    expect(shortModel('Gemini 2.5 Flash Image')).toBe('Gemini 2.5 Flash Image');
  });
});
