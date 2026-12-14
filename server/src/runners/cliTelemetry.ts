import type { TokenUsage } from '../observability/trace.js';

export interface CliTelemetry {
  model?: string;
  usage?: TokenUsage;
}

export function parseCliBanner(text: string): CliTelemetry {
  const model = text.match(/^\s*model\s*:\s*([\w][\w.:/-]*)[ \t]*$/im)?.[1];
  const tokens = text.match(/^\s*tokens used[ \t]*:?[ \t\r\n]+([\d,]+)[ \t]*$/im)?.[1];
  const total = tokens ? Number(tokens.replaceAll(',', '')) : undefined;
  return {
    ...(model && model !== 'default' ? { model } : {}),
    ...(total !== undefined && Number.isSafeInteger(total) ? { usage: { total } } : {}),
  };
}
