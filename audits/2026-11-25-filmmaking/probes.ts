import { skillPromptSynthesizer } from '../../server/src/skills/prompt/skillPromptSynthesizer.ts';
import { skillAssetGenerator } from '../../server/src/skills/asset/skillAssetGenerator.ts';
import { ScriptwriterOutputSchema } from '../../server/src/skills/script/skillBeatScriptwriter.ts';
import { ProjectRegistry } from '../../server/src/services/projectRegistry.ts';
import { generateEarshotAudioCues, enrichPromptWithCreativeSkills } from '../../server/src/skills/external/creativeSuite.ts';
import { ScriptBeatSchema } from '../../server/src/skills/script/skillBeatScriptwriter.ts';
import { FCPXMLBuilderInputSchema } from '../../server/src/skills/export/skillFCPXMLBuilder.ts';
import { skillTasteMixer, TasteMixerInputSchema } from '../../server/src/skills/taste/skillTasteMixer.ts';
const context = {projectRoot:process.cwd()};
const input = {shotConcept:'Two sisters sit in silence after a funeral.', aspectRatio:'4:3' as const, fps:24, aperture:'f/8', cameraMovement:'static_lock'};
const a = await skillPromptSynthesizer.execute(input,{...context,styleGuideMd:'Bleak winter drama, no haze, deep focus, no rim light.'});
const b = await skillPromptSynthesizer.execute(input,{...context,styleGuideMd:'Joyful saturated musical, bright sunlight.'});
const low = ProjectRegistry.resolveCompositeStyle(null,{grainIntensity:0,lightingMood:'Night'});
const high = ProjectRegistry.resolveCompositeStyle(null,{grainIntensity:100,lightingMood:'Day'});
let emptyMixerError='';
try { await skillTasteMixer.execute(TasteMixerInputSchema.parse({references:[],attributeMap:{pacingFromRefId:'x',paletteFromRefId:'x',typographyFromRefId:'x',motionFromRefId:'x',audioFromRefId:'x'}}),context); } catch(e) {emptyMixerError=String(e)}
const asset = await skillAssetGenerator.execute({assetName:'Forest',coreDescription:'A forest clearing',category:'environment',targetPlatform:'flux'},context);
console.log(JSON.stringify({
  environmentFluxFullString:asset.fullString,
  invalidTimingAccepted:ScriptwriterOutputSchema.safeParse({totalDurationSec:10,totalWordCount:1,beats:[{spokenVoiceover:'hello',visualType:'broll_video',motionMove:'none',durationSec:-5,startSec:-10}]}).success,
  styleGuideChangesPrompt:a.finalPrompt!==b.finalPrompt,
  prompt:a.finalPrompt,
  technicalParameters:a.technicalParameters,
  grainLightingChangesTokens:JSON.stringify(low.tokens)!==JSON.stringify(high.tokens),
  audioCuesDependOnScript:JSON.stringify(generateEarshotAudioCues('Quiet funeral'))!==JSON.stringify(generateEarshotAudioCues('Loud car chase')),
  noSkillsStillApplies:enrichPromptWithCreativeSkills('Static deep-focus documentary','shot',[]).appliedSkills.map(s=>s.id),
  noneMotionParsedAs:ScriptBeatSchema.parse({spokenVoiceover:'',visualType:'dramatic_scene',motionMove:'none'}),
  export23976Accepted:FCPXMLBuilderInputSchema.safeParse({projectName:'Film',totalDurationSec:60,fps:23.976,clips:[]}).success,
  emptyMixerError
},null,2));
