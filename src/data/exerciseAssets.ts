export function getExerciseImageSrc(illustrationId: string): string {
  const assets =
    typeof window !== 'undefined'
      ? (window as Window & { __CADENCE_ASSETS__?: Record<string, string> }).__CADENCE_ASSETS__
      : undefined;
  return assets?.[illustrationId] ?? `./exercises/${illustrationId}.webp`;
}
