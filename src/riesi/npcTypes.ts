import { NpcAgeGroup, NpcGender } from './npcRig';

export type ConversationTopic =
  | 'meteo'
  | 'calcio'
  | 'quotidiano'
  | 'paese'
  | 'persone'
  | 'esperienze';

export type TimeOfDayPhase =
  | 'mattina'
  | 'mezzogiorno'
  | 'pomeriggio'
  | 'sera'
  | 'notte';

export type NpcActivity =
  | 'at_home'
  | 'commuting_out'
  | 'strolling'
  | 'going_to_plaza'
  | 'hanging_out_plaza'
  | 'seeking_friend'
  | 'chatting'
  | 'going_to_bench'
  | 'sitting_bench'
  | 'going_to_shop'
  | 'shopping'
  | 'visiting_landmark'
  | 'going_home'
  | 'talking_to_player';

export type NpcEmotion =
  | 'calma'
  | 'felicita'
  | 'tristezza'
  | 'rabbia'
  | 'paura'
  | 'sorpresa'
  | 'frustrazione';

export type LanguageMode = 'bilingual_scn' | 'scn_only' | 'it_only';

export type VehicleCategory =
  | 'utilitaria'
  | 'berlina'
  | 'suv'
  | 'compatta'
  | 'furgone'
  | 'commerciale';

export interface TrafficStats {
  activeVehicles: number;
  targetVehicles: number;
  parkedVehicles: number;
  trafficLightsCount: number;
  stoppedForLight: number;
  stoppedForVehicle: number;
  byCategory: Record<VehicleCategory, number>;
}

export type SicilianDictionaryCategory =
  | 'saluti'
  | 'meteo'
  | 'calcio'
  | 'piazza'
  | 'traffico'
  | 'lite'
  | 'scuse'
  | 'quotidiano'
  | 'proverbi'
  | 'giovani';

export interface SicilianDictionaryEntry {
  id: string;
  category: SicilianDictionaryCategory;
  sicilian: string;
  italian: string;
  register: 'neutro' | 'anziani' | 'giovani' | 'teso';
  emotionHint?: NpcEmotion;
  origin: 'standard_sicilian' | 'custom_riesi';
  notes?: string;
}

export type DialogueMood =
  | 'warm'
  | 'cheerful'
  | 'neutral'
  | 'curious'
  | 'grumpy'
  | 'disagreeing'
  | 'laughing';

export interface PersonalityTraits {
  /** 0 = Introverso, 1 = Estroverso */
  extraversion: number;
  /** 0 = Riservato, 1 = Socievole */
  sociability: number;
  /** 0 = Tranquillo, 1 = Energico */
  energy: number;
  /** 0 = Indifferente, 1 = Curioso */
  curiosity: number;
  /** 0 = Scontroso, 1 = Gentile */
  kindness: number;
}

export interface CharacterFacets {
  /** Ironico (0..1) */
  irony: number;
  /** Sarcastico (0..1) */
  sarcasm: number;
  /** Timido (0..1) */
  shyness: number;
  /** Permaloso (0..1) */
  touchiness: number;
  /** Testardo (0..1) */
  stubbornness: number;
  /** Generoso (0..1) */
  generosity: number;
  /** Diffidente (0..1) */
  suspicion: number;
  /** Chiacchierone (0..1) */
  loquacity: number;
  /** Nervoso / Impaziente (0..1) */
  nervousness: number;
  /** Orgoglioso (0..1) */
  pride: number;
  /** Allegro (0..1) */
  cheerfulness: number;
  /** Gentile / Premuroso (0..1) */
  gentleness: number;
}

export interface NpcBackstory {
  yearsInOccupation: number;
  previousOccupation?: string;
  enjoyedOccupation: boolean;
  workMemoir: string;
  neighborhood: string;
  lifeStory: string;
  townOpinion: string;
  footballStance: string;
  hobbies: string[];
}

export interface NpcPortraitAppearance {
  gender: NpcGender;
  ageGroup: NpcAgeGroup;
  hairStyle: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  facialHair: 0 | 1 | 2 | 3;
  skinHex: string;
  lipHex: string;
  irisHex: string;
  hairHex: string;
  topHex: string;
  headShape: 0 | 1;
}

