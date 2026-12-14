import { trace } from '@opentelemetry/api';
import pino, { type LoggerOptions } from 'pino';
import { createServerLogStream } from './logFile.js';
import { redactText } from './redact.js';

/** Adds the active trace/span ids to every log line, so a log line leads straight to its trace file. */
function traceMixin() {
  const ctx = trace.getActiveSpan()?.spanContext();
  return ctx && !/^0+$/.test(ctx.traceId) ? { traceId: ctx.traceId, spanId: ctx.spanId } : {};
}

const file = createServerLogStream();
file.on('error', error => {
  process.stderr.write(`Studio server log file unavailable: ${redactText(error.message)}\n`);
});
const stream = pino.multistream([{ stream: process.stdout, level: 'trace' }, { stream: file, level: 'trace' }]);

export const loggerOptions: LoggerOptions & { stream: typeof stream } = {
  stream,
  level: process.env.STUDIO_LOG_LEVEL || (process.env.NODE_ENV === 'test' || process.env.VITEST ? 'silent' : 'info'),
  mixin: traceMixin,
  redact: { paths: ['req.headers["x-studio-token"]', 'req.headers.authorization', 'req.headers.cookie'], censor: '[REDACTED]' },
  hooks: {
    logMethod(args, method) {
      method.apply(this, args.map(arg => (typeof arg === 'string' ? redactText(arg) : arg)) as Parameters<typeof method>);
    },
  },
};

/** Logger for code outside a Fastify request (startup, background services). Shares options with the server logger. */
export const log = pino(loggerOptions, stream);
