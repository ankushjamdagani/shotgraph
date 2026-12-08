import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { generationBudget, generationFailure } from '../../src/services/generationPolicy.js';
import { ProcessTimeoutError } from '../../src/runners/base.js';
import { SkillInputError } from '../../src/skills/core/registry.js';
afterEach(() => vi.unstubAllEnvs());
describe('generation policy', () => {
  it('supports task and provider budgets while rejecting invalid limits', () => {
    expect(generationBudget('story', 'codex-cli')).toBe(180000);
    expect(generationBudget('script', 'antigravity-cli')).toBe(300000);
    vi.stubEnv('STUDIO_SCRIPT_ANTIGRAVITY_CLI_TIMEOUT_MS', '420000');
    expect(generationBudget('script', 'antigravity-cli')).toBe(420000);
    expect(generationBudget('motion', 'codex-cli')).toBe(600000);
    vi.stubEnv('STUDIO_MOTION_TIMEOUT_MS', '800000');
    expect(generationBudget('motion', 'codex-cli')).toBe(800000);
    vi.stubEnv('STUDIO_MOTION_CODEX_CLI_TIMEOUT_MS', '900000');
    expect(generationBudget('motion', 'codex-cli')).toBe(900000);
    vi.stubEnv('STUDIO_MOTION_CODEX_CLI_TIMEOUT_MS', '-1');
    expect(generationBudget('motion', 'codex-cli')).toBe(600000);
  });
  it('distinguishes timeout, JSON, schema and provider failures without raw prompt text', () => {
    expect(generationFailure(new ProcessTimeoutError('codex', 600000, 600100), 'codex-cli', 600100)).toMatchObject({ code: 'TIMEOUT', timeoutMs: 600000 });
    expect(generationFailure(new Error('invalid JSON'), 'codex-cli', 1).code).toBe('INVALID_JSON');
    const parsed = z.string().safeParse(42);
    expect(generationFailure(parsed.success ? null : parsed.error, 'codex-cli', 1).code).toBe('SCHEMA_REJECTED');
    expect(generationFailure(new Error('The plan or source changed during generation.'), 'codex-cli', 1).code).toBe('ATTACHMENT_CONFLICT');
    const input = z.object({ sceneObjective: z.string() }).safeParse({});
    const rejected = generationFailure(new SkillInputError('skill-x', input.success ? (null as never) : input.error), 'codex-cli', 1);
    expect(rejected).toMatchObject({ code: 'INPUT_INVALID', fields: ['sceneObjective'] });
    expect(rejected.message).toContain('sceneObjective');
    expect(rejected.message).not.toContain('unsupported response');
    expect(generationFailure(new Error('PRIVATE PROMPT'), 'codex-cli', 1).message).not.toContain('PRIVATE');
  });
});