export interface PlayerMemoryProfile {
  playerName?: string;
  playerOccupation?: string;
  playerInterests: string[];
  playerOrigin?: string;
  promises: string[];
  factsLearned: string[];
  topicsDiscussed: string[];
  pastDisputes: number;
  lastDisputeReason?: string;
  lastMetPhase?: TimeOfDayPhase;
}

export type ConversationBehaviorIntent = 'continue' | 'ask_question' | 'end_chat';

export interface ConversationSessionState {
  npcId: number;
  activeTopic: ConversationTopic;
  activeSubTopic?: string;
  lastEntityDiscussed?: string;
  lastQuestionAskedByNpc?: string;
  lastReplySummary?: string;
  turnCount: number;
  insistenceCount: number;
  playerAttitude: 'friendly' | 'neutral' | 'challenging' | 'rude';
}

export interface NpcHabits {
  favoritePlaceId: string;
  favoritePlaceName: string;
  favoriteTopics: ConversationTopic[];
  footballTeam: 'Palermo' | 'Catania' | 'Juventus' | 'Milan' | 'Inter' | 'Riesi';
  coffeeHabit: boolean;
  eveningWalker: boolean;
  earlyBird: boolean;
  gesticulatesOften: boolean;
  preferredPace: number;
}

export interface NpcNeeds {
  /** 0..100 (100 = soddisfatto, basso = bisogno urgente) */
  social: number;
  rest: number;
  hunger: number;
  fun: number;
  homeDuty: number;
}

export interface NpcRelationship {
  targetId: number; // -1 = Giocatore, 0..199 = NPC
  familiarity: number; // 0..100
  affinity: number; // -100..100
  interactionsCount: number;
  lastMetSimHours: number;
  avoidUntilSimHours: number;
  lastOutcome: 'positive' | 'neutral' | 'negative';
  lastTopic?: ConversationTopic;
}

export interface SocialMemoryItem {
  id: string;
  simHours: number;
  otherId: number | null; // -1 = Giocatore
  otherName?: string;
  summary: string;
  sentiment: 'positive' | 'neutral' | 'negative';
}

export interface NpcIdentity {
  id: number;
  firstName: string;
  lastName: string;
  fullName: string;
  nickname?: string;
  gender: NpcGender;
  ageGroup: NpcAgeGroup;
  age: number;
  occupation: string;
  role: 'town' | 'piazza_elder';
  elderGroupId: -1 | 0 | 1 | 2;
  elderSlotIdx: number;
  homeBuildingId: number;
  homeDoorX: number;
  homeDoorZ: number;
  homeLabel: string;
}

export interface NpcAiProfile {
  identity: NpcIdentity;
  personality: PersonalityTraits;
  facets: CharacterFacets;
  personalityLabels: string[];
  backstory: NpcBackstory;
  habits: NpcHabits;
  needs: NpcNeeds;
  activity: NpcActivity;
  activityLabel: string;
  destinationLabel: string;
  relationships: Record<number, NpcRelationship>;
  playerRelation: NpcRelationship;
  playerMemory: PlayerMemoryProfile;
  memories: SocialMemoryItem[];
  recentLineIds: string[];
  mood: DialogueMood;
  emotion: NpcEmotion;
  emotionIntensity: number; // 0..1
  emotionTimer: number; // seconds before gentle decay back to baseline
  lastDecisionSimHours: number;
  portrait?: NpcPortraitAppearance;
}

export interface WorldBenchSpot {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number; // Facing direction when seated
  occupiedByNpcId: number; // -1 if free
}

export interface WorldShopSpot {
  id: string;
  name: string;
  kind: 'BAR' | 'TABACCHI' | 'PANIFICIO' | 'FARMACIA';
  x: number; // Exterior entrance standing spot
  z: number;
  lookX: number;
  lookZ: number;
}

export interface WorldPlaceSpot {
  id: string;
  name: string;
  kind: 'piazza' | 'park' | 'church' | 'landmark' | 'civic';
  x: number;
  z: number;
  radius: number;
}

