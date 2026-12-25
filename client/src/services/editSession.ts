const KEY = 'studio.editSession';
let current: string | undefined;

/** Whose undo steps an edit joins. It lasts as long as the tab, so a reload keeps them and another tab has its own. */
export function editSessionId(): string {
  if (current) return current;
  try { current = sessionStorage.getItem(KEY) ?? undefined; } catch { /* Storage can be blocked; the steps then end with the page. */ }
  if (!current) {
    current = crypto.randomUUID();
    try { sessionStorage.setItem(KEY, current); } catch { /* As above. */ }
  }
  return current;
}
