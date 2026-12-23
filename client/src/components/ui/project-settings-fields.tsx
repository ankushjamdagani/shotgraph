import type { ReactNode } from 'react';
import type { AspectRatio } from '../../../../server/src/domain/aspectRatio';
import { SUPPORTED_PROJECT_FPS } from '../../../../server/src/domain/timebase';
import { KIND_GROUPS, STYLE_GROUPS } from '../../../../server/src/domain/filmForm';
import { ChoiceGroup } from './choice-group';
import { Input, Label, Textarea } from './input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export function ProjectSettingsFields({
  aspect,
  onAspectChange,
  duration,
  onDurationChange,
  notes,
  onNotesChange,
  references,
  fps,
  onFpsChange,
  kind,
  onKindChange,
  style,
  onStyleChange,
  genre,
  onGenreChange,
}: {
  aspect: AspectRatio;
  onAspectChange: (value: AspectRatio) => void;
  duration: number;
  onDurationChange: (value: number) => void;
  notes: string;
  onNotesChange: (value: string) => void;
  references?: ReactNode;
  fps?: number;
  onFpsChange?: (value: number) => void;
  kind?: string;
  onKindChange?: (value: string) => void;
  style?: string;
  onStyleChange?: (value: string) => void;
  genre?: string;
  onGenreChange?: (value: string) => void;
}) {
  return (
                        <div className="mt-8 space-y-7 border-t border-subtle pt-6">
                        <section className="space-y-3">
                          <h2 className="text-sm font-medium">Format</h2>
                          <ChoiceGroup
                            label="Format"
                            value={aspect}
                            onChange={(v) => onAspectChange(v as AspectRatio)}
                            options={[
                              {
                                value: '9:16',
                                label: 'Portrait · 9:16',
                                description: '1080 × 1920',
                              },
                              {
                                value: '16:9',
                                label: 'Landscape · 16:9',
                                description: '1920 × 1080',
                              },
                              {
                                value: '1:1',
                                label: 'Square · 1:1',
                                description: '1080 × 1080',
                              },
                              {
                                value: '4:3',
                                label: 'Academy · 4:3',
                                description: '1440 × 1080',
                              },
                              {
                                value: '2.39:1',
                                label: 'Scope · 2.39:1',
                                description: '2560 × 1070',
                              },
                            ]}
                          />
                        </section>
                        <section className="space-y-3">
                          <h2 className="text-sm font-medium">Duration</h2>
                          <ChoiceGroup
                            label="Duration"
                            value={String(duration)}
                            onChange={(v) => onDurationChange(Number(v))}
                            options={[15, 30, 60].map((n) => ({
                              value: String(n),
                              label: `${n} seconds`,
                            }))}
                          />
                        </section>
                        {(onFpsChange || onKindChange || onStyleChange || onGenreChange) && (
                          <section className="grid gap-4 sm:grid-cols-2">
                            {onFpsChange && (
                              <div className="space-y-2">
                                <Label htmlFor="project-fps-select">Frame rate</Label>
                                <Select value={String(fps ?? 24)} onValueChange={(v) => onFpsChange(Number(v))}>
                                  <SelectTrigger id="project-fps-select" aria-label="Project frame rate">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {SUPPORTED_PROJECT_FPS.map((rate) => (
                                      <SelectItem key={rate} value={String(rate)}>
                                        {rate === 23.976 ? '23.976 (24000/1001)' : `${rate} fps`}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                            {onKindChange && (
                              <div className="space-y-2">
                                <Label htmlFor="project-kind-input">Kind</Label>
                                <Input
                                  id="project-kind-input"
                                  list="project-kind-choices"
                                  maxLength={100}
                                  value={kind ?? ''}
                                  onChange={(e) => onKindChange(e.target.value)}
                                  placeholder="e.g. Short film, Music video"
                                />
                                <datalist id="project-kind-choices">
                                  {KIND_GROUPS.flatMap(({ choices }) => choices).map((choice) => <option key={choice} value={choice} />)}
                                </datalist>
                              </div>
                            )}
                            {onStyleChange && (
                              <div className="space-y-2">
                                <Label htmlFor="project-style-input">Style</Label>
                                <Input
                                  id="project-style-input"
                                  list="project-style-choices"
                                  maxLength={100}
                                  value={style ?? ''}
                                  onChange={(e) => onStyleChange(e.target.value)}
                                  placeholder="e.g. Live action, Anime"
                                />
                                <datalist id="project-style-choices">
                                  {STYLE_GROUPS.flatMap(({ choices }) => choices).map((choice) => <option key={choice} value={choice} />)}
                                </datalist>
                              </div>
                            )}
                            {onGenreChange && (
                              <div className="space-y-2">
                                <Label htmlFor="project-genre-input">Genre / Tone guide</Label>
                                <Input
                                  id="project-genre-input"
                                  value={genre ?? ''}
                                  onChange={(e) => onGenreChange(e.target.value)}
                                  placeholder="e.g. Drama, Documentary"
                                />
                              </div>
                            )}
                          </section>
                        )}
                        <div className="space-y-2">
                          <Label htmlFor="project-specs">
                            Custom prompt{' '}
                            <span className="font-normal text-text-muted">
                              (optional)
                            </span>
                          </Label>
                          <Textarea
                            variant="plain"
                            id="project-specs"
                            value={notes}
                            onChange={event => onNotesChange(event.target.value)}
                            rows={3}
                            placeholder="Anything else we should know? Add preferences, context, constraints, or references."
                            aria-describedby="format-notes-help"
                          />
                          {references}
                          <p id="format-notes-help" className="text-xs text-text-muted">
                            Share any extra information or instructions for the project. Format and duration are set separately above.
                          </p>
                        </div>
                        </div>
  );
}
