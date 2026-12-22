/** Covers without a picture. A project stores the id, so a colour can be retuned without touching projects. */
export const COVER_COLORS = [
  { id: 'ink', label: 'Ink', background: '#1f2937' },
  { id: 'slate', label: 'Slate', background: '#64748b' },
  { id: 'clay', label: 'Clay', background: '#b4533c' },
  { id: 'ochre', label: 'Ochre', background: '#c98a2b' },
  { id: 'moss', label: 'Moss', background: '#4d6b45' },
  { id: 'plum', label: 'Plum', background: '#6b3a5b' },
  { id: 'dusk', label: 'Dusk', background: 'linear-gradient(120deg, #1e2a4a, #7a4a6d 55%, #e39b6b)' },
  { id: 'dawn', label: 'Dawn', background: 'linear-gradient(120deg, #f2c79a, #e58f86 50%, #7c7fb0)' },
  { id: 'lagoon', label: 'Lagoon', background: 'linear-gradient(120deg, #0f3d4c, #2f8f8b 60%, #b9dcb8)' },
  { id: 'forest', label: 'Forest', background: 'linear-gradient(120deg, #14261d, #3f6b4a 60%, #c7b76a)' },
  { id: 'ember', label: 'Ember', background: 'linear-gradient(120deg, #2a1216, #9c2f2a 55%, #f0a03c)' },
  { id: 'neon', label: 'Neon', background: 'linear-gradient(120deg, #1b1240, #a02c8c 55%, #35b6d6)' },
] as const;

export const coverBackground = (id?: string) => COVER_COLORS.find((color) => color.id === id)?.background;
