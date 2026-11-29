import { SkillRegistry } from './core/registry.js';
import { skillTasteAnalyzer } from './taste/skillTasteAnalyzer.js';
import { skillTasteMixer } from './taste/skillTasteMixer.js';
import { skillDirectionRefine } from './taste/skillDirectionRefine.js';
import { skillIdeaSharpen } from './ideation/skillIdeaSharpen.js';
import { skillBeatScriptwriter } from './script/skillBeatScriptwriter.js';
import { skillScreenplayWriter } from './script/skillScreenplayWriter.js';
import { skillScriptRefine } from './script/skillScriptRefine.js';
import { skillSceneStaging } from './scene/skillSceneStaging.js';
import { skillStoryboardPlanner } from './storyboard/skillStoryboardPlanner.js';
import { skillStoryArc } from './story/skillStoryArc.js';
import { skillPromptSynthesizer } from './prompt/skillPromptSynthesizer.js';
import { skillAssetGenerator } from './asset/skillAssetGenerator.js';
import { skillFCPXMLBuilder } from './export/skillFCPXMLBuilder.js';

export function initializeSkills() {
  SkillRegistry.register(skillTasteAnalyzer);
  SkillRegistry.register(skillTasteMixer);
  SkillRegistry.register(skillDirectionRefine);
  SkillRegistry.register(skillIdeaSharpen);
  SkillRegistry.register(skillBeatScriptwriter);
  SkillRegistry.register(skillScreenplayWriter);
  SkillRegistry.register(skillScriptRefine);
  SkillRegistry.register(skillSceneStaging);
  SkillRegistry.register(skillStoryboardPlanner);
  SkillRegistry.register(skillStoryArc);
  SkillRegistry.register(skillPromptSynthesizer);
  SkillRegistry.register(skillAssetGenerator);
  SkillRegistry.register(skillFCPXMLBuilder);
}

export { SkillRegistry };
export * from './core/types.js';
export * from './taste/skillTasteAnalyzer.js';
export * from './taste/skillTasteMixer.js';
export * from './taste/skillDirectionRefine.js';
export * from './ideation/skillIdeaSharpen.js';
export * from './script/skillBeatScriptwriter.js';
export * from './script/skillScreenplayWriter.js';
export * from './script/skillScriptRefine.js';
export * from './scene/skillSceneStaging.js';
export * from './storyboard/skillStoryboardPlanner.js';
export * from './prompt/skillPromptSynthesizer.js';
export * from './asset/skillAssetGenerator.js';
export * from './export/skillFCPXMLBuilder.js';
export * from './external/creativeSuite.js';
