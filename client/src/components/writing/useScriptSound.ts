import { useEffect, useRef, useState } from 'react';
import type { ScreenplayScene, ScriptDialogueBeat } from '../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../types';
import { latestProject } from '../../services/api';
import { startAudition } from '../../services/audioAudition';
import { makeLineVoice, preferLineVoice } from '../../services/lineVoice';
import { playReadSteps, type ReadStep } from '../../services/readAloud';
import { addSoundItem, addSoundTake, type SoundSource } from '../../services/sceneSound';
import { toast } from '../../services/toastService';
import { lineVoice } from '../../services/voiceTakes';
import { parseVoiceModelId, useAiAction } from '../ai/useAiAction';
import { mediaUrl } from '../timeline/productionAssembly';
import { cueSoundItem } from './sceneRead';
import { findAssetByName } from './scriptDraftValidation';
import { voicesByLine } from './scriptVoices';
import { sceneVoiceCost, voiceCost, voiceEngine } from './soundCost';
import { resolveSceneNodeForScriptScene } from './writingUtils';

/** Makes and plays what is heard of the scene being written. */
export function useScriptSound({ project, scriptNode, scene, storyId, onUpdateProject, saveFirst }: {
  project: FilmProject;
  scriptNode?: VersionNode;
  /** The scene as it is written now, saved or not. */
  scene?: ScreenplayScene;
  storyId?: string;
  onUpdateProject: (project: FilmProject) => void;
  /** Saves the script and returns its id. Says why itself when it cannot. */
  saveFirst: () => Promise<string | undefined>;
}) {
  const action = useAiAction(project, 'voice.generate', onUpdateProject);
  const [making, setMaking] = useState<ReadonlySet<string>>(new Set());
  const [makingScene, setMakingScene] = useState(false);
  const makingSceneRef = useRef(false);
  const [sounding, setSounding] = useState<{ id: string; reading: boolean }>();
  const run = useRef<AbortController | undefined>(undefined);
  const stop = () => run.current?.abort();
  // Another scene, or none: what was playing is no longer on the page.
  useEffect(() => () => run.current?.abort(), [scene?.id]);

  const voices = voicesByLine(scriptNode?.artifacts?.scenes ?? []);
  /** The line with its stored voice. A name typed a moment ago finds its character here as it does when it is saved. */
  const asSaved = (beat: ScriptDialogueBeat) => ({
    ...beat,
    speakerId: project.assets?.[beat.speakerId] ? beat.speakerId
      : findAssetByName(project.assets, beat.speaker, 'character', storyId)?.id ?? '',
    voice: voices.get(beat.id),
  });
  const voiceOf = (beat: ScriptDialogueBeat) => lineVoice(asSaved(beat), project.assets);
  const costOf = (beat: ScriptDialogueBeat) => voiceCost(asSaved(beat), project.assets, action);

  const play = async (steps: readonly ReadStep[], reading: boolean) => {
    const own = startAudition();
    run.current = own;
    try {
      await playReadSteps(steps, (file) => mediaUrl(project.id, file), own.signal,
        (step) => setSounding({ id: step.elementId, reading }));
    } catch (error) {
      if (!own.signal.aborted) toast.error(error instanceof Error ? error.message : 'Could not play this.');
    } finally {
      if (run.current === own) {
        run.current = undefined;
        setSounding(undefined);
      }
    }
  };

  /** Runs one job for a line, on the saved script. */
  const work = async (id: string, job: (scriptId: string) => Promise<FilmProject>): Promise<boolean> => {
    if (making.has(id)) return false;
    setMaking((prev) => new Set([...prev, id]));
    try {
      const scriptId = await saveFirst();
      if (!scriptId) return false;
      onUpdateProject(await job(scriptId));
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not make this sound.');
      return false;
    } finally {
      setMaking((prev) => new Set([...prev].filter((other) => other !== id)));
    }
  };
  const makeVoice = (beat: ScriptDialogueBeat) => {
    const engine = voiceEngine(asSaved(beat), project.assets, action);
    let words: string | undefined;
    return work(beat.id, (scriptId) => makeLineVoice(project.id, scriptId, beat.id, {
      prefer: true,
      ...parseVoiceModelId(action.model?.id),
      // Only the engine whose cost stood beside the button, and the line as this press saved it.
      stands: (now) => {
        const line = now.nodes[scriptId]?.artifacts?.scenes?.flatMap((entry) => entry.elements)
          .find((entry) => entry.id === beat.id);
        if (line?.kind !== 'dialogue' || voiceEngine(line, now.assets, action) !== engine) return false;
        const said = JSON.stringify([line.line, line.speakerId, line.delivery]);
        words ??= said;
        return said === words;
      },
    }));
  };
  const useTake = (id: string, takeId: string) => work(id, (scriptId) => preferLineVoice(project.id, scriptId, id, takeId));

  const sceneNode = resolveSceneNodeForScriptScene(project, scriptNode, scene?.id);
  const itemOf = (beat: { id: string }) => scene && cueSoundItem(sceneNode, scriptNode?.id, scene.id, beat.id);
  const addSound = (beat: { id: string }, source: SoundSource) => {
    const scriptSceneId = scene?.id;
    return work(beat.id, async (scriptId) => {
      // Saving the script may just have made the Scene.
      const now = latestProject(project.id) ?? project;
      const owner = resolveSceneNodeForScriptScene(now, now.nodes[scriptId], scriptSceneId);
      if (!owner) throw new Error('This scene has no place for sounds yet. Give it a heading first.');
      const { itemId } = await addSoundItem(project.id, owner.id, { cueId: beat.id });
      return addSoundTake(project.id, owner.id, itemId, source, true);
    });
  };

  const missingVoices = (scene?.elements ?? []).filter(
    (beat): beat is ScriptDialogueBeat =>
      beat.kind === 'dialogue' && Boolean(beat.line.trim()) && voiceOf(beat).kind === 'make' && !making.has(beat.id),
  );
  const missingCost = sceneVoiceCost(missingVoices.map(costOf));
  const makeMissing = async () => {
    if (makingSceneRef.current || missingVoices.length === 0) return;
    makingSceneRef.current = true;
    setMakingScene(true);
    try {
      for (const beat of missingVoices) {
        if (!(await makeVoice(beat))) break;
      }
    } finally {
      makingSceneRef.current = false;
      setMakingScene(false);
    }
  };

  return {
    action, making, makingScene, sounding, stop, voiceOf, play, work, makeVoice, useTake, costOf, itemOf, addSound,
    missingVoices, missingCost, makeMissing,
  };
}
export type ScriptSound = ReturnType<typeof useScriptSound>;
