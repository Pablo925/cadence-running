export const AVAILABLE_EXERCISE_VIDEOS: ReadonlySet<string> = new Set<string>([
  // Exercise IDs will be added here as each optimized .mp4 is placed in public/exercises/
]);

export function getExerciseImageSrc(illustrationId: string): string {
  const assets =
    typeof window !== 'undefined'
      ? (window as Window & { __CADENCE_ASSETS__?: Record<string, string> }).__CADENCE_ASSETS__
      : undefined;
  return assets?.[illustrationId] ?? `./exercises/${illustrationId}.webp`;
}

export function getExerciseVideoSrc(illustrationId: string): string | null {
  if (!AVAILABLE_EXERCISE_VIDEOS.has(illustrationId)) {
    return null;
  }
  return `./exercises/${illustrationId}.mp4`;
}
