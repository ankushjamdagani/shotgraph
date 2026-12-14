import { describe, expect, it } from 'vitest';
import { langfuseTraceHref, traceHref } from './traceHref';

describe('traceHref', () => {
  it('defaults to the local HTML trace viewer', () => {
    const traceId = 'abcdef0123456789abcdef0123456789';
    expect(traceHref(traceId, 'proj_1')).toBe(`/api/traces/${traceId}/view?projectId=proj_1`);
    expect(traceHref(traceId, undefined)).toBe(`/api/traces/${traceId}/view`);
  });

  it('provides a separate Langfuse action href', () => {
    const traceId = 'abcdef0123456789abcdef0123456789';
    expect(langfuseTraceHref(traceId, 'proj_1')).toBe(`/api/traces/${traceId}/open?projectId=proj_1`);
  });
});
