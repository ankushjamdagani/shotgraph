import { z } from 'zod';

/**
 * AG-UI Protocol (Agent-User Interaction Protocol)
 * Event specifications for bi-directional communication between
 * the studio server and frontend.
 */

// Union of all AG-UI Server-to-Client Events
export const AGUIServerMessageSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('project:file_changed'),
    data: z.object({
      path: z.string(),
      changeType: z.enum(['add', 'change', 'unlink']),
      timestamp: z.number(),
    }),
  }),
]);
export type AGUIServerMessage = z.infer<typeof AGUIServerMessageSchema>;
