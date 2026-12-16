import {test,expect} from './fixtures';
import {emptyTimeline} from '../server/src/domain/timeline';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

test('MP4 audio stays unfaded at zero and preserves explicitly configured fades',async({request,project,scratch})=>{
 test.setTimeout(90000);
 const base='/api/projects/'+project.id,id=project.activeWorkingCutId;
 const state=async()=>(await request.get(base)).json();
 const save=async(document:any)=>{const r=await request.patch(base+'/timelines/'+id,{data:{revision:(await state()).revision,document}});expect(r.ok(),await r.text()).toBeTruthy();};
 await save(emptyTimeline(10,16,16));
 const tone=path.join(scratch,'tone.wav');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=1',tone]);
 const imported=await request.post(base+'/timelines/'+id+'/import?filename=tone.wav&duration=1&as=layer',{headers:{'Content-Type':'application/octet-stream'},data:await fs.readFile(tone)});expect(imported.ok(),await imported.text()).toBeTruthy();
 const render=async()=>{
  const r=await request.post(base+'/timelines/'+id+'/export',{data:{revision:(await state()).revision}});expect(r.ok(),await r.text()).toBeTruthy();
  await expect.poll(async()=>(await(await request.get(base+'/timelines/'+id+'/status')).json()).job?.status,{timeout:60000}).not.toBe('running');
  const status=await(await request.get(base+'/timelines/'+id+'/status')).json();expect(status.job.status,JSON.stringify(status.job)).toBe('complete');
  const output=path.join(scratch,(await state()).nodes[id].artifacts.mediaUrl);
  const samples=execFileSync('ffmpeg',['-v','error','-i',output,'-vn','-ac','1','-ar','48000','-f','f32le','pipe:1']);
  return(start:number,end:number)=>{let sum=0,count=0;for(let i=Math.round(start*48000);i<Math.round(end*48000);i++){sum+=samples.readFloatLE(i*4)**2;count++;}return Math.sqrt(sum/count);};
 };
 const flat=await render(),middle=flat(.45,.55);
 expect(middle).toBeGreaterThan(.04);expect(flat(.02,.12)/middle).toBeGreaterThan(.9);expect(flat(.02,.12)/middle).toBeLessThan(1.1);expect(flat(.88,.98)/middle).toBeGreaterThan(.9);
 const document=(await state()).timelines[id];// Timelines follow the project FPS, so fades are set as 0.3 s of the document's frames.
 const fade=Math.round(.3*document.fps);document.layers[0].fadeInFrames=fade;document.layers[0].fadeOutFrames=fade;await save(document);
 const faded=await render();expect(faded(.02,.12)).toBeLessThan(faded(.45,.55)*.5);expect(faded(.88,.98)).toBeLessThan(faded(.45,.55)*.5);
});

