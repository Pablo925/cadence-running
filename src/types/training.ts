export interface AthleteProfile {
  id: string;
  name: string;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  timezone?: string | null;
  sex?: string | null;
  icu_resting_hr?: number | null;
  icu_weight?: number | null;
  icu_date_of_birth?: string | null;
}

export interface RunSportSettings {
  types: string[];
  lthr: number;
  max_hr: number;
  hr_zones: number[];
  hr_zone_names: string[];
  threshold_pace: number;
  pace_units: string;
  pace_zones: number[];
  pace_zone_names: string[];
}

export interface WorkoutTargetRange {
  start?: number;
  end?: number;
  units?: string;
}

export interface WorkoutStep {
  duration?: number;
  distance?: number;
  reps?: number;
  text?: string;
  warmup?: boolean;
  cooldown?: boolean;
  intensity?: string;
  pace?: WorkoutTargetRange;
  hr?: WorkoutTargetRange;
  steps?: WorkoutStep[];
}

export interface WorkoutZoneTime {
  id: string;
  secs: number;
}

export interface WorkoutDoc {
  steps?: WorkoutStep[];
  distance?: number;
  duration?: number;
  zoneTimes?: WorkoutZoneTime[];
  description?: string;
}

export type EventCategory = 'WORKOUT' | 'RACE_A' | 'RACE_B' | 'HOLIDAY' | 'NOTE' | string;

export interface CalendarEvent {
  id: number | string;
  start_date_local: string;
  end_date_local?: string | null;
  category: EventCategory;
  type?: string | null;
  name: string;
  description?: string | null;
  target?: string | null;
  moving_time?: number | null;
  distance?: number | null;
  icu_training_load?: number | null;
  icu_intensity?: number | null;
  workout_doc?: WorkoutDoc | null;
}

export interface Activity {
  id: string;
  start_date_local: string;
  type: string;
  name: string;
  description?: string | null;
  distance?: number | null;
  moving_time?: number | null;
  elapsed_time?: number | null;
  total_elevation_gain?: number | null;
  average_speed?: number | null;
  gap?: number | null;
  average_heartrate?: number | null;
  max_heartrate?: number | null;
  average_cadence?: number | null;
  average_stride?: number | null;
  decoupling?: number | null;
  icu_training_load?: number | null;
  icu_intensity?: number | null;
  icu_ctl?: number | null;
  icu_atl?: number | null;
  icu_hr_zone_times?: number[] | null;
  icu_pace_zone_times?: number[] | null;
  feel?: number | null;
  icu_rpe?: number | null;
  paired_event_id?: number | string | null;
  device_name?: string | null;
}

export interface ActivityMessage {
  id: number | string;
  created: string;
  name?: string | null;
  content: string;
  type?: string | null;
}

export interface WellnessEntry {
  id: string; // YYYY-MM-DD
  ctl?: number | null;
  atl?: number | null;
  rampRate?: number | null;
  restingHR?: number | null;
  hrv?: number | null;
  sleepSecs?: number | null;
  sleepScore?: number | null;
  sleepQuality?: number | null;
  steps?: number | null;
  fatigue?: number | null;
  soreness?: number | null;
  injury?: number | null;
  mood?: number | null;
  motivation?: number | null;
  stress?: number | null;
  weight?: number | null;
  comments?: string | null;
}

export type MorningStiffness = 'ok' | 'mild' | 'stiff';

export interface CoachCheckinMeta {
  achillesPain: number | null;
  itbPain: number | null;
  morningStiffness: MorningStiffness | null;
  freeNotes: string;
}

export type WorkoutIntensityType =
  | 'warmup'
  | 'easy'
  | 'tempo'
  | 'threshold'
  | 'rest'
  | 'cooldown';

export interface ParsedWorkoutSegment {
  id: string;
  label: string;
  durationSecs: number;
  distanceMeters: number;
  intensityType: WorkoutIntensityType;
  heightPct: number;
  targetText: string;
  colorVar: string;
}

