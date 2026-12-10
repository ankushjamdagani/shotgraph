import { z } from 'zod';

/** sha256 hex digest naming a lineage snapshot file. */
export const LINEAGE_DIGEST = /^[0-9a-f]{64}$/;

/** Pointer from an output to the graph context it was generated from (`<project>/.studio/lineage/<snapshot>.json`). */
export const lineageRefSchema = z.object({ snapshot: z.string().regex(LINEAGE_DIGEST), capturedAt: z.string() }).strict();
export type LineageRef = z.infer<typeof lineageRefSchema>;