test('generated voice take node exports cleanly with and without fades', async ({ request, project, scratch, ports }) => {
  test.setTimeout(90000);
  const { createServer } = await import('node:http');
  const samples24k = Math.floor(24000 * 1.0);
  const pcm = Buffer.alloc(samples24k * 2);
  for (let i = 0; i < samples24k; i++) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 24000) * 14000), i * 2);
  }
  const mockGemini = createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }],
      }),
    );
  });
  await new Promise<void>((resolve) => mockGemini.listen(ports.voice, '127.0.0.1', resolve));

  try {
    const base = '/api/projects/' + project.id;
    const cutId = project.activeWorkingCutId;
    const state = async () => (await request.get(base)).json();
    const saveCut = async (document: any) => {
      const r = await request.patch(base + '/timelines/' + cutId, { data: { revision: (await state()).revision, document } });
      expect(r.ok(), await r.text()).toBeTruthy();
    };
    await saveCut(emptyTimeline(10, 16, 16));

    const script = Object.values((await state()).nodes as Record<string, any>).find((n: any) => n.stage === 'script');
    const charAssetRes = await request.post(base + '/assets', {
      data: { revision: (await state()).revision, name: 'Mara', category: 'character' },
    });
    const locAssetRes = await request.post(base + '/assets', {
      data: { revision: (await state()).revision, name: 'Room', category: 'environment' },
    });
    const charId = (await charAssetRes.json()).asset.id;
    const locId = (await locAssetRes.json()).asset.id;
    const patchScript = await request.patch(base + `/nodes/${script.id}`, {
      headers: { 'x-project-revision': String((await state()).revision) },
      data: {
        artifacts: {
          scenes: [{
            id: 'sc1',
            setting: 'INT',
            locationId: locId,
            timeOfDay: 'DAY',
            slugline: 'INT. ROOM - DAY',
            objective: '',
            elements: [{ id: 'dlg1', kind: 'dialogue', speakerId: charId, speaker: 'Mara', line: 'Voice take fixture line.', channel: 'on_screen' }],
          }],
        },
        removedScenes: Object.fromEntries((script.artifacts.scenes ?? []).map((item: { id: string }) => [item.id, 'delete'])),
      },
    });
    expect(patchScript.ok(), await patchScript.text()).toBeTruthy();

    const gen = await request.post(base + `/scripts/${script.id}/lines/dlg1/voice`, {
      data: { revision: (await state()).revision, requestId: 'e2e-take-fixture' },
    });
    expect(gen.ok(), await gen.text()).toBeTruthy();
    const jobId = (await gen.json()).job.id;

    await expect
      .poll(async () => (await (await request.get(base + `/scripts/${script.id}/voice-jobs/${jobId}`)).json()).job.status, { timeout: 15000 })
      .toBe('complete');

    const takeId = (await state()).nodes[script.id].artifacts.scenes[0].elements[0].voice.preferredTakeId;
    const placed = await request.post(base + `/timelines/${cutId}/place-source`, {
      data: { revision: (await state()).revision, sourceId: script.id, itemId: 'dlg1', takeId, kind: 'layer' },
    });
    expect(placed.ok(), await placed.text()).toBeTruthy();
    // The cut renders at the project's size and FPS; trim its stand-in shot to the 1 s take so renders stay quick.
    const trimmed = (await state()).timelines[cutId];
    trimmed.sequence = trimmed.sequence.map((clip: any) => ({ ...clip, frames: Math.min(clip.frames, Math.round(trimmed.fps)) }));
    await saveCut(trimmed);

    const renderRms = async () => {
      const r = await request.post(base + '/timelines/' + cutId + '/export', { data: { revision: (await state()).revision } });
      expect(r.ok(), await r.text()).toBeTruthy();
      await expect.poll(async () => (await (await request.get(base + '/timelines/' + cutId + '/status')).json()).job?.status, { timeout: 60000 }).not.toBe('running');
      const status = await (await request.get(base + '/timelines/' + cutId + '/status')).json();
      expect(status.job.status, JSON.stringify(status.job)).toBe('complete');
      const output = path.join(scratch, (await state()).nodes[cutId].artifacts.mediaUrl);
      const samples = execFileSync('ffmpeg', ['-v', 'error', '-i', output, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 256 * 1024 * 1024 });
      return (start: number, end: number) => {
        let sum = 0;
        let count = 0;
        for (let i = Math.round(start * 48000); i < Math.round(end * 48000); i++) {
          sum += samples.readFloatLE(i * 4) ** 2;
          count++;
        }
        return Math.sqrt(sum / count);
      };
    };

    const flat = await renderRms();
    const mid = flat(0.45, 0.55);
    expect(mid).toBeGreaterThan(0.04);
    expect(flat(0.02, 0.12) / mid).toBeGreaterThan(0.9);
    expect(flat(0.88, 0.98) / mid).toBeGreaterThan(0.9);

    const doc = (await state()).timelines[cutId];
    // Timelines follow the project FPS, so fades are set as 0.3 s of the document's frames.
    doc.layers[0].fadeInFrames = Math.round(0.3 * doc.fps);
    doc.layers[0].fadeOutFrames = Math.round(0.3 * doc.fps);
    await saveCut(doc);
    const faded = await renderRms();
    expect(faded(0.02, 0.12)).toBeLessThan(faded(0.45, 0.55) * 0.5);
    expect(faded(0.88, 0.98)).toBeLessThan(faded(0.45, 0.55) * 0.5);
  } finally {
    await new Promise<void>((resolve) => mockGemini.close(() => resolve()));
  }
});

