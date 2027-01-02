import type { ReactNode } from 'react';

export interface NewsItem {
  id: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  alert?: boolean;
}

/**
 * Orders news items with the most urgent first: alerts (failures) before non-alerts,
 * preserving caller order within each group.
 */
export function orderNews(items: readonly NewsItem[]): NewsItem[] {
  const alerts: NewsItem[] = [];
  const rest: NewsItem[] = [];
  for (const item of items) {
    if (item.alert) alerts.push(item);
    else rest.push(item);
  }
  return [...alerts, ...rest];
}
