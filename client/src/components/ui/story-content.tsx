import { cn } from './cn';
import { MarkdownText } from './markdown-text';
export const storyContentVariants = ['Original paragraph', 'Hook + three lines', 'Pitch card', 'Progressive detail', 'Highlight the difference', 'Concept + reference image'] as const;
export type StoryContentVariant = typeof storyContentVariants[number];
export interface StoryConcept {
  title: string; summary?: string; story?: string;
  subject?: string; tension?: string; payoff?: string; pitch?: string; angle?: string; distinction?: string;
  characters?: Array<{ name: string; role: string }>;
}
export function StoryContent({ concept, variant, expanded = false, image }: { concept: StoryConcept; variant: StoryContentVariant; expanded?: boolean; image?: string }) {
  const original = concept.story || concept.summary || '';
  const hook = concept.summary || concept.pitch || original;
  const details = [['Subject', concept.subject], ['Tension', concept.tension], ['Ending', concept.payoff]].filter(([, value]) => value);
  return <div className="space-y-4 text-sm leading-relaxed text-text-muted">
    {variant === 'Original paragraph' && <><p className="whitespace-pre-line leading-7"><MarkdownText>{original}</MarkdownText></p>{concept.payoff && <p className="leading-7"><span className="text-text-primary">Ends: </span><MarkdownText>{concept.payoff}</MarkdownText></p>}</>}
    {variant === 'Hook + three lines' && <><p className="font-medium text-text-primary"><MarkdownText>{hook}</MarkdownText></p>{details.length ? <dl className="space-y-3">{details.map(([label, value]) => <div key={label} className="grid gap-1 sm:grid-cols-[110px_1fr] sm:gap-3"><dt className="font-medium text-text-primary">{label}</dt><dd><MarkdownText>{value ?? ''}</MarkdownText></dd></div>)}</dl> : <p className="whitespace-pre-line">{original !== hook ? original : 'Add subject, tension and emotional payoff when refining this direction.'}</p>}</>}
    {variant === 'Pitch card' && <p className="text-lg font-medium leading-relaxed tracking-tight text-text-primary"><MarkdownText>{concept.pitch || hook}</MarkdownText></p>}
    {variant === 'Progressive detail' && <><p className="font-medium text-text-primary"><MarkdownText>{hook}</MarkdownText></p>{expanded && original !== hook && <p className="whitespace-pre-line leading-7"><MarkdownText>{original}</MarkdownText></p>}</>}
    {variant === 'Highlight the difference' && <><p className="border-b border-subtle pb-4 text-lg font-semibold leading-snug text-text-primary"><MarkdownText>{concept.angle || concept.distinction || hook}</MarkdownText></p><p><MarkdownText>{concept.pitch || original}</MarkdownText></p></>}
    {variant === 'Concept + reference image' && <>{image ? <img src={image} alt={`Visual reference for ${concept.title}`} className="aspect-[16/9] w-full rounded-md object-cover"/> : <p className="rounded-md border border-dashed border-subtle px-4 py-6 text-center">Add a visual reference below to compare this direction with an image.</p>}<p className={cn('font-medium text-text-primary')}><MarkdownText>{concept.pitch || hook}</MarkdownText></p></>}
  </div>;
}
