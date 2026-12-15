// The cast the screenplay writer is given. The Idea's protagonist ("A stiff, perfectionist lighthouse keeper") is
// usually also a Story character ("Arthur", role "Stiff, perfectionist lighthouse keeper"); listing both made the
// writer treat them as two people. One person, one entry: the Story names them, the Idea adds want and flaw, and a
// character asset with the same name adds its id and look.

export interface ScriptCharacter { id?: string; name: string; description: string }

interface Protagonist { nameOrRole?: string; want?: string; flaw?: string }
interface StoryCharacter { name: string; role?: string }
interface CharacterAsset { id: string; name: string; coreDescription?: string }

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);
const same = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

function protagonistIndex(protagonist: string, cast: StoryCharacter[]): number {
  const wanted = words(protagonist);
  let best = -1;
  let bestShared = 0;
  cast.forEach((character, index) => {
    if (same(character.name, protagonist)) { best = index; bestShared = Infinity; return; }
    const shared = [...words(`${character.name} ${character.role ?? ''}`)].filter(word => wanted.has(word)).length;
    if (shared > bestShared) { best = index; bestShared = shared; }
  });
  // The Story lists its lead first; with nothing in common, that is still who the Idea meant.
  return best >= 0 ? best : cast.length ? 0 : -1;
}

export function scriptCharacters(
  protagonist: Protagonist | undefined,
  storyCast: StoryCharacter[],
  assets: CharacterAsset[],
): ScriptCharacter[] {
  const motive = [protagonist?.want && `Want: ${protagonist.want}`, protagonist?.flaw && `Flaw: ${protagonist.flaw}`].filter(Boolean).join(' · ');
  const cast: ScriptCharacter[] = storyCast.map(character => ({ name: character.name, description: character.role || 'Supporting character' }));
  const lead = protagonist?.nameOrRole ? protagonistIndex(protagonist.nameOrRole, storyCast) : -1;
  if (lead >= 0) cast[lead]!.description = [cast[lead]!.description, motive].filter(Boolean).join(' · ');
  else if (protagonist?.nameOrRole) cast.unshift({ name: protagonist.nameOrRole, description: motive || 'Protagonist' });
  for (const asset of assets) {
    const match = cast.find(character => same(character.name, asset.name));
    if (match) Object.assign(match, { id: asset.id, ...(asset.coreDescription ? { description: [asset.coreDescription, motive && match === cast[lead] ? motive : ''].filter(Boolean).join(' · ') } : {}) });
    else if (!cast.some(character => character.id === asset.id)) cast.push({ id: asset.id, name: asset.name, description: asset.coreDescription ?? '' });
  }
  return cast;
}
