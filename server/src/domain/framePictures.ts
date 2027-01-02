import { z } from 'zod';

export const FRAME_PICTURE_ROLES = ['camera', 'other_end', 'shot_before', 'earlier_frame', 'location', 'picked', 'person', 'thing', 'style'] as const;
export type FramePictureRole = (typeof FRAME_PICTURE_ROLES)[number];

export const framePictureSchema = z.object({
  role: z.enum(FRAME_PICTURE_ROLES),
  /** Project-relative. */
  path: z.string().min(1).max(2000),
  name: z.string().max(300),
  /** Which picture of it: "Wet coat", "At night". */
  detail: z.string().max(300).optional(),
  assetId: z.string().optional(),
  variantId: z.string().optional(),
}).strict();
export type FramePicture = z.infer<typeof framePictureSchema>;

/** The pictures a frame was made from, saved with it. */
export const madeFromSchema = z.object({
  /** How many pictures the model takes. */
  limit: z.number().int().min(0),
  sent: z.array(framePictureSchema),
  noRoom: z.array(framePictureSchema),
}).strict();
export type FramePictures = z.infer<typeof madeFromSchema>;

export interface FramePictureInput {
  camera?: FramePicture;
  /** Stands in for the camera of a shot without one, so the story's state carries over. */
  earlierFrame?: FramePicture;
  otherEnd?: FramePicture;
  shotBefore?: FramePicture;
  location?: FramePicture;
  picked: FramePicture[];
  people: FramePicture[];
  things: FramePicture[];
  style?: FramePicture;
  /** A static insert or an extreme close-up shows nothing of the place. */
  skipsLocation: boolean;
  limit: number;
}

/**
 * Which pictures a frame is made from, in the order they are sent. The prompt, "Made from", "What the model gets" and
 * the picture picker all ask here, so they can never disagree.
 */
export function framePictures(input: FramePictureInput): FramePictures {
  const { camera, earlierFrame, location, people, things, style, limit } = input;
  // The later of two pictures of one thing counts: nobody is sent twice.
  const picked = input.picked.filter((picture, index) =>
    !picture.assetId || !input.picked.slice(index + 1).some(({ assetId }) => assetId === picture.assetId));
  const isPicked = ({ assetId }: FramePicture) => Boolean(assetId) && picked.some((picture) => picture.assetId === assetId);
  const place = picked.find(({ assetId }) => assetId && assetId === location?.assetId) ?? (input.skipsLocation ? undefined : location);
  const [first, second, ...others] = people.filter((picture) => !isPicked(picture));
  const own = things.filter((picture) => !isPicked(picture));
  const main = first ?? own.shift();
  const seen = new Set<string>();
  const inOrder = [camera ?? earlierFrame, input.otherEnd, place, ...picked, input.shotBefore, main, second, style, ...others, ...own]
    .filter((picture): picture is FramePicture => {
      if (!picture || seen.has(picture.path)) return false;
      seen.add(picture.path);
      return true;
    });
  return { limit, sent: inOrder.slice(0, limit), noRoom: inOrder.slice(limit) };
}

const WORDS: Record<Exclude<FramePictureRole, 'camera'>, (name: string) => string> = {
  other_end: () => 'is how this shot starts: keep the same faces, clothes, place and light. Take the framing and action from the first picture and this prompt.',
  shot_before: () => 'is the shot before: keep faces, clothes, place and light consistent.',
  earlier_frame: () => 'is an earlier frame of this film: match its rendering, the faces, wardrobe and objects. Take the composition, camera angle and action only from this prompt.',
  location: (name) => `is the place, ${name}: keep its architecture, materials and colours.`,
  picked: (name) => `shows ${name}: follow it closely.`,
  person: (name) => `is ${name}: keep the face, hair and clothes.`,
  thing: (name) => `is ${name}: keep its design.`,
  style: () => 'sets the look (colour, contrast, grain, light): match its rendering, not its content or composition.',
};

/** Tells the model what each numbered picture is. The camera's picture has its own instruction. */
export function pictureLines(sent: readonly FramePicture[]): string {
  return sent.flatMap(({ role, name, detail }, index) => role === 'camera' ? []
    : [`Reference image ${index + 1} ${WORDS[role](role === 'picked' && detail ? `${name} (${detail})` : name)}`]).join(' ');
}
