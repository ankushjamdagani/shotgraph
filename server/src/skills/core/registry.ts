import { SkillDefinition, SkillExecutionContext } from './types.js';
import { ZodError } from 'zod';
import { ATTR, recordInput, recordOutput, withSpan } from '../../observability/trace.js';

/** The caller sent input the skill's schema rejects. A client bug, not an engine failure. */
export class SkillInputError extends Error {
  readonly code = 'INPUT_INVALID';
  readonly statusCode = 400;
  readonly fields: string[];
  constructor(readonly skillId: string, cause: ZodError) {
    const fields = [...new Set(cause.issues.map(issue => issue.path.join('.') || '(root)'))];
    super(`Skill "${skillId}" rejected its input: ${fields.slice(0, 6).join(', ')}${fields.length > 6 ? '…' : ''}`, { cause });
    this.name = 'SkillInputError';
    this.fields = fields;
  }
}

export class SkillRegistry {
  private static skills = new Map<string, SkillDefinition<any, any>>();

  static register(skill: SkillDefinition<any, any>) {
    this.skills.set(skill.id, skill);
  }

  static get(skillId: string): SkillDefinition<any, any> | undefined {
    return this.skills.get(skillId);
  }

  static list(): SkillDefinition<any, any>[] {
    return Array.from(this.skills.values());
  }

  static async execute<TInput, TOutput>(
    skillId: string,
    input: TInput,
    context: SkillExecutionContext
  ): Promise<TOutput> {
    const skill = this.get(skillId);
    if (!skill) {
      throw new Error(`Skill with ID "${skillId}" not found in registry.`);
    }

    // One `stage` span per skill run: validated input → (llm.call children) → parse.validate → output.
    return withSpan(`skill ${skillId}`, 'stage', { 'studio.skill.id': skillId, 'studio.skill.version': skill.version, [ATTR.provider]: context.modelEngine, [ATTR.model]: context.modelName }, async span => {
      recordInput(input, span);
      const validatedInput = await withSpan('parse.validate input', 'parse', {}, () => {
        try { return skill.inputSchema.parse(input); } catch (error) { throw error instanceof ZodError ? new SkillInputError(skillId, error) : error; }
      });

      context.onLog?.(`[Skill: ${skill.name}] Starting execution...`);
      const output = await skill.execute(validatedInput, context);

      const validatedOutput = await withSpan('parse.validate output', 'parse', {}, () => skill.outputSchema.parse(output));
      recordOutput(validatedOutput, span);
      context.onLog?.(`[Skill: ${skill.name}] Completed successfully.`);

      return validatedOutput as TOutput;
    });
  }
}
