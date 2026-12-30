import { parseCliBanner, type CliTelemetry } from './cliTelemetry.js';
import { executeProcess, RunOptions, RunResult, withProcessOutput } from './base.js';
export interface ModelPromptOptions extends RunOptions {
    systemPrompt?: string;
    temperature?: number;
    model?: string;
    effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
    mode?: 'accept-edits' | 'auto' | 'plan';
    /** Pictures the model looks at, relative to `cwd`. Only for an engine that `takesPictures`. */
    images?: string[];
}
const AGY_BIN_PATH = process.env.AGY_BIN_PATH || 'agy';
/**
 * Headless Antigravity CLI Runner (Default Engine)
 * Runs non-interactively without bypassing CLI permissions.
 */
export async function runAntigravityCLI(prompt: string, options: ModelPromptOptions = {}): Promise<{
    text: string;
    runResult: RunResult;
} & CliTelemetry> {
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
    const stdout = runResult.stdout;
    const modelLine = /^model[ \t]*:[ \t]*[\w][\w.:/-]*[ \t]*\r?\n/i.exec(stdout);
    const banner = parseCliBanner(runResult.stderr + '\n' + (modelLine?.[0] ?? ''));
    const text = modelLine ? stdout.slice(modelLine[0].length).trimStart() : stdout;
    return { text, runResult, ...banner };
}
export async function runAntigravityCLIJson<T>(prompt: string, options: ModelPromptOptions = {}): Promise<{
    data: T;
    rawText: string;
    runResult: RunResult;
} & CliTelemetry> {
    const { text, runResult, model, usage } = await runAntigravityCLI(prompt + '\nReturn only valid JSON.', options);
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try {
        return { data: JSON.parse(match?.[1] || text), rawText: text, runResult, model, usage };
    }
    catch (cause) {
        throw withProcessOutput(new Error('Antigravity returned invalid JSON. Retry or choose another engine.', { cause }), runResult);
    }
}
