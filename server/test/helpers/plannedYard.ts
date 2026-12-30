import type { PlacePlan, PlacePlanInput, PlacePlanObject } from '../../src/domain/placePlan.js';

export function makeObjects(count = 18): PlacePlanObject[] {
  const list: PlacePlanObject[] = [
    {
      id: 'ground.pad',
      what: 'Packed gravel yard',
      center: [0, 0.02, 0],
      size: [30, 0.04, 30],
      turn: 0,
      solid: false,
      part: 'yard',
    },
    {
      id: 'crate.low',
      what: 'Weathered wooden crate',
      center: [3, 0.4, 2],
      size: [1.2, 0.8, 1.2],
      turn: 0,
      solid: true,
      part: 'yard',
    },
    {
      id: 'pillar.tall',
      what: 'Concrete support column',
      center: [-4, 1.5, 4],
      size: [0.8, 3.0, 0.8],
      turn: 15,
      solid: true,
      part: 'yard',
    },
  ];
  for (let i = list.length; i < count; i += 1) {
    list.push({
      id: `prop.item-${i}`,
      what: `Set dressing prop ${i}`,
      center: [-8 + (i % 5) * 3, 0.25, -8 - Math.floor(i / 5) * 2],
      size: [0.5, 0.5, 0.5],
      turn: 0,
      solid: true,
      part: 'props',
    });
  }
  return list;
}

export function makeBaseInput(): PlacePlanInput {
  return {
    filmLook: {
      renderStyle: 'photographic',
      monochrome: false,
      style: ['Lighting Mood: golden_hour'],
    },
    aspectRatio: '16:9',
    places: [{ name: 'Courtyard', description: 'Open stone courtyard' }],
    performers: [
      { name: 'Scout', description: 'Young runner' },
      { name: 'Companion', description: 'Friend' },
    ],
    scenes: [
      {
        slugline: 'EXT. COURTYARD - DAY',
        time: 'DAY',
        objective: 'Cross the yard',
        elements: ['Scout walks across the yard.'],
        shots: [
          {
            id: 'sh-1',
            label: 'Master walk',
            action: 'Scout walks left to right',
            shotType: 'MS',
            lens: '35mm',
            movement: 'Tracking',
            travel: 'L->R',
            duration: 4,
          },
          {
            id: 'sh-2',
            label: 'Close look',
            action: 'Push in on Scout',
            shotType: 'MCU',
            lens: '50mm',
            movement: 'Push-In',
            travel: 'still',
            duration: 4,
          },
        ],
      },
    ],
  };
}

export function makeBasePlan(): PlacePlan {
  return {
    name: 'Stone Courtyard',
    period: '1970s, coastal town, late afternoon',
    summary: 'A quiet stone courtyard behind an old workshop.',
    area: { min: [-12, -12], max: [12, 12] },
    objects: makeObjects(18),
    small: ['tin bucket', 'coiled rope', 'chalk mark on wall'],
    light: 'Low warm sun from the west, cool shadow fill.',
    performers: [
      { name: 'Scout', height: 1.6 },
      { name: 'Companion', height: 1.4 },
    ],
    shots: [
      {
        id: 'sh-1',
        why: 'Follows Scout crossing the courtyard left to right.',
        camera: [
          { t: 0, position: [-1, 1.2, 4.0], target: [-1, 0.8, 0], mm: 35 },
          { t: 4, position: [1, 1.2, 4.0], target: [1, 0.8, 0], mm: 35 },
        ],
        marks: [
          {
            name: 'Scout',
            main: true,
            keys: [
              { t: 0, position: [-1, 0, 0] },
              { t: 4, position: [1, 0, 0] },
            ],
            visible: [0, 4],
          },
          {
            name: 'Companion',
            main: false,
            keys: [{ t: 0, position: [0, 0, -1] }],
            visible: [0, 4],
          },
        ],
      },
      {
        id: 'sh-2',
        why: 'Pushes in to hold Scout as they pause.',
        camera: [
          { t: 0, position: [1.2, 1.1, 3.0], target: [1.2, 0.8, 0], mm: 50 },
          { t: 4, position: [1.2, 1.0, 2.0], target: [1.2, 0.8, 0], mm: 50 },
        ],
        marks: [
          {
            name: 'Scout',
            main: true,
            keys: [
              { t: 0, position: [1.2, 0, 0] },
              { t: 4, position: [1.2, 0, 0] },
            ],
            visible: [0, 4],
          },
        ],
      },
    ],
  };
}
