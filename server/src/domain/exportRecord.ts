import { z } from 'zod';

export const exportFormatSchema = z.enum(['video', 'davinci', 'source']);
export type ExportFormat = z.infer<typeof exportFormatSchema>;

export const exportRecordSchema = z.object({
  id: z.string().min(1),
  at: z.string().min(1),
  format: exportFormatSchema,
  /** What was written, in words: "MP4 H.264", "ProRes 422 HQ", "FCPXML · offline edit". */
  detail: z.string(),
  cutId: z.string().min(1),
  cutTitle: z.string(),
  /** File or folder, relative to the project root. */
  path: z.string().min(1),
  /** Hash of the cut's content when it was exported; a different hash now means the export is stale. */
  identity: z.string().min(1),
  warnings: z.array(z.string()).default([]),
}).strict();
export type ExportRecord = z.infer<typeof exportRecordSchema>;
