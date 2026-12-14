/**
 * Prompt provenance: a final prompt is built from sections, and each section says which node and field it came
 * from. When a generated frame looks wrong, the trace shows the exact words each upstream stage contributed.
 */

export interface PromptSource {
  /** Pipeline stage that owns the value: storyboard, scene, direction, asset, request, system… */
  stage: string;
  /** Field path inside that owner, e.g. `artifacts.environment.lightingSetup` or `storyboardPanels[pnl-2].beat`. */
  path: string;
  nodeId?: string;
  assetIds?: string[];
  /** For direction fields: which layer supplied the value (genesis, root_look, edge_mood, own…). */
  via?: string;
  note?: string;
}

export interface PromptSection {
  key: string;
  text: string;
  source: PromptSource;
  /** Position of this section in the final prompt (filled by `placeSections`). */
  offset?: number;
  length?: number;
  /** Set when the prompt length cap cut this section short or dropped it. */
  truncated?: 'partial' | 'dropped';
}

export interface ReferenceImageTrace {
  path: string;
  kind: 'explicit' | 'cast' | 'pool' | 'continuity' | 'composition';
  assetId?: string;
  used: boolean;
  reason?: string;
}

/** Drop empty sections. The joined text of the result is what used to be built with `filter(Boolean).join(sep)`. */
export function nonEmptySections(sections: PromptSection[]): PromptSection[] {
  return sections.filter(section => section.text);
}

/**
 * Record where each section landed in `finalPrompt`, given that sections were joined with `separator` and the
 * joined text was then capped to `cappedLength` characters before any suffix sections were appended.
 */
export function placeSections(sections: PromptSection[], separator: string, cappedLength: number, suffixes: PromptSection[] = [], suffixStart?: number): PromptSection[] {
  let offset = 0;
  const placed = sections.map((section, index) => {
    const start = offset + (index > 0 ? separator.length : 0);
    offset = start + section.text.length;
    if (start >= cappedLength) return { ...section, offset: start, length: 0, truncated: 'dropped' as const };
    if (offset > cappedLength) return { ...section, offset: start, length: cappedLength - start, truncated: 'partial' as const };
    return { ...section, offset: start, length: section.text.length };
  });
  let cursor = suffixStart ?? Math.min(offset, cappedLength);
  for (const suffix of suffixes) {
    if (!suffix.text) continue;
    placed.push({ ...suffix, offset: cursor, length: suffix.text.length });
    cursor += suffix.text.length;
  }
  return placed;
}

/**
 * For prompts assembled by templates (one per platform), find where each section's text sits in `prompt`.
 * Sections are searched in order; one that is absent from this prompt is marked dropped.
 */
export function locateSections(prompt: string, sections: PromptSection[]): PromptSection[] {
  let cursor = 0;
  return nonEmptySections(sections).map(section => {
    let at = prompt.indexOf(section.text, cursor);
    if (at < 0) at = prompt.indexOf(section.text);
    if (at < 0) return { ...section, length: 0, truncated: 'dropped' as const };
    cursor = at + section.text.length;
    return { ...section, offset: at, length: section.text.length };
  });
}
