import { executeProcess, RunResult, withProcessOutput } from './base.js';
import { ModelPromptOptions } from './antigravityRunner.js';
/**
 * Headless Claude Code CLI runner.
 */
export async function runClaudeCLI(prompt: string, options: ModelPromptOptions = {}): Promise<{
    text: string;
    runResult: RunResult;
}> {
    const args = ['-p', prompt];
    if (options.model) args.unshift('--model=' + options.model);
    const runResult = await executeProcess('claude', args, { ...options, timeoutMs: options.timeoutMs ?? 120000 });
    if (runResult.exitCode !== 0)
        throw withProcessOutput(new Error('Claude failed. Check the engine installation and authentication.'), runResult);
    return { text: runResult.stdout, runResult };
}
export async function runClaudeCLIJson<T>(prompt: string, options: ModelPromptOptions = {}): Promise<{
    data: T;
    rawText: string;
    runResult: RunResult;
}> {
    const { text, runResult } = await runClaudeCLI(prompt + '\nReturn only valid JSON.', options);
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try {
        return { data: JSON.parse(match?.[1] || text), rawText: text, runResult };
    }
    catch (cause) {
        throw withProcessOutput(new Error('Claude returned invalid JSON. Retry or choose another engine.', { cause }), runResult);
    }
}
