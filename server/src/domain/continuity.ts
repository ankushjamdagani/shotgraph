import { z } from 'zod';

export const continuityCheckStatusSchema = z.enum([
  'unreviewed',
  'verified',
  'intentional_break',
  'issue',
]);
export type ContinuityCheckStatus = z.infer<typeof continuityCheckStatusSchema>;

export const characterContinuityStateSchema = z
  .object({
    assetId: z.string().trim().min(1).optional(),
    characterName: z.string().trim().min(1).max(160),
    costumeVariantId: z.string().trim().min(1).optional(),
    costumeNote: z.string().trim().max(500).optional(),
    handedness: z.enum(['left', 'right', 'both', 'unspecified']).default('unspecified'),
    propsHeld: z.array(z.string().trim().min(1).max(160)).default([]),
    emotionalState: z.string().trim().max(240).optional(),
    physicalState: z.string().trim().max(240).optional(),
  })
  .strict();
export type CharacterContinuityState = z.infer<typeof characterContinuityStateSchema>;

export const shotContinuitySnapshotSchema = z
  .object({
    shotId: z.string().min(1),
    sceneId: z.string().min(1).optional(),
    storyTime: z.string().trim().max(120).optional(),
    screenDirection: z
      .enum(['left_to_right', 'right_to_left', 'center_static', 'towards_camera', 'away_from_camera', 'unspecified'])
      .default('unspecified'),
    axis180Line: z.string().trim().max(240).optional(),
    cameraSide: z.string().trim().max(120).optional(),
    eyelineTarget: z.string().trim().max(240).optional(),
    lightingCondition: z.string().trim().max(240).optional(),
    weatherTime: z.string().trim().max(160).optional(),
    practicalsOn: z.array(z.string().trim().min(1)).default([]),
    characterStates: z.array(characterContinuityStateSchema).default([]),
    checks: z
      .object({
        eyelineMatch: continuityCheckStatusSchema.default('unreviewed'),
        actionMatch: continuityCheckStatusSchema.default('unreviewed'),
        wardrobePropMatch: continuityCheckStatusSchema.default('unreviewed'),
        geographyMatch: continuityCheckStatusSchema.default('unreviewed'),
        audioPerspectiveMatch: continuityCheckStatusSchema.default('unreviewed'),
      })
      .default({}),
    notes: z.string().max(2000).optional(),
    intentionalDiscontinuity: z.string().max(1000).optional(),
    approvedBy: z.string().max(120).optional(),
    approvedAt: z.string().max(64).optional(),
  })
  .strict();
export type ShotContinuitySnapshot = z.infer<typeof shotContinuitySnapshotSchema>;

export const continuityLedgerSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    entries: z.record(shotContinuitySnapshotSchema).default({}),
  })
  .strict();
export type ContinuityLedger = z.infer<typeof continuityLedgerSchema>;

export function summarizeContinuityForPrompt(
  snapshot: ShotContinuitySnapshot | undefined,
): string {
  if (!snapshot) return '';
  const parts: string[] = [];
  if (snapshot.storyTime) parts.push(`story time: ${snapshot.storyTime}`);
  if (snapshot.screenDirection && snapshot.screenDirection !== 'unspecified') {
    parts.push(`screen direction: ${snapshot.screenDirection.replace(/_/g, ' ')}`);
  }
  if (snapshot.eyelineTarget) parts.push(`eyeline: ${snapshot.eyelineTarget}`);
  if (snapshot.axis180Line) parts.push(`camera axis: ${snapshot.axis180Line}`);
  if (snapshot.lightingCondition) parts.push(`lighting continuity: ${snapshot.lightingCondition}`);
  if (snapshot.weatherTime) parts.push(`weather/time: ${snapshot.weatherTime}`);
  if (snapshot.practicalsOn?.length) parts.push(`practicals on: ${snapshot.practicalsOn.join(', ')}`);
  for (const ch of snapshot.characterStates) {
    const details = [
      ch.costumeNote,
      ch.handedness !== 'unspecified' ? `handedness ${ch.handedness}` : undefined,
      ch.propsHeld.length ? `holding ${ch.propsHeld.join(', ')}` : undefined,
      ch.emotionalState,
      ch.physicalState,
    ].filter(Boolean);
    if (details.length) {
      parts.push(`${ch.characterName} (${details.join('; ')})`);
    }
  }
  if (snapshot.intentionalDiscontinuity) {
    parts.push(`intentional break: ${snapshot.intentionalDiscontinuity}`);
  }
  if (snapshot.notes) parts.push(snapshot.notes);
  return parts.join('; ');
}
