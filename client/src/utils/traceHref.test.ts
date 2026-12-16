import { describe, expect, it } from 'vitest';
import { traceHref } from './traceHref';

describe('traceHref', () => {
  it('opens the trace through the server, which redirects to Langfuse', () => {
    const traceId = 'abcdef0123456789abcdef0123456789';
    expect(traceHref(traceId, 'proj_1')).toBe(`/api/traces/${traceId}/open?projectId=proj_1`);
    expect(traceHref(traceId, undefined)).toBe(`/api/traces/${traceId}/open`);
  });
});