export interface WorldPlaces {
  benches: WorldBenchSpot[];
  shops: WorldShopSpot[];
  places: WorldPlaceSpot[];
  residentialDoors: Array<{ buildingId: number; x: number; z: number; label: string }>;
}

export interface AmbientSpeechEvent {
  speakerId: number;
  speakerName: string;
  listenerId: number | null;
  listenerName?: string;
  topic: ConversationTopic;
  line: string;
  mood: DialogueMood;
  emotion?: NpcEmotion;
  language?: 'scn' | 'it' | 'mixed';
  placeName: string;
  x: number;
  z: number;
  timestampMs: number;
}

export interface NearbyNpcInfo {
  id: number;
  fullName: string;
  nickname?: string;
  occupation: string;
  age: number;
  role: 'town' | 'piazza_elder';
  distance: number;
  activity: NpcActivity;
  activityLabel: string;
  destinationLabel: string;
  personalityLabels: string[];
  personality: PersonalityTraits;
  needs: NpcNeeds;
  playerRelation: NpcRelationship;
  greetingLine?: string;
  mood: DialogueMood;
  emotion: NpcEmotion;
  emotionIntensity: number;
  portrait?: NpcPortraitAppearance;
}

export interface NpcSnapshotSummary {
  id: number;
  fullName: string;
  nickname?: string;
  age: number;
  gender: NpcGender;
  occupation: string;
  role: 'town' | 'piazza_elder';
  elderGroupId: -1 | 0 | 1 | 2;
  personality: PersonalityTraits;
  facets?: CharacterFacets;
  personalityLabels: string[];
  backstory?: NpcBackstory;
  habits: NpcHabits;
  needs: NpcNeeds;
  activity: NpcActivity;
  activityLabel: string;
  destinationLabel: string;
  mood: DialogueMood;
  emotion: NpcEmotion;
  emotionIntensity: number;
  friendCount: number;
  acquaintanceCount: number;
  avoidingCount: number;
  topFriends: Array<{ id: number; name: string; affinity: number; familiarity: number }>;
  memories: SocialMemoryItem[];
  playerRelation: NpcRelationship;
  playerMemory?: PlayerMemoryProfile;
  portrait?: NpcPortraitAppearance;
  x: number;
  z: number;
}

export interface TownAiOverview {
  simHour: number;
  simDay: number;
  phase: TimeOfDayPhase;
  totalNpcs: number;
  countsByActivity: {
    walking: number;
    chatting: number;
    sitting: number;
    shopping: number;
    plazaOrLandmark: number;
    atHome: number;
    goingHome: number;
  };
  emotionCounts: Record<NpcEmotion, number>;
  eldersInPiazza: number;
}

export interface DialogueChatMessage {
  id: string;
  sender: 'player' | 'npc' | 'system';
  text: string;
  mood?: DialogueMood;
  emotion?: NpcEmotion;
  topic?: ConversationTopic;
  language?: 'scn' | 'it' | 'mixed';
  source?: 'local' | 'openai' | 'gemini';
  behaviorIntent?: ConversationBehaviorIntent;
  timestampMs: number;
}

export interface PersistedNpcRecord {
  id: number;
  identity: NpcIdentity;
  personality: PersonalityTraits;
  facets?: CharacterFacets;
  personalityLabels?: string[];
  backstory?: NpcBackstory;
  habits: NpcHabits;
  needs: NpcNeeds;
  activity: NpcActivity;
  destinationLabel: string;
  relationships: Record<number, NpcRelationship>;
  playerRelation: NpcRelationship;
  playerMemory?: PlayerMemoryProfile;
  memories: SocialMemoryItem[];
  recentLineIds: string[];
  emotion?: NpcEmotion;
  emotionIntensity?: number;
  portrait?: NpcPortraitAppearance;
}

export interface PersistedWorldAiState {
  version: number;
  savedAtIso: string;
  simHour: number;
  simDay: number;
  languageMode?: LanguageMode;
  vehicleCount?: number;
  npcs: PersistedNpcRecord[];
}
