import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { describe, expect, it } from 'vitest';
// @ts-expect-error The config is plain JavaScript.
import config from '../../tailwind.config.js';

// Tailwind drops a class it cannot build without a word, so a colour that does not exist, or one that cannot take
// transparency, only shows as a missing background on screen. Build every colour class the client uses and look for it.

const SRC = path.resolve(__dirname, '..');
const UTILITY = 'bg|text|border(?:-[trblxyse])?|ring|ring-offset|from|via|to|fill|stroke|divide|outline|shadow|decoration|accent|caret|placeholder';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Words shaped like a colour class that are not one. */
const NOT_COLORS = ['border-radius', 'shadow-xs'];

/** Colour classes in the text, variants included. Other `text-…`, `border-…` utilities come along: they produce CSS too. */
function colorClasses(text: string): string[] {
  const variants = String.raw`(?:[\w-]+(?:\[[^\]\s]*\])?(?:\/[\w-]+)?:|\[[^\]\s]*\]:)*`;
  const pattern = new RegExp(
    String.raw`(?<![\w/.:\]-])${variants}!?(?:${UTILITY})-[a-z]+(?:-[a-z]+)*(?:-\d+)?(?:\/(?:\d+|\[[^\]\s]+\]))?(?![\w/-])`, 'g');
  return (text.match(pattern) ?? []).filter((name) => !NOT_COLORS.includes(name));
}

/** The classes for which Tailwind builds no rule. */
async function missing(classes: string[], tailwind: object = config): Promise<string[]> {
  const built = await postcss([tailwindcss({ ...tailwind, content: [{ raw: classes.join('\n') }] })])
    .process('@tailwind utilities;', { from: undefined });
  const selectors: string[] = [];
  built.root.walkRules((rule) => { selectors.push(rule.selector.replace(/\\/g, '')); });
  const css = selectors.join('\n');
  return classes.filter((name) => !new RegExp(`\\.${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/-])`).test(css));
}

describe('colour classes', () => {
  it('all produce CSS', async () => {
    const used = new Map<string, string>();
    for (const file of sources(SRC)) {
      for (const name of colorClasses(readFileSync(file, 'utf8'))) if (!used.has(name)) used.set(name, path.relative(SRC, file));
    }
    expect(used.size).toBeGreaterThan(100);
    const absent = await missing([...used.keys()]);
    expect(absent.map((name) => `${name} (${used.get(name)})`)).toEqual([]);
  });

  it('are reported when a colour cannot take transparency or does not exist', async () => {
    const plain = { theme: { extend: { colors: { surface: 'var(--bg-surface)' } } } };
    const classes = colorClasses('"hover:bg-surface/90 bg-surface text-nowhere/50 bg-nowhere"');
    expect(classes).toEqual(['hover:bg-surface/90', 'bg-surface', 'text-nowhere/50', 'bg-nowhere']);
    expect(await missing(classes, plain)).toEqual(['hover:bg-surface/90', 'text-nowhere/50', 'bg-nowhere']);
  });

  it('keep the transparency a variable already has, and leave plain colours alone', async () => {
    const built = await postcss([tailwindcss({ ...config, content: [{ raw: 'bg-row-hover bg-row-hover/50' }] })])
      .process('@tailwind utilities;', { from: undefined });
    expect(built.css).toContain('background-color: var(--row-hover)');
    expect(built.css).toContain('background-color: color-mix(in srgb, var(--row-hover) calc(0.5 * 100%), transparent)');
  });
});
