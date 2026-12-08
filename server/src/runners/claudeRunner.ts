import { executeProcess, RunResult, withProcessOutput } from './base.js';
import { ModelPromptOptions } from './antigravityRunner.js';
import type { TokenUsage } from '../observability/trace.js';

interface ClaudeResultEnvelope {
    text: string;
    model?: string;
    usage?: TokenUsage;
    isError?: boolean;
}

function extractUsage(u: unknown): TokenUsage | undefined {
    if (!u || typeof u !== 'object') return undefined;
    const record = u as Record<string, unknown>;
    const parts = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']
        .map((k) => record[k])
        .filter((v): v is number => typeof v === 'number');
    const out = typeof record.output_tokens === 'number' ? record.output_tokens : undefined;
    if (parts.length === 0 && out === undefined) return undefined;
    return {
        ...(parts.length > 0 ? { input: parts.reduce((sum, v) => sum + v, 0) } : {}),
        ...(out !== undefined ? { output: out } : {}),
    };
}

function extractStreamText(event: Record<string, unknown>, streamedDeltas: boolean): { text?: string; isDelta?: boolean } {
    if (event.type === 'stream_event' && event.event && typeof event.event === 'object') {
        const inner = event.event as Record<string, unknown>;
        const delta = inner.delta as Record<string, unknown> | undefined;
        if (inner.type === 'content_block_delta' && typeof delta?.text === 'string' && delta.text) {
            return { text: delta.text, isDelta: true };
        }
        return {};
    }
    if (event.type === 'assistant' && !streamedDeltas && event.message && typeof event.message === 'object') {
        const content = (event.message as Record<string, unknown>).content;
        if (!Array.isArray(content)) return {};
        const text = content
            .filter((block): block is { type: string; text: string } =>
                Boolean(block && typeof block === 'object' && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string'),
            )
            .map((block) => block.text)
            .join('');
        return text ? { text } : {};
    }
    return {};
}

function parseClaudeStreamOutput(stdout: string): ClaudeResultEnvelope | undefined {
    let resultEvent: Record<string, unknown> | undefined;
    let streamModel: string | undefined;
    for (const line of stdout.split(/\r?\n/).filter((l) => l.trim().length > 0)) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(line);
        } catch {
            return undefined;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
        const event = parsed as Record<string, unknown>;
        if (typeof event.model === 'string' && event.model) streamModel = event.model;
        const msg = event.message as Record<string, unknown> | undefined;
        if (typeof msg?.model === 'string' && msg.model) streamModel = msg.model;
        if (event.type === 'result') {
            if (typeof event.result !== 'string') return undefined;
            resultEvent = event;
        }
    }
    if (!resultEvent) return undefined;
    const modelUsage = resultEvent.modelUsage as Record<string, unknown> | undefined;
    const model = typeof resultEvent.model === 'string' && resultEvent.model
        ? resultEvent.model
        : modelUsage && typeof modelUsage === 'object'
            ? Object.keys(modelUsage)[0] || streamModel
            : streamModel;
    return {
        text: resultEvent.result as string,
        model,
        usage: extractUsage(resultEvent.usage),
        isError: resultEvent.is_error === true,
    };
}

/**
 * Headless Claude Code CLI runner.
 */
export async function runClaudeCLI(prompt: string, options: ModelPromptOptions = {}): Promise<{
    text: string;
    runResult: RunResult;
    model?: string;
    usage?: TokenUsage;
}> {
    const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose'];
    if (options.model) args.unshift('--model=' + options.model);

    let lineBuffer = '';
    let streamedDeltas = false;
    let streamedAnyText = false;
    const forwardStreamLine = (line: string) => {
        if (!line.trim()) return;
        try {
            const parsed = JSON.parse(line);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
            const { text, isDelta } = extractStreamText(parsed as Record<string, unknown>, streamedDeltas);
            if (isDelta) streamedDeltas = true;
            if (text) {
                streamedAnyText = true;
                options.onStdoutChunk?.(text);
            }
        } catch {
            // Final envelope validation rejects malformed output after the process exits.
        }
    };

    const runResult = await executeProcess('claude', args, {
        ...options,
        onStdoutChunk: options.onStdoutChunk
            ? (chunk: string) => {
                lineBuffer += chunk;
                const lines = lineBuffer.split(/\r?\n/);
                lineBuffer = lines.pop() ?? '';
                for (const line of lines) forwardStreamLine(line);
            }
            : undefined,
        timeoutMs: options.timeoutMs ?? 120000,
    });
    if (options.onStdoutChunk && lineBuffer) forwardStreamLine(lineBuffer);

    if (runResult.exitCode !== 0)
        throw withProcessOutput(new Error('Claude failed. Check the engine installation and authentication.'), runResult);

    const envelope = parseClaudeStreamOutput(runResult.stdout);
    if (!envelope) {
        throw withProcessOutput(new Error('Claude returned an invalid response envelope. Retry or choose another engine.'), runResult);
    }
    if (envelope.isError) {
        throw withProcessOutput(new Error(envelope.text || 'Claude failed. Check the engine installation and authentication.'), runResult);
    }
    if (!streamedAnyText && envelope.text) {
        options.onStdoutChunk?.(envelope.text);
    }
    return {
        text: envelope.text,
        runResult,
        ...(envelope.model ? { model: envelope.model } : {}),
        ...(envelope.usage ? { usage: envelope.usage } : {}),
    };
}
export async function runClaudeCLIJson<T>(prompt: string, options: ModelPromptOptions = {}): Promise<{
    data: T;
    rawText: string;
    runResult: RunResult;
    model?: string;
    usage?: TokenUsage;
}> {
    const { text, runResult, model, usage } = await runClaudeCLI(prompt + '\nReturn only valid JSON.', options);
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    try {
        return {
            data: JSON.parse(match?.[1] || text),
            rawText: text,
            runResult,
            ...(model ? { model } : {}),
            ...(usage ? { usage } : {}),
        };
    }
    catch (cause) {
        throw withProcessOutput(new Error('Claude returned invalid JSON. Retry or choose another engine.', { cause }), runResult);
    }
}
