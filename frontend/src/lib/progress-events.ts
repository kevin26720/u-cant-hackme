/**
 * "The player's progress may have changed" — fired after anything that gives points (today a correct
 * flag; later other activities). Listeners such as the creator-unlock watcher re-check what they care
 * about. Plain DOM event so nothing has to import the code that fires it.
 */
export const PROGRESS_EVENT = 'ctf:progress';

export function notifyProgress(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROGRESS_EVENT));
}
