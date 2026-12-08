import { executeProcess, RunOptions, RunResult, withProcessOutput } from './base.js';
export interface ModelPromptOptions extends RunOptions {
    systemPrompt?: string;
    temperature?: number;
    model?: string;
    effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
    mode?: 'accept-edits' | 'auto' | 'plan';
}
const AGY_BIN_PATH = process.env.AGY_BIN_PATH || 'agy';
/**
 * Headless Antigravity CLI Runner (Default Engine)
 * Runs non-interactively without bypassing CLI permissions.
 */
export async function runAntigravityCLI(prompt: string, options: ModelPromptOptions = {}): Promise<{
    text: string;
    runResult: RunResult;
}> {
    const args = ['-p', prompt];
    if (options.mode) args.unshift(`--mode=${options.mode}`);
    if (options.model) args.unshift('--model=' + options.model);
    const runResult = await executeProcess(AGY_BIN_PATH, args, { ...options, timeoutMs: options.timeoutMs ?? 120000 });
    if (runResult.exitCode !== 0) {
        const detail = (runResult.stderr || runResult.stdout || '').trim().slice(0, 240);
        throw withProcessOutput(new Error(
            detail
                ? `Antigravity failed (exit ${runResult.exitCode}): ${detail}`
                : 'Antigravity failed. Check the engine installation and authentication.',
        ), runResult);
    }
    return { text: runResult.stdout, runResult };
}
export async function runAntigravityCLIJson<T>(prompt: string, options: ModelPromptOptions = {}): Promise<{
    data: T;
    rawText: string;
    runResult: RunResult;
}> {
    const { text, runResult } = await runAntigravityCLI(prompt + '\nReturn only valid JSON.', options);
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try {
        return { data: JSON.parse(match?.[1] || text), rawText: text, runResult };
    }
    catch (cause) {
        throw withProcessOutput(new Error('Antigravity returned invalid JSON. Retry or choose another engine.', { cause }), runResult);
    }
}
