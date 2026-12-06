import {
  CharacterFacets,
  ConversationTopic,
  LanguageMode,
  NpcAiProfile,
  NpcEmotion,
  PersistedNpcRecord,
  PersistedWorldAiState,
  TimeOfDayPhase,
} from './npcTypes';

const STORAGE_KEY = 'riesi_3d_npc_ai_state_v1';
const PREFS_STORAGE_KEY = 'riesi_3d_world_prefs_v1';
const CURRENT_VERSION = 2;

export interface WorldUserPrefs {
  languageMode: LanguageMode;
  vehicleCount: number;
}

export function loadWorldUserPrefs(): WorldUserPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { languageMode: 'bilingual_scn', vehicleCount: 60 };
    }
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { languageMode: 'bilingual_scn', vehicleCount: 60 };
    const parsed = JSON.parse(raw) as Partial<WorldUserPrefs>;
    const lang: LanguageMode =
      parsed.languageMode === 'scn_only' ||
      parsed.languageMode === 'it_only' ||
      parsed.languageMode === 'bilingual_scn'
        ? parsed.languageMode
        : 'bilingual_scn';
    const vc =
      typeof parsed.vehicleCount === 'number' && Number.isFinite(parsed.vehicleCount)
        ? Math.max(0, Math.min(120, Math.round(parsed.vehicleCount)))
        : 60;
    return { languageMode: lang, vehicleCount: vc };
  } catch {
    return { languageMode: 'bilingual_scn', vehicleCount: 60 };
  }
}

export function saveWorldUserPrefs(prefs: WorldUserPrefs): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getTimeOfDayPhase(hour: number): TimeOfDayPhase {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 6.0 && h < 12.0) return 'mattina';
  if (h >= 12.0 && h < 14.5) return 'mezzogiorno';
  if (h >= 14.5 && h < 18.5) return 'pomeriggio';
  if (h >= 18.5 && h < 22.0) return 'sera';
  return 'notte';
}

export function getTimeOfDayLabel(phase: TimeOfDayPhase): string {
  switch (phase) {
    case 'mattina':
      return 'Mattina';
    case 'mezzogiorno':
      return 'Mezzogiorno';
    case 'pomeriggio':
      return 'Pomeriggio';
    case 'sera':
      return 'Sera';
    case 'notte':
      return 'Notte';
  }
}

export function serializeNpcProfiles(
  profiles: NpcAiProfile[],
  simHour: number,
  simDay: number
): PersistedWorldAiState {
  const npcs: PersistedNpcRecord[] = profiles.map((p) => ({
    id: p.identity.id,
    identity: { ...p.identity },
    personality: { ...p.personality },
    facets: { ...p.facets },
    personalityLabels: [...p.personalityLabels],
    backstory: {
      ...p.backstory,
      hobbies: [...p.backstory.hobbies],
    },
    habits: {
      ...p.habits,
      favoriteTopics: [...p.habits.favoriteTopics],
    },
    needs: { ...p.needs },
    activity: p.activity,
    destinationLabel: p.destinationLabel,
    relationships: Object.fromEntries(
      Object.entries(p.relationships).map(([k, rel]) => [k, { ...rel }])
    ),
    playerRelation: { ...p.playerRelation },
    playerMemory: {
      ...p.playerMemory,
      playerInterests: [...p.playerMemory.playerInterests],
      promises: [...p.playerMemory.promises],
      factsLearned: [...p.playerMemory.factsLearned],
      topicsDiscussed: [...p.playerMemory.topicsDiscussed],
    },
    memories: p.memories.map((m) => ({ ...m })),
    recentLineIds: p.recentLineIds.slice(-16),
    emotion: p.emotion,
    emotionIntensity: p.emotionIntensity,
    portrait: p.portrait ? { ...p.portrait } : undefined,
  }));

  return {
    version: CURRENT_VERSION,
    savedAtIso: new Date().toISOString(),
    simHour,
    simDay,
    npcs,
  };
}

export function saveWorldAiState(
  profiles: NpcAiProfile[],
  simHour: number,
  simDay: number
): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const payload = serializeNpcProfiles(profiles, simHour, simDay);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadWorldAiState(): PersistedWorldAiState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedWorldAiState;
    if (
      !parsed ||
      (parsed.version !== 1 && parsed.version !== CURRENT_VERSION) ||
      !Array.isArray(parsed.npcs) ||
      parsed.npcs.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearWorldAiState(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function describePersonality(
  p: {
    extraversion: number;
    sociability: number;
    energy: number;
    curiosity: number;
    kindness: number;
  },
  facets?: CharacterFacets
): string[] {
  if (!facets) {
    return [
      p.extraversion >= 0.5 ? 'Estroverso' : 'Introverso',
      p.sociability >= 0.5 ? 'Socievole' : 'Riservato',
      p.energy >= 0.5 ? 'Energico' : 'Tranquillo',
      p.curiosity >= 0.5 ? 'Curioso' : 'Indifferente',
      p.kindness >= 0.5 ? 'Gentile' : 'Scontroso',
    ];
  }

  const scored: Array<{ label: string; score: number }> = [
    { label: p.sociability >= 0.52 ? 'Socievole' : 'Introverso', score: Math.abs(p.sociability - 0.5) + 0.35 },
    { label: p.kindness >= 0.5 ? 'Gentile' : 'Scontroso', score: Math.abs(p.kindness - 0.5) + 0.38 },
    { label: 'Ironico', score: facets.irony },
    { label: 'Sarcastico', score: facets.sarcasm },
    { label: 'Timido', score: facets.shyness },
    { label: 'Curioso', score: p.curiosity * 0.9 },
    { label: 'Permaloso', score: facets.touchiness },
    { label: 'Testardo', score: facets.stubbornness },
    { label: 'Generoso', score: facets.generosity },
    { label: 'Diffidente', score: facets.suspicion },
    { label: 'Chiacchierone', score: facets.loquacity },
    { label: 'Tranquillo', score: (1 - p.energy) * 0.6 + (1 - facets.nervousness) * 0.4 },
    { label: 'Nervoso', score: facets.nervousness },
    { label: 'Orgoglioso', score: facets.pride },
    { label: 'Allegro', score: facets.cheerfulness },
    { label: 'Simpatico', score: (facets.cheerfulness + facets.irony * 0.5 + facets.gentleness * 0.5) * 0.65 },
  ];

  // Keep unique top 5 traits for authentic variety across all 200 NPCs
  scored.sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  for (const item of scored) {
    if (item.score < 0.52 && picked.length >= 3) break;
    if (!picked.includes(item.label)) {
      picked.push(item.label);
    }
    if (picked.length >= 5) break;
  }
  return picked;
}

export function getTopicLabel(topic: ConversationTopic): string {
  switch (topic) {
    case 'meteo':
      return 'Il tempo';
    case 'calcio':
      return 'Calcio';
    case 'quotidiano':
      return 'Vita quotidiana';
    case 'paese':
      return 'Avvenimenti di Riesi';
    case 'persone':
      return 'Compaesani';
    case 'esperienze':
      return 'Ricordi ed esperienze';
  }
}

export function getEmotionLabel(emotion: NpcEmotion): string {
  switch (emotion) {
    case 'felicita':
      return 'Felicità';
    case 'tristezza':
      return 'Tristezza';
    case 'rabbia':
      return 'Rabbia';
    case 'paura':
      return 'Paura';
    case 'sorpresa':
      return 'Sorpresa';
    case 'frustrazione':
      return 'Frustrazione';
    case 'calma':
    default:
      return 'Calma';
  }
}
