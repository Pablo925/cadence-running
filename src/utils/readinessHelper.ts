export type ReadinessZoneId =
  | 'overload'
  | 'productive'
  | 'balanced'
  | 'fresh'
  | 'detraining'
  | 'unknown';

export type ReadinessTone = 'ok' | 'warn' | 'alert' | 'neutral';

export interface ReadinessAnalysis {
  hasData: boolean;
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  rampRate: number | null;
  zoneId: ReadinessZoneId;
  headline: string;
  shortLabel: string;
  tone: ReadinessTone;
  badgeClass: string;
  pillClass: string;
  colorVar: string;
  advice: string;
  gaugePct: number;
  rampSummary: string;
}

export function formatSignedTsb(tsb: number | null | undefined, decimals = 1): string {
  if (tsb == null || !Number.isFinite(tsb)) return '—';
  const rounded = Number(tsb.toFixed(decimals));
  const absFormatted = Math.abs(rounded).toFixed(decimals).replace('.', ',');
  if (rounded > 0) return `+${absFormatted}`;
  if (rounded < 0) return `-${absFormatted}`;
  return absFormatted;
}

export function formatSignedDelta(delta: number | null | undefined): string {
  if (delta == null || !Number.isFinite(delta)) return '—';
  const rounded = Math.round(delta);
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `${rounded}`;
  return '0';
}

function getRampSummary(rampRate?: number | null): string {
  if (rampRate == null || !Number.isFinite(rampRate)) {
    return 'Rythme stable';
  }
  if (rampRate > 2.5) {
    return 'Montée rapide — prudence tendon';
  }
  if (rampRate >= 0.5) {
    return 'Progression maîtrisée';
  }
  return "Phase d'assimilation";
}

function computeGaugePct(tsb: number): number {
  const raw = ((tsb + 25) / 50) * 100;
  return Math.max(3, Math.min(97, Math.round(raw * 10) / 10));
}

export function analyzeReadiness(
  ctl?: number | null,
  atl?: number | null,
  rampRate?: number | null
): ReadinessAnalysis {
  const hasCtl = ctl != null && Number.isFinite(ctl);
  const hasAtl = atl != null && Number.isFinite(atl);
  const validRamp = rampRate != null && Number.isFinite(rampRate) ? rampRate : null;
  const rampSummary = getRampSummary(validRamp);

  if (!hasCtl || !hasAtl) {
    return {
      hasData: false,
      ctl: hasCtl ? ctl : null,
      atl: hasAtl ? atl : null,
      tsb: null,
      rampRate: validRamp,
      zoneId: 'unknown',
      headline: 'Données en attente',
      shortLabel: 'Non calculé',
      tone: 'neutral',
      badgeClass: 'badge',
      pillClass: '',
      colorVar: 'var(--text-muted)',
      advice: 'Synchronise ton suivi Wellness pour analyser ta forme et ta récupération.',
      gaugePct: 50,
      rampSummary,
    };
  }

  const tsb = Math.round((ctl - atl) * 10) / 10;
  const gaugePct = computeGaugePct(tsb);

  if (tsb < -15) {
    return {
      hasData: true,
      ctl,
      atl,
      tsb,
      rampRate: validRamp,
      zoneId: 'overload',
      headline: 'Fatigue accumulée',
      shortLabel: 'Surcharge',
      tone: 'alert',
      badgeClass: 'badge badge-alert',
      pillClass: 'is-alert',
      colorVar: 'var(--status-alert)',
      advice:
        "Charge élevée : privilégie un footing souple Z2, veille au sommeil et reste vigilant sur le tendon d'Achille.",
      gaugePct,
      rampSummary,
    };
  }

  if (tsb < -5) {
    return {
      hasData: true,
      ctl,
      atl,
      tsb,
      rampRate: validRamp,
      zoneId: 'productive',
      headline: 'Phase de progression',
      shortLabel: 'Productif',
      tone: 'ok',
      badgeClass: 'badge badge-ok',
      pillClass: 'is-ok',
      colorVar: 'var(--zone-z2)',
      advice:
        'Zone idéale de construction : la charge stimule tes progrès sans excès, surveille la raideur matinale.',
      gaugePct,
      rampSummary,
    };
  }

  if (tsb <= 5) {
    return {
      hasData: true,
      ctl,
      atl,
      tsb,
      rampRate: validRamp,
      zoneId: 'balanced',
      headline: 'Équilibre optimal',
      shortLabel: 'Équilibré',
      tone: 'ok',
      badgeClass: 'badge badge-ok',
      pillClass: 'is-ok',
      colorVar: 'var(--status-ok)',
      advice:
        'Bon équilibre entre entraînement et récupération : feu vert pour ta prochaine séance clé.',
      gaugePct,
      rampSummary,
    };
  }

  if (tsb <= 20) {
    return {
      hasData: true,
      ctl,
      atl,
      tsb,
      rampRate: validRamp,
      zoneId: 'fresh',
      headline: 'Jambes fraîches',
      shortLabel: 'Frais',
      tone: 'ok',
      badgeClass: 'badge badge-ok',
      pillClass: 'is-ok',
      colorVar: 'var(--status-ok)',
      advice:
        'Excellente fraîcheur disponible — zone idéale pour performer le jour du Semi-Marathon.',
      gaugePct,
      rampSummary,
    };
  }

  return {
    hasData: true,
    ctl,
    atl,
    tsb,
    rampRate: validRamp,
    zoneId: 'detraining',
    headline: 'Repos prolongé',
    shortLabel: 'Très frais',
    tone: 'warn',
    badgeClass: 'badge badge-warn',
    pillClass: 'is-warn',
    colorVar: 'var(--status-warn)',
    advice:
      "Très peu de fatigue récente : reprise progressive recommandée sans sauter d'étape.",
    gaugePct,
    rampSummary,
  };
}
