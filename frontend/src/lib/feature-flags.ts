/**
 * Local, hand-flipped feature flags — no remote flag service wired up yet.
 * Kept as a single object so a flag's default is one line to change, and
 * so old implementations behind a flipped-off flag stay in the codebase
 * (not deleted) for a quick rollback.
 */
export const FEATURE_FLAGS = {
  /** true = PantherDisintegrate (particle disintegrate/reintegrate).
   *  false = PantherMatrix (the original dot-matrix silhouette). */
  newPantherAnimation: true,
} as const;
