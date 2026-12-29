import { describe, expect, it } from 'vitest';
import { titleFromIdea } from './ideaTitle';

describe('titleFromIdea', () => {
  it.each([
    ['', ''],
    ['The Night Signal. A train that never comes.', 'The Night Signal'],
    ['A lighthouse keeper finds a message in a bottle, written in their own hand.', 'A lighthouse keeper finds a message in a bottle'],
    ['Two sisters rebuild the old family bakery after the flood takes the whole street', 'Two sisters rebuild the old family bakery'],
    ['An old clockmaker repairs the last watch of the city', 'An old clockmaker repairs the last watch'],
    ['灯台守は海の返事を聞く', '灯台守は海の返事を聞く'],
  ])('names %j', (idea, title) => expect(titleFromIdea(idea)).toBe(title));
});
