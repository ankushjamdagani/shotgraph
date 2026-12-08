import { ZodError } from 'zod';
import { ProcessTimeoutError } from '../runners/base.js';
import { activeSpan, currentTraceId, recordError } from '../observability/trace.js';
import { redactText } from '../observability/redact.js';

export type GenerationTask = 'story' | 'script' | 'motion' | 'previs';
export function skillGenerationTask(skillId: string): GenerationTask {
  return skillId === 'skill-beat-scriptwriter' ? 'script' : 'story';
}
export function generationBudget(task: GenerationTask, provider: string) {
  const prefix = `STUDIO_${task.toUpperCase()}`;
  const raw = process.env[`${prefix}_${provider.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_TIMEOUT_MS`] ?? process.env[`${prefix}_TIMEOUT_MS`];
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1000 && value <= 1800000 ? value : task === 'motion' ? 600000 : task === 'script' || task === 'previs' ? 300000 : 180000;
}
export function generationFailure(error: unknown, provider: string, elapsedMs: number) {
  const code = error instanceof Error && (error as any).code === 'INPUT_INVALID' ? 'INPUT_INVALID' : error instanceof Error && (error as any).code === 'SOURCE_INVALID' ? 'SOURCE_INVALID' : error instanceof Error && ((error as any).statusCode === 409 || /plan or source changed during generation/i.test(error.message)) ? 'ATTACHMENT_CONFLICT' : error instanceof ProcessTimeoutError ? 'TIMEOUT' : error instanceof ZodError ? 'SCHEMA_REJECTED'
    : error instanceof Error && /invalid JSON/i.test(error.message) ? 'INVALID_JSON' : 'PROVIDER_FAILURE';
  const fields: string[] = code === 'INPUT_INVALID' && Array.isArray((error as any).fields) ? (error as any).fields : [];
  const message = code === 'INPUT_INVALID' ? `The request was missing or had invalid fields${fields.length ? ` (${fields.slice(0, 6).join(', ')})` : ''}. This is an app bug, not an engine failure; check the failure details trace.` : code === 'SOURCE_INVALID' ? 'Generated composition failed its source check. Retry generation or choose another engine. Existing work was preserved.' : code === 'ATTACHMENT_CONFLICT' ? 'Generation finished but its plan or source changed before attachment. Existing work was preserved. Retry with the current plan; completed results remain cached.' : code === 'TIMEOUT' ? `${provider} exceeded its generation time budget. Retry, choose another engine, or increase the configured budget.`
    : code === 'SCHEMA_REJECTED' ? 'The engine returned an unsupported response structure. Retry or choose another engine.'
    : code === 'INVALID_JSON' ? 'The engine did not return valid JSON. Retry or choose another engine.'
    : 'The selected engine could not complete generation. Check its installation and sign-in, then retry.';
  // Users get a stable, friendly message; the trace keeps the real error, stack, cause chain and process output.
  recordError(error, activeSpan(), code);
  const traceId = currentTraceId();
  const cause = redactText(error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500));
  return { code, provider, elapsedMs, ...(fields.length ? { fields } : {}), ...(error instanceof ProcessTimeoutError ? { timeoutMs: error.timeoutMs } : {}), message, cause, ...(traceId ? { traceId } : {}) };
}