export type StrengthMuscleGroup =
  | 'achilles_calves'
  | 'hip_itb'
  | 'glutes_hamstrings'
  | 'quads_knee'
  | 'core_pelvis';

export interface StrengthTempo {
  up: number;
  hold: number;
  down: number;
  label: string;
}

export interface StrengthExercise {
  id: string;
  name: string;
  shortName: string;
  muscleGroup: StrengthMuscleGroup;
  secondaryMuscles: StrengthMuscleGroup[];
  priority: 'core_rehab' | 'running_essential';
  equipment: string;
  setsDefault: number;
  repsDefault: string;
  tempo: StrengthTempo;
  restSec: number;
  keyCues: string[];
  avoidMistakes: string[];
  safetyNote: string;
  phase1Label: string;
  phase2Label: string;
  illustrationId: string;
  targetAreaLabel: string;
}

export interface StrengthRoutineItem {
  exerciseId: string;
  sets: number;
  reps: string;
  load?: string;
  tempoLabel?: string;
}

export interface StrengthRoutine {
  id: string;
  title: string;
  subtitle: string;
  durationMin: number;
  focusTag: string;
  description: string;
  exercises: StrengthRoutineItem[];
}

export interface CompletedStrengthLog {
  id: string;
  date: string;
  routineName: string;
  durationMin: number;
  exerciseIds: string[];
  muscleGroups: StrengthMuscleGroup[];
  painScore?: number | null;
  notes?: string;
  syncedToIntervals: boolean;
}

export interface CheckinPayload {
  dateIso: string;
  achillesPain: number | null;
  itbPain: number | null;
  morningStiffness: MorningStiffness | null;
  fatigue: number | null;
  soreness: number | null;
  mood: number | null;
  stress: number | null;
  sleepQuality: number | null;
  freeNotes: string;
}

export interface SnapshotPayload {
  fetchedAt: string;
  athlete: AthleteProfile;
  runSettings: RunSportSettings;
  events: CalendarEvent[];
  activities: Activity[];
  wellness: WellnessEntry[];
}

export type SyncMode = 'snapshot' | 'live';
export type AppTab = 'overview' | 'planning' | 'progress' | 'strength' | 'health';
export type ThemeMode = 'light' | 'dark';

export interface TrainingContextValue {
  loading: boolean;
  fetchedAt: string | null;
  athlete: AthleteProfile | null;
  runSettings: RunSportSettings | null;
  events: CalendarEvent[];
  activities: Activity[];
  wellness: WellnessEntry[];
  completedStrengthLogs: CompletedStrengthLog[];
  syncMode: SyncMode;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  hasPendingLocalChanges: boolean;
  pendingLocalCount: number;
  lastFlushMessage: string | null;
  clearSyncError: () => void;
  clearFlushMessage: () => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  connectApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  disconnectApiKey: () => void;
  refreshData: () => Promise<void>;
  submitCheckin: (
    payload: CheckinPayload
  ) => Promise<{ ok: boolean; synced: boolean; error?: string }>;
  submitActivityFeedback: (
    activityId: string,
    patch: { feel?: number | null; icu_rpe?: number | null; description?: string | null }
  ) => Promise<{ ok: boolean; synced: boolean; error?: string }>;
  getActivityMessages: (activityId: string) => Promise<ActivityMessage[]>;
  addActivityComment: (
    activityId: string,
    content: string
  ) => Promise<{ ok: boolean; synced: boolean; message?: ActivityMessage; error?: string }>;
  addCoachNote: (
    dateIso: string,
    title: string,
    description: string
  ) => Promise<{ ok: boolean; synced: boolean; error?: string }>;
  logStrengthCompletion: (
    log: Omit<CompletedStrengthLog, 'id' | 'syncedToIntervals'>
  ) => Promise<{ ok: boolean; synced: boolean; error?: string }>;
}
