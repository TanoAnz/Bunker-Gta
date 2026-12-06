import { NpcAgeGroup, NpcGender } from './npcRig';
import { describePersonality, getTimeOfDayPhase } from './npcPersistence';
import {
  CharacterFacets,
  ConversationTopic,
  DialogueMood,
  NpcActivity,
  NpcAiProfile,
  NpcBackstory,
  NpcEmotion,
  NpcHabits,
  NpcIdentity,
  NpcNeeds,
  NpcRelationship,
  PersistedNpcRecord,
  PersonalityTraits,
  PlayerMemoryProfile,
  SocialMemoryItem,
  WorldPlaces,
} from './npcTypes';

const MALE_FIRST_NAMES = [
  'Salvatore', 'Giuseppe', 'Calogero', 'Angelo', 'Carmelo', 'Vincenzo', 'Francesco',
  'Antonino', 'Rosario', 'Gaetano', 'Luigi', 'Pietro', 'Michele', 'Filippo',
  'Domenico', 'Matteo', 'Lorenzo', 'Emanuele', 'Sebastiano', 'Raffaele',
  'Giovanni', 'Marco', 'Andrea', 'Alessandro', 'Davide', 'Simone',
];

const FEMALE_FIRST_NAMES = [
  'Maria', 'Concetta', 'Giuseppa', 'Rosalia', 'Carmela', 'Francesca', 'Lucia',
  'Anna', 'Angela', 'Teresa', 'Rosa', 'Grazia', 'Caterina', 'Vincenza',
  'Salvina', 'Giulia', 'Chiara', 'Sara', 'Elena', 'Federica',
  'Valeria', 'Paola', 'Roberta', 'Simona', 'Alessia', 'Martina',
];

const LAST_NAMES = [
  'Lombardo', 'Russo', 'Ferraro', 'Di Dio', 'Bellomo', 'Messina', 'Marino',
  'Rizzo', 'Caruso', 'Grasso', 'Gallo', 'Esposito', 'Sardo', 'La Rosa',
  'Calabrese', 'Paterno', 'Butera', 'Calamita', 'Ficicchia', 'Sardella',
  'Giuliana', 'Montalbano', 'Terranova', 'Bonanno', 'Vella', 'Scibetta',
];

const OCCUPATIONS_YOUNG = [
  'Studente', 'Barista', 'Apprendista', 'Commesso/a', 'Sportivo/a', 'Grafico/a',
  'Aiuto panettiere', 'Cameriere/a', 'Musicista',
];

const OCCUPATIONS_ADULT = [
  'Commerciante', 'Artigiano', 'Coltivatore', 'Impiegato Comunale', 'Insegnante',
  'Panettiere', 'Farmacista', 'Edile', 'Casalinga', 'Meccanico', 'Tabaccaio',
];

const OCCUPATIONS_ELDER = [
  'Pensionato', 'Ex Minatore di Trabia', 'Ex Agricoltore', 'Ex Muratore',
  'Ex Sarto/a', 'Ex Maestro', 'Pensionata', 'Custode in pensione',
];

const TEAMS: NpcHabits['footballTeam'][] = [
  'Palermo', 'Catania', 'Juventus', 'Milan', 'Inter', 'Riesi',
];

const ALL_TOPICS: ConversationTopic[] = [
  'meteo', 'calcio', 'quotidiano', 'paese', 'persone', 'esperienze',
];

const ELDER_PRESETS: Array<{
  nickname: string;
  firstName: string;
  lastName: string;
  occupation: string;
  personality: PersonalityTraits;
  team: NpcHabits['footballTeam'];
  topics: ConversationTopic[];
}> = [
  // Group 0: Sagrato Chiesa Madre
  {
    nickname: 'Don Totò',
    firstName: 'Salvatore',
    lastName: 'Bellomo',
    occupation: 'Ex Minatore di Trabia',
    personality: { extraversion: 0.9, sociability: 0.88, energy: 0.78, curiosity: 0.72, kindness: 0.62 },
    team: 'Palermo',
    topics: ['calcio', 'esperienze', 'paese'],
  },
  {
    nickname: 'Zu Pippo',
    firstName: 'Giuseppe',
    lastName: 'Lombardo',
    occupation: 'Ex Maestro',
    personality: { extraversion: 0.48, sociability: 0.74, energy: 0.34, curiosity: 0.85, kindness: 0.9 },
    team: 'Juventus',
    topics: ['paese', 'esperienze', 'meteo'],
  },
  {
    nickname: 'Mastru Carmelo',
    firstName: 'Carmelo',
    lastName: 'Ficicchia',
    occupation: 'Ex Muratore',
    personality: { extraversion: 0.56, sociability: 0.42, energy: 0.64, curiosity: 0.46, kindness: 0.28 },
    team: 'Catania',
    topics: ['calcio', 'quotidiano', 'paese'],
  },
  {
    nickname: 'Signor Angelo',
    firstName: 'Angelo',
    lastName: 'Terranova',
    occupation: 'Pensionato',
    personality: { extraversion: 0.84, sociability: 0.92, energy: 0.7, curiosity: 0.65, kindness: 0.86 },
    team: 'Milan',
    topics: ['persone', 'esperienze', 'calcio'],
  },
  {
    nickname: 'Donna Concetta',
    firstName: 'Concetta',
    lastName: 'Di Dio',
    occupation: 'Ex Sarta',
    personality: { extraversion: 0.76, sociability: 0.86, energy: 0.55, curiosity: 0.94, kindness: 0.82 },
    team: 'Riesi',
    topics: ['persone', 'paese', 'quotidiano'],
  },
  // Group 1: Piazza Garibaldi Sud-Est
  {
    nickname: 'Don Calogero',
    firstName: 'Calogero',
    lastName: 'Paterno',
    occupation: 'Ex Agricoltore',
    personality: { extraversion: 0.62, sociability: 0.75, energy: 0.45, curiosity: 0.6, kindness: 0.78 },
    team: 'Palermo',
    topics: ['meteo', 'esperienze', 'quotidiano'],
  },
  {
    nickname: 'Zu Ciccio',
    firstName: 'Francesco',
    lastName: 'Sardo',
    occupation: 'Pensionato',
    personality: { extraversion: 0.88, sociability: 0.82, energy: 0.72, curiosity: 0.7, kindness: 0.48 },
    team: 'Inter',
    topics: ['calcio', 'paese', 'persone'],
  },
  {
    nickname: 'Mastru Lillo',
    firstName: 'Luigi',
    lastName: 'Calamita',
    occupation: 'Ex Falegname',
    personality: { extraversion: 0.34, sociability: 0.52, energy: 0.3, curiosity: 0.58, kindness: 0.8 },
    team: 'Juventus',
    topics: ['esperienze', 'meteo', 'paese'],
  },
  {
    nickname: 'Don Vincenzo',
    firstName: 'Vincenzo',
    lastName: 'Butera',
    occupation: 'Ex Commerciante',
    personality: { extraversion: 0.71, sociability: 0.68, energy: 0.6, curiosity: 0.82, kindness: 0.42 },
    team: 'Catania',
    topics: ['paese', 'calcio', 'quotidiano'],
  },
  {
    nickname: 'Signora Maria',
    firstName: 'Maria',
    lastName: 'La Rosa',
    occupation: 'Pensionata',
    personality: { extraversion: 0.54, sociability: 0.79, energy: 0.46, curiosity: 0.75, kindness: 0.92 },
    team: 'Riesi',
    topics: ['persone', 'quotidiano', 'meteo'],
  },
  // Group 2: Piazza Garibaldi Nord-Est
  {
    nickname: 'Zu Rosario',
    firstName: 'Rosario',
    lastName: 'Scibetta',
    occupation: 'Ex Minatore di Trabia',
    personality: { extraversion: 0.68, sociability: 0.7, energy: 0.52, curiosity: 0.62, kindness: 0.74 },
    team: 'Palermo',
    topics: ['esperienze', 'paese', 'meteo'],
  },
  {
    nickname: 'Don Gaetano',
    firstName: 'Gaetano',
    lastName: 'Giuliana',
    occupation: 'Ex Impiegato',
    personality: { extraversion: 0.44, sociability: 0.46, energy: 0.38, curiosity: 0.76, kindness: 0.35 },
    team: 'Inter',
    topics: ['paese', 'calcio', 'quotidiano'],
  },
  {
    nickname: 'Signor Michele',
    firstName: 'Michele',
    lastName: 'Vella',
    occupation: 'Pensionato',
    personality: { extraversion: 0.82, sociability: 0.9, energy: 0.66, curiosity: 0.68, kindness: 0.85 },
    team: 'Milan',
    topics: ['calcio', 'persone', 'esperienze'],
  },
  {
    nickname: 'Zu Pietro',
    firstName: 'Pietro',
    lastName: 'Bonanno',
    occupation: 'Ex Agricoltore',
    personality: { extraversion: 0.3, sociability: 0.55, energy: 0.32, curiosity: 0.42, kindness: 0.76 },
    team: 'Riesi',
    topics: ['meteo', 'esperienze', 'quotidiano'],
  },
  {
    nickname: 'Donna Rosalia',
    firstName: 'Rosalia',
    lastName: 'Montalbano',
    occupation: 'Pensionata',
    personality: { extraversion: 0.72, sociability: 0.84, energy: 0.58, curiosity: 0.88, kindness: 0.78 },
    team: 'Palermo',
    topics: ['persone', 'paese', 'esperienze'],
  },
];

export function getActivityLabel(activity: NpcActivity): string {
  switch (activity) {
    case 'at_home':
      return 'A casa';
    case 'commuting_out':
      return 'Esce di casa';
    case 'strolling':
      return 'Passeggia per il paese';
    case 'going_to_plaza':
      return 'Va verso la piazza';
    case 'hanging_out_plaza':
      return 'In piazza con i compaesani';
    case 'seeking_friend':
      return 'Va a incontrare un amico';
    case 'chatting':
      return 'Conversa';
    case 'going_to_bench':
      return 'Va verso una panchina';
    case 'sitting_bench':
      return 'Riposa su una panchina';
    case 'going_to_shop':
      return 'Va a fare acquisti';
    case 'shopping':
      return 'Davanti al negozio';
    case 'visiting_landmark':
      return 'Visita un luogo del paese';
    case 'going_home':
      return 'Torna a casa';
    case 'talking_to_player':
      return 'Parla con te';
  }
}

function seededUnit(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

const HOBBY_POOL = [
  'passeggiate al tramonto',
  'calcio e partite alla radio',
  'caffè al bar del Corso',
  'storia e tradizioni di Riesi',
  'orto e mandorleti',
  'cucina tradizionale siciliana',
  'chiacchiere in Piazza Garibaldi',
  'musica e feste di paese',
  'giardinaggio e piante',
];

const TOWN_OPINION_POSITIVE = [
  'Riesi è un paese tranquillo dove ci si conosce ancora tutti per nome.',
  'La sera Piazza Garibaldi davanti alla Chiesa Madre ha un fascino che non stanca mai.',
  'Dal Belvedere verso le colline di Trabia si respira un’aria che rimette al mondo.',
  'Qui la gente è schietta: se ti vuole bene te lo dimostra subito.',
];

const TOWN_OPINION_CRITICAL = [
  'Peccato che tanti giovani debbano partire per lavorare fuori, ma le radici restano qui.',
  'Sul Corso la mattina passano troppe auto, ci vorrebbe più calma.',
  'Il paese avrebbe bisogno di più iniziative per i ragazzi, ma resta sempre casa nostra.',
  'Tra buche e fretta la gente corre troppo, invece bisognerebbe fermarsi di più in piazza.',
];

function generateCharacterFacets(
  id: number,
  p: PersonalityTraits,
  ageGroup: NpcAgeGroup,
  role: 'town' | 'piazza_elder',
  elderSlotIdx: number
): CharacterFacets {
  const f1 = seededUnit(id * 131 + 3);
  const f2 = seededUnit(id * 149 + 7);
  const f3 = seededUnit(id * 167 + 11);
  const f4 = seededUnit(id * 181 + 17);
  const f5 = seededUnit(id * 197 + 23);
  const f6 = seededUnit(id * 211 + 29);

  // Give Piazza Chiesa Madre elders strongly distinct archetypes
  if (role === 'piazza_elder') {
    if (elderSlotIdx === 2 || id === 2 || id === 11) {
      // Mastru Carmelo / Don Gaetano: scontroso, testardo, permaloso, sarcastico
      return {
        irony: 0.45 + f1 * 0.25,
        sarcasm: 0.68 + f2 * 0.25,
        shyness: 0.12 + f3 * 0.15,
        touchiness: 0.72 + f4 * 0.22,
        stubbornness: 0.78 + f5 * 0.18,
        generosity: 0.32 + f6 * 0.22,
        suspicion: 0.66 + f1 * 0.24,
        loquacity: 0.36 + f2 * 0.25,
        nervousness: 0.62 + f3 * 0.26,
        pride: 0.76 + f4 * 0.18,
        cheerfulness: 0.22 + f5 * 0.2,
        gentleness: 0.24 + f6 * 0.18,
      };
    }
    if (elderSlotIdx === 0) {
      // Don Totò / Don Calogero / Zu Rosario: socievole, ironico, simpatico, chiacchierone
      return {
        irony: 0.72 + f1 * 0.22,
        sarcasm: 0.35 + f2 * 0.22,
        shyness: 0.08 + f3 * 0.12,
        touchiness: 0.24 + f4 * 0.2,
        stubbornness: 0.48 + f5 * 0.22,
        generosity: 0.72 + f6 * 0.2,
        suspicion: 0.18 + f1 * 0.18,
        loquacity: 0.78 + f2 * 0.18,
        nervousness: 0.18 + f3 * 0.16,
        pride: 0.56 + f4 * 0.2,
        cheerfulness: 0.74 + f5 * 0.2,
        gentleness: 0.68 + f6 * 0.22,
      };
    }
  }

  return {
    irony: clamp(0.18 + f1 * 0.65 + (p.curiosity - 0.5) * 0.2, 0.05, 0.96),
    sarcasm: clamp(0.12 + f2 * 0.55 + (1 - p.kindness) * 0.32, 0.05, 0.95),
    shyness: clamp(0.1 + (1 - p.extraversion) * 0.65 + f3 * 0.24, 0.04, 0.94),
    touchiness: clamp(0.14 + (1 - p.kindness) * 0.45 + f4 * 0.38, 0.06, 0.95),
    stubbornness: clamp(0.2 + f5 * 0.55 + (ageGroup === 'elder' ? 0.15 : 0), 0.08, 0.95),
    generosity: clamp(0.2 + p.kindness * 0.58 + f6 * 0.22, 0.08, 0.96),
    suspicion: clamp(0.12 + (1 - p.sociability) * 0.48 + f1 * 0.32, 0.05, 0.94),
    loquacity: clamp(0.15 + p.extraversion * 0.52 + p.sociability * 0.25 + f2 * 0.18, 0.06, 0.96),
    nervousness: clamp(0.1 + (1 - p.kindness) * 0.42 + p.energy * 0.22 + f3 * 0.28, 0.05, 0.95),
    pride: clamp(0.22 + f4 * 0.54 + (1 - p.kindness) * 0.18, 0.08, 0.95),
    cheerfulness: clamp(0.16 + p.kindness * 0.45 + p.extraversion * 0.25 + f5 * 0.22, 0.08, 0.96),
    gentleness: clamp(0.12 + p.kindness * 0.68 + f6 * 0.18, 0.08, 0.96),
  };
}

function generateBackstory(
  id: number,
  age: number,
  ageGroup: NpcAgeGroup,
  gender: NpcGender,
  occupation: string,
  favPlaceName: string,
  footballTeam: NpcHabits['footballTeam'],
  p: PersonalityTraits,
  facets: CharacterFacets
): NpcBackstory {
  const b1 = seededUnit(id * 223 + 5);
  const b2 = seededUnit(id * 239 + 9);
  const b3 = seededUnit(id * 251 + 13);

  const isRetired =
    ageGroup === 'elder' ||
    occupation.toLowerCase().includes('pension') ||
    occupation.toLowerCase().startsWith('ex ');

  let previousOccupation: string | undefined;
  let workMemoir: string;
  const yearsInOccupation = isRetired
    ? 3 + Math.floor(b1 * 18)
    : Math.max(1, Math.min(age - 18, 2 + Math.floor(b1 * 24)));
  const enjoyedOccupation = b2 > 0.26;

  if (isRetired) {
    const pastPool =
      gender === 'male'
        ? ['muratore', 'agricoltore nelle campagne di Riesi', 'falegname', 'impiegato comunale', 'meccanico']
        : ['sarta', 'commerciante', 'maestra elementare', 'casalinga', 'ricamatrice'];
    if (occupation.toLowerCase().includes('minatore')) {
      previousOccupation = 'minatore alla Trabia Tallarita';
      workMemoir = enjoyedOccupation
        ? 'Era un lavoro duro sottoterra, ma i compagni di squadra erano come fratelli.'
        : 'Era una fatica dura in miniera, però ci dava il pane onesto ogni giorno.';
    } else if (occupation.toLowerCase().includes('agricoltore')) {
      previousOccupation = 'agricoltore tra uliveti e mandorleti';
      workMemoir = enjoyedOccupation
        ? 'Mi alzavo all’alba tra gli ulivi e non lo cambiavo con nessun ufficio.'
        : 'Sotto il sole di luglio la schiena pesava, ma la terra non tradisce chi lavora.';
    } else if (occupation.toLowerCase().includes('muratore')) {
      previousOccupation = 'muratore';
      workMemoir = enjoyedOccupation
        ? 'Ho tirato su mezzo paese con le mie mani, pietra dopo pietra.'
        : 'Mestiere pesante sui ponteggi, ma almeno si vedeva subito il frutto del lavoro.';
    } else if (occupation.toLowerCase().includes('maestro')) {
      previousOccupation = 'maestro elementare';
      workMemoir = enjoyedOccupation
        ? 'Insegnare ai ragazzi di Riesi è stata la soddisfazione più grande della mia vita.'
        : 'Quaranta bambini in classe ti fanno perdere la voce, ma ti riempiono il cuore.';
    } else if (occupation.toLowerCase().includes('sart')) {
      previousOccupation = 'sarta';
      workMemoir = enjoyedOccupation
        ? 'Cucivo abiti per tutte le feste e i matrimoni del paese.'
        : 'Ore chine sulla macchina da cucire, ma ogni cliente usciva contenta.';
    } else {
      previousOccupation = pastPool[Math.floor(b3 * pastPool.length) % pastPool.length];
      workMemoir = enjoyedOccupation
        ? `Ho fatto il mestiere di ${previousOccupation} con passione e testa alta.`
        : `Non è stato sempre facile fare ${previousOccupation}, ma mi ha temprato il carattere.`;
    }
  } else {
    workMemoir = enjoyedOccupation
      ? `Faccio ${occupation.toLowerCase()} da ${yearsInOccupation} anni e mi dà soddisfazione stare in mezzo alla gente.`
      : `Faccio ${occupation.toLowerCase()} da ${yearsInOccupation} anni: certe giornate stancano, ma si va avanti.`;
  }

  const neighborhood = favPlaceName.includes('Corso')
    ? 'zona Corso Vittorio Emanuele'
    : favPlaceName.includes('Villa')
    ? 'zona Villa Comunale'
    : favPlaceName.includes('Crocifisso')
    ? 'zona SS. Crocifisso'
    : favPlaceName.includes('Roma')
    ? 'zona Via Roma'
    : favPlaceName.includes('Belvedere')
    ? 'zona Belvedere'
    : 'zona Piazza Garibaldi';

  const lifeStory = isRetired
    ? `Vivo a Riesi da tutta la vita nella ${neighborhood}; dopo ${yearsInOccupation} anni di pensione passo le giornate tra piazza e famiglia.`
    : ageGroup === 'young'
    ? `Sono cresciuto nella ${neighborhood} e cerco di costruirmi il futuro restando legato al paese.`
    : `Abito nella ${neighborhood} e conosco bene ritmi, botteghe e facce del centro storico.`;

  const townOpinion =
    p.kindness >= 0.45
      ? TOWN_OPINION_POSITIVE[Math.floor(b1 * TOWN_OPINION_POSITIVE.length) % TOWN_OPINION_POSITIVE.length]
      : TOWN_OPINION_CRITICAL[Math.floor(b2 * TOWN_OPINION_CRITICAL.length) % TOWN_OPINION_CRITICAL.length];

  const footballStance =
    facets.sarcasm >= 0.62
      ? `Seguo il ${footballTeam}, anche se certe domeniche fanno venire il mal di pancia a tutto il bar.`
      : `Tifo ${footballTeam} da sempre e non mi perdo una partita quando posso.`;

  const hA = HOBBY_POOL[Math.floor(b1 * HOBBY_POOL.length) % HOBBY_POOL.length];
  const hB = HOBBY_POOL[Math.floor((b2 * 0.7 + 0.25) * HOBBY_POOL.length) % HOBBY_POOL.length];
  const hobbies = hA === hB ? [hA, 'passeggiate in centro'] : [hA, hB];

  return {
    yearsInOccupation,
    previousOccupation,
    enjoyedOccupation,
    workMemoir,
    neighborhood,
    lifeStory,
    townOpinion,
    footballStance,
    hobbies,
  };
}

export function createInitialNpcProfile(
  id: number,
  gender: NpcGender,
  ageGroup: NpcAgeGroup,
  role: 'town' | 'piazza_elder',
  elderGroupId: -1 | 0 | 1 | 2,
  elderSlotIdx: number,
  places: WorldPlaces,
  fallbackHome: { x: number; z: number }
): NpcAiProfile {
  const r1 = seededUnit(id * 17 + 1);
  const r2 = seededUnit(id * 29 + 3);
  const r3 = seededUnit(id * 43 + 7);
  const r4 = seededUnit(id * 61 + 11);
  const r5 = seededUnit(id * 79 + 13);

  const doors = places.residentialDoors;
  const homeDoor =
    doors.length > 0
      ? doors[Math.floor(seededUnit(id * 97 + 5) * doors.length) % doors.length]
      : { buildingId: id, x: fallbackHome.x, z: fallbackHome.z, label: `Casa n.${(id % 40) + 1}` };

  const elderPreset =
    role === 'piazza_elder' && elderGroupId >= 0
      ? ELDER_PRESETS[elderGroupId * 5 + elderSlotIdx]
      : undefined;

  const firstNames = gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES;
  const firstName = elderPreset
    ? elderPreset.firstName
    : firstNames[Math.floor(r1 * firstNames.length) % firstNames.length];
  const lastName = elderPreset
    ? elderPreset.lastName
    : LAST_NAMES[Math.floor(r2 * LAST_NAMES.length) % LAST_NAMES.length];

  const age =
    ageGroup === 'young'
      ? 18 + Math.floor(r3 * 16)
      : ageGroup === 'adult'
      ? 34 + Math.floor(r3 * 28)
      : 65 + Math.floor(r3 * 18);

  const occPool =
    ageGroup === 'young'
      ? OCCUPATIONS_YOUNG
      : ageGroup === 'adult'
      ? OCCUPATIONS_ADULT
      : OCCUPATIONS_ELDER;
  const occupation = elderPreset
    ? elderPreset.occupation
    : occPool[Math.floor(r4 * occPool.length) % occPool.length];

  const personality: PersonalityTraits = elderPreset
    ? { ...elderPreset.personality }
    : {
        extraversion: clamp(0.15 + r1 * 0.78, 0.05, 0.95),
        sociability: clamp(0.15 + r2 * 0.78, 0.05, 0.95),
        energy: clamp(
          ageGroup === 'elder' ? 0.15 + r3 * 0.5 : ageGroup === 'young' ? 0.4 + r3 * 0.55 : 0.25 + r3 * 0.65,
          0.08,
          0.95
        ),
        curiosity: clamp(0.15 + r4 * 0.78, 0.05, 0.95),
        kindness: clamp(0.18 + r5 * 0.78, 0.08, 0.96),
      };

  const facets = generateCharacterFacets(id, personality, ageGroup, role, elderSlotIdx);

  const favPlace =
    places.places.length > 0
      ? places.places[Math.floor(seededUnit(id * 113 + 19) * places.places.length) % places.places.length]
      : { id: 'piazza-garibaldi', name: 'Piazza Garibaldi', kind: 'piazza' as const, x: 0, z: 0, radius: 18 };

  const topicA = ALL_TOPICS[Math.floor(r1 * ALL_TOPICS.length) % ALL_TOPICS.length];
  const topicB = ALL_TOPICS[Math.floor(r4 * ALL_TOPICS.length) % ALL_TOPICS.length];
  const favoriteTopics: ConversationTopic[] = elderPreset
    ? [...elderPreset.topics]
    : topicA === topicB
    ? [topicA, 'paese']
    : [topicA, topicB];

  const footballTeam = elderPreset
    ? elderPreset.team
    : TEAMS[Math.floor(r2 * TEAMS.length) % TEAMS.length];

  const habits: NpcHabits = {
    favoritePlaceId: favPlace.id,
    favoritePlaceName: favPlace.name,
    favoriteTopics,
    footballTeam,
    coffeeHabit: r3 > 0.38,
    eveningWalker: personality.extraversion > 0.45 || r4 > 0.55,
    earlyBird: ageGroup === 'elder' || r5 > 0.45,
    gesticulatesOften: personality.extraversion > 0.52 || personality.energy > 0.62,
    preferredPace: 0.88 + personality.energy * 0.28,
  };

  const backstory = generateBackstory(
    id,
    age,
    ageGroup,
    gender,
    occupation,
    favPlace.name,
    footballTeam,
    personality,
    facets
  );

  const identity: NpcIdentity = {
    id,
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`,
    nickname: elderPreset?.nickname,
    gender,
    ageGroup,
    age,
    occupation,
    role,
    elderGroupId,
    elderSlotIdx,
    homeBuildingId: homeDoor.buildingId,
    homeDoorX: homeDoor.x,
    homeDoorZ: homeDoor.z,
    homeLabel: homeDoor.label,
  };

  const needs: NpcNeeds = {
    social: 52 + r1 * 36,
    rest: 58 + r2 * 34,
    hunger: 55 + r3 * 36,
    fun: 50 + r4 * 38,
    homeDuty: 70,
  };

  const playerMemory: PlayerMemoryProfile = {
    playerInterests: [],
    promises: [],
    factsLearned: [],
    topicsDiscussed: [],
    pastDisputes: 0,
  };

  const activity: NpcActivity = role === 'piazza_elder' ? 'hanging_out_plaza' : 'strolling';

  return {
    identity,
    personality,
    facets,
    personalityLabels: describePersonality(personality, facets),
    backstory,
    habits,
    needs,
    activity,
    activityLabel: getActivityLabel(activity),
    destinationLabel: role === 'piazza_elder' ? 'Piazza Garibaldi / Sagrato' : favPlace.name,
    relationships: {},
    playerRelation: {
      targetId: -1,
      familiarity: 0,
      affinity: Math.round((personality.kindness - 0.35) * 20),
      interactionsCount: 0,
      lastMetSimHours: 0,
      avoidUntilSimHours: -1,
      lastOutcome: 'neutral',
    },
    playerMemory,
    memories: [],
    recentLineIds: [],
    mood: personality.kindness >= 0.5 ? 'warm' : 'neutral',
    emotion: personality.kindness >= 0.72 && personality.extraversion >= 0.6 ? 'felicita' : 'calma',
    emotionIntensity: personality.kindness >= 0.72 ? 0.35 : 0.15,
    emotionTimer: 0,
    lastDecisionSimHours: -1,
  };
}

export function seedInitialSocialGraph(profiles: NpcAiProfile[]): void {
  // 1. Elder group members already know each other well (some close friends, some friendly rivalries)
  const elders = profiles.filter((p) => p.identity.role === 'piazza_elder');
  for (const a of elders) {
    for (const b of elders) {
      if (a.identity.id === b.identity.id) continue;
      const sameGroup = a.identity.elderGroupId === b.identity.elderGroupId;
      const teamClash =
        a.habits.footballTeam !== b.habits.footballTeam &&
        ((a.habits.footballTeam === 'Palermo' && b.habits.footballTeam === 'Catania') ||
          (a.habits.footballTeam === 'Catania' && b.habits.footballTeam === 'Palermo'));

      const familiarity = sameGroup ? 76 + seededUnit(a.identity.id + b.identity.id) * 20 : 42 + seededUnit(a.identity.id * 3 + b.identity.id) * 28;
      let affinity = sameGroup ? 38 + (a.personality.kindness + b.personality.kindness) * 20 : 18 + (a.personality.kindness - 0.3) * 25;
      if (teamClash) affinity -= 18;

      a.relationships[b.identity.id] = {
        targetId: b.identity.id,
        familiarity: Math.round(familiarity),
        affinity: Math.round(clamp(affinity, -40, 95)),
        interactionsCount: sameGroup ? 14 : 4,
        lastMetSimHours: 9.5,
        avoidUntilSimHours: -1,
        lastOutcome: teamClash ? 'neutral' : 'positive',
      };
    }
  }

  // 2. Town NPCs have 3-5 local acquaintances/friends
  for (let i = 0; i < profiles.length; i++) {
    const a = profiles[i];
    if (a.identity.role === 'piazza_elder') continue;
    const links = 3 + (i % 3);
    for (let k = 1; k <= links; k++) {
      const targetId = (i + k * 19) % profiles.length;
      if (targetId === i || a.relationships[targetId]) continue;
      const b = profiles[targetId];
      const compat = 1 - Math.abs(a.personality.kindness - b.personality.kindness);
      const isFriend = k === 1 || compat > 0.68;
      a.relationships[targetId] = {
        targetId,
        familiarity: isFriend ? 52 + (i % 25) : 24 + (i % 20),
        affinity: isFriend ? 32 + Math.round(compat * 25) : 10,
        interactionsCount: isFriend ? 6 : 2,
        lastMetSimHours: 8,
        avoidUntilSimHours: -1,
        lastOutcome: 'positive',
      };
      if (!b.relationships[i]) {
        b.relationships[i] = {
          targetId: i,
          familiarity: a.relationships[targetId].familiarity,
          affinity: a.relationships[targetId].affinity,
          interactionsCount: a.relationships[targetId].interactionsCount,
          lastMetSimHours: 8,
          avoidUntilSimHours: -1,
          lastOutcome: 'positive',
        };
      }
    }
  }
}

export function hydrateProfileFromPersistence(
  base: NpcAiProfile,
  saved: PersistedNpcRecord
): void {
  base.identity = { ...base.identity, ...saved.identity };
  base.personality = { ...saved.personality };
  if (saved.facets) {
    base.facets = { ...saved.facets };
  }
  base.personalityLabels =
    Array.isArray(saved.personalityLabels) && saved.personalityLabels.length > 0
      ? [...saved.personalityLabels]
      : describePersonality(base.personality, base.facets);
  if (saved.backstory) {
    base.backstory = {
      ...base.backstory,
      ...saved.backstory,
      hobbies: Array.isArray(saved.backstory.hobbies) ? [...saved.backstory.hobbies] : base.backstory.hobbies,
    };
  }
  base.habits = { ...saved.habits, favoriteTopics: [...saved.habits.favoriteTopics] };
  base.needs = { ...saved.needs };
  base.activity = saved.activity === 'talking_to_player' ? 'strolling' : saved.activity;
  base.activityLabel = getActivityLabel(base.activity);
  base.destinationLabel = saved.destinationLabel || base.destinationLabel;
  base.relationships = { ...saved.relationships };
  base.playerRelation = { ...saved.playerRelation };
  if (saved.playerMemory) {
    base.playerMemory = {
      ...base.playerMemory,
      ...saved.playerMemory,
      playerInterests: Array.isArray(saved.playerMemory.playerInterests)
        ? [...saved.playerMemory.playerInterests]
        : [],
      promises: Array.isArray(saved.playerMemory.promises) ? [...saved.playerMemory.promises] : [],
      factsLearned: Array.isArray(saved.playerMemory.factsLearned)
        ? [...saved.playerMemory.factsLearned]
        : [],
      topicsDiscussed: Array.isArray(saved.playerMemory.topicsDiscussed)
        ? [...saved.playerMemory.topicsDiscussed]
        : [],
    };
  }
  base.memories = Array.isArray(saved.memories) ? saved.memories.slice(-14) : [];
  base.recentLineIds = Array.isArray(saved.recentLineIds) ? saved.recentLineIds.slice(-16) : [];
  if (saved.portrait) {
    base.portrait = { ...saved.portrait };
  }
  if (saved.emotion) {
    base.emotion = saved.emotion;
    base.emotionIntensity = typeof saved.emotionIntensity === 'number' ? saved.emotionIntensity : 0.35;
    base.mood = emotionToMood(base.emotion, base.personality);
  }
}

export interface PlayerMemoryPatch {
  playerName?: string;
  playerOccupation?: string;
  addInterest?: string;
  playerOrigin?: string;
  addPromise?: string;
  addFact?: string;
  addTopicDiscussed?: string;
  disputeReason?: string;
  resolvedDispute?: boolean;
  simHours?: number;
}

export function recordPlayerMemoryUpdate(
  npc: NpcAiProfile,
  patch: PlayerMemoryPatch
): void {
  const pm = npc.playerMemory;
  if (patch.playerName && patch.playerName.trim()) {
    const clean = patch.playerName.trim().slice(0, 32);
    if (pm.playerName !== clean) {
      pm.playerName = clean;
      const fact = `Si chiama ${clean}`;
      if (!pm.factsLearned.includes(fact)) pm.factsLearned.push(fact);
    }
  }
  if (patch.playerOccupation && patch.playerOccupation.trim()) {
    const clean = patch.playerOccupation.trim().slice(0, 40);
    pm.playerOccupation = clean;
    const fact = `Fa ${clean}`;
    if (!pm.factsLearned.includes(fact)) pm.factsLearned.push(fact);
  }
  if (patch.addInterest && patch.addInterest.trim()) {
    const clean = patch.addInterest.trim().toLowerCase().slice(0, 32);
    if (!pm.playerInterests.includes(clean)) {
      pm.playerInterests.push(clean);
      if (pm.playerInterests.length > 6) pm.playerInterests.shift();
      const fact = `Gli piace ${clean}`;
      if (!pm.factsLearned.includes(fact)) pm.factsLearned.push(fact);
    }
  }
  if (patch.playerOrigin && patch.playerOrigin.trim()) {
    const clean = patch.playerOrigin.trim().slice(0, 36);
    pm.playerOrigin = clean;
    const fact = `Viene da ${clean}`;
    if (!pm.factsLearned.includes(fact)) pm.factsLearned.push(fact);
  }
  if (patch.addPromise && patch.addPromise.trim()) {
    const clean = patch.addPromise.trim().slice(0, 60);
    if (!pm.promises.includes(clean)) {
      pm.promises.push(clean);
      if (pm.promises.length > 4) pm.promises.shift();
    }
  }
  if (patch.addFact && patch.addFact.trim()) {
    const clean = patch.addFact.trim().slice(0, 72);
    if (!pm.factsLearned.includes(clean)) {
      pm.factsLearned.push(clean);
      if (pm.factsLearned.length > 10) pm.factsLearned.shift();
    }
  }
  if (patch.addTopicDiscussed && patch.addTopicDiscussed.trim()) {
    const clean = patch.addTopicDiscussed.trim().slice(0, 32);
    if (!pm.topicsDiscussed.includes(clean)) {
      pm.topicsDiscussed.push(clean);
      if (pm.topicsDiscussed.length > 10) pm.topicsDiscussed.shift();
    }
  }
  if (patch.disputeReason) {
    pm.pastDisputes += 1;
    pm.lastDisputeReason = patch.disputeReason.slice(0, 60);
  }
  if (patch.resolvedDispute) {
    pm.lastDisputeReason = undefined;
  }
  if (typeof patch.simHours === 'number') {
    pm.lastMetPhase = getTimeOfDayPhase(patch.simHours);
  }
}

export function emotionToMood(emotion: NpcEmotion, p: PersonalityTraits): DialogueMood {
  switch (emotion) {
    case 'felicita':
      return 'cheerful';
    case 'rabbia':
      return 'grumpy';
    case 'frustrazione':
      return 'disagreeing';
    case 'paura':
    case 'sorpresa':
      return 'curious';
    case 'tristezza':
      return 'neutral';
    case 'calma':
    default:
      return p.kindness >= 0.5 ? 'warm' : 'neutral';
  }
}

export function triggerNpcEmotion(
  profile: NpcAiProfile,
  emotion: NpcEmotion,
  intensity: number,
  durationSeconds = 12
): void {
  profile.emotion = emotion;
  profile.emotionIntensity = clamp(intensity, 0.1, 1.0);
  profile.emotionTimer = durationSeconds;
  profile.mood = emotionToMood(emotion, profile.personality);
}

export function updateNpcEmotion(profile: NpcAiProfile, dtSeconds: number): void {
  if (profile.emotionTimer > 0) {
    profile.emotionTimer = Math.max(0, profile.emotionTimer - dtSeconds);
    if (profile.emotionTimer <= 0 && profile.emotion !== 'calma') {
      // Gentle transition back toward calm/baseline without abrupt snap
      if (profile.emotion === 'rabbia') {
        profile.emotion = 'frustrazione';
        profile.emotionIntensity = 0.42;
        profile.emotionTimer = 7.5;
      } else if (profile.emotion === 'paura' || profile.emotion === 'sorpresa') {
        profile.emotion = 'calma';
        profile.emotionIntensity = 0.2;
      } else {
        profile.emotion =
          profile.needs.social > 65 && profile.personality.kindness > 0.65 ? 'felicita' : 'calma';
        profile.emotionIntensity = profile.emotion === 'felicita' ? 0.32 : 0.15;
      }
      profile.mood = emotionToMood(profile.emotion, profile.personality);
    }
    return;
  }

  // Baseline gentle shifts driven by needs (only mild, majority remain calm)
  if (profile.emotion === 'calma') {
    if (profile.needs.rest < 22 || profile.needs.hunger < 22) {
      profile.emotion = 'frustrazione';
      profile.emotionIntensity = 0.34;
      profile.emotionTimer = 9;
      profile.mood = emotionToMood(profile.emotion, profile.personality);
    } else if (
      profile.needs.social > 78 &&
      profile.personality.kindness > 0.68 &&
      profile.activity === 'chatting'
    ) {
      profile.emotion = 'felicita';
      profile.emotionIntensity = 0.42;
      profile.emotionTimer = 8;
      profile.mood = emotionToMood(profile.emotion, profile.personality);
    }
  }
}

export function updateNpcNeeds(
  profile: NpcAiProfile,
  dtSeconds: number,
  simHour: number
): void {
  const n = profile.needs;
  const p = profile.personality;
  const phase = getTimeOfDayPhase(simHour);
  const scale = dtSeconds * 0.45; // Smooth real-time progression

  // Social need drops faster for extroverts, rises when chatting or in plaza group
  const socialDrain = (0.35 + p.extraversion * 0.55) * scale;
  if (
    profile.activity === 'chatting' ||
    profile.activity === 'hanging_out_plaza' ||
    profile.activity === 'talking_to_player'
  ) {
    n.social = clamp(n.social + 3.2 * scale, 0, 100);
    n.fun = clamp(n.fun + 1.8 * scale, 0, 100);
  } else {
    n.social = clamp(n.social - socialDrain, 0, 100);
  }

  // Rest rises on benches or at home, drops while walking
  if (profile.activity === 'sitting_bench') {
    n.rest = clamp(n.rest + 4.4 * scale, 0, 100);
    n.fun = clamp(n.fun + 0.8 * scale, 0, 100);
  } else if (profile.activity === 'at_home') {
    n.rest = clamp(n.rest + 5.2 * scale, 0, 100);
    n.hunger = clamp(n.hunger + 3.8 * scale, 0, 100);
  } else {
    const tireRate = (0.45 + (1 - p.energy) * 0.45) * scale;
    n.rest = clamp(n.rest - tireRate, 0, 100);
  }

  // Hunger rises when shopping / visiting bar or panificio, drops faster near meal windows
  if (profile.activity === 'shopping') {
    n.hunger = clamp(n.hunger + 6.5 * scale, 0, 100);
    n.fun = clamp(n.fun + 1.2 * scale, 0, 100);
  } else {
    const mealBoost = phase === 'mezzogiorno' || phase === 'sera' ? 1.55 : 0.75;
    n.hunger = clamp(n.hunger - 0.55 * mealBoost * scale, 0, 100);
  }

  // Fun rises on landmarks/strolls/plaza
  if (profile.activity === 'visiting_landmark' || profile.activity === 'strolling') {
    n.fun = clamp(n.fun + 1.1 * scale, 0, 100);
  } else if (profile.activity !== 'chatting' && profile.activity !== 'hanging_out_plaza') {
    n.fun = clamp(n.fun - 0.35 * scale, 0, 100);
  }

  // HomeDuty reflects schedule pull to return home at midday or night
  if (phase === 'notte') {
    n.homeDuty = profile.habits.eveningWalker ? 30 : 12;
  } else if (phase === 'mezzogiorno') {
    n.homeDuty = 44;
  } else {
    n.homeDuty = 85;
  }
}

export function recordMemory(
  profile: NpcAiProfile,
  simHours: number,
  otherId: number | null,
  otherName: string | undefined,
  summary: string,
  sentiment: 'positive' | 'neutral' | 'negative'
): void {
  const item: SocialMemoryItem = {
    id: `${profile.identity.id}-${Math.round(simHours * 100)}-${profile.memories.length}`,
    simHours,
    otherId,
    otherName,
    summary,
    sentiment,
  };
  profile.memories.push(item);
  if (profile.memories.length > 10) {
    profile.memories.shift();
  }
}

export function updateNpcRelationship(
  a: NpcAiProfile,
  b: NpcAiProfile,
  simHours: number,
  topic: ConversationTopic,
  outcome: 'positive' | 'neutral' | 'negative',
  memorySummary?: string
): void {
  const apply = (self: NpcAiProfile, other: NpcAiProfile) => {
    const prev = self.relationships[other.identity.id] || {
      targetId: other.identity.id,
      familiarity: 5,
      affinity: Math.round((self.personality.kindness - 0.4) * 15),
      interactionsCount: 0,
      lastMetSimHours: simHours,
      avoidUntilSimHours: -1,
      lastOutcome: 'neutral' as const,
    };

    const famGain = outcome === 'positive' ? 7 : outcome === 'neutral' ? 4 : 3;
    const affDelta = outcome === 'positive' ? 6 : outcome === 'neutral' ? 1 : -14;

    prev.familiarity = clamp(prev.familiarity + famGain, 0, 100);
    prev.affinity = clamp(prev.affinity + affDelta, -100, 100);
    prev.interactionsCount += 1;
    prev.lastMetSimHours = simHours;
    prev.lastOutcome = outcome;
    prev.lastTopic = topic;

    if (outcome === 'negative') {
      prev.avoidUntilSimHours = simHours + 2.5;
    }

    self.relationships[other.identity.id] = prev;

    if (memorySummary) {
      recordMemory(
        self,
        simHours,
        other.identity.id,
        other.identity.nickname || other.identity.firstName,
        memorySummary,
        outcome
      );
    }
  };

  apply(a, b);
  apply(b, a);
}

export function updatePlayerRelationship(
  npc: NpcAiProfile,
  simHours: number,
  affinityDelta: number,
  familiarityDelta: number,
  topic: ConversationTopic,
  memorySummary?: string
): void {
  const rel = npc.playerRelation;
  rel.familiarity = clamp(rel.familiarity + familiarityDelta, 0, 100);
  rel.affinity = clamp(rel.affinity + affinityDelta, -100, 100);
  rel.interactionsCount += 1;
  rel.lastMetSimHours = simHours;
  rel.lastTopic = topic;
  rel.lastOutcome = affinityDelta >= 2 ? 'positive' : affinityDelta <= -5 ? 'negative' : 'neutral';

  if (affinityDelta <= -8 || rel.affinity <= -35) {
    rel.avoidUntilSimHours = simHours + 1.5;
  }

  if (memorySummary) {
    recordMemory(
      npc,
      simHours,
      -1,
      'Visitatore',
      memorySummary,
      rel.lastOutcome
    );
  }
}

export function isAvoidingNpc(a: NpcAiProfile, targetId: number, simHours: number): boolean {
  const rel = targetId === -1 ? a.playerRelation : a.relationships[targetId];
  if (!rel) return false;
  return rel.avoidUntilSimHours > simHours || rel.affinity < -30;
}

export interface RoutineDecision {
  activity: NpcActivity;
  destinationLabel: string;
  targetX: number;
  targetZ: number;
  targetYaw?: number;
  benchIndex?: number;
  friendNpcId?: number;
  durationSeconds: number;
}

export function chooseTownRoutineDecision(
  profile: NpcAiProfile,
  simHour: number,
  places: WorldPlaces,
  allProfiles: NpcAiProfile[],
  allPositions: Array<{ x: number; z: number }>,
  rngVal: number,
  simTotalHours: number = simHour
): RoutineDecision {
  const phase = getTimeOfDayPhase(simHour);
  const p = profile.personality;
  const n = profile.needs;
  const h = profile.habits;

  // 1. Night behavior: majority return to their real home doorstep and rest
  if (phase === 'notte') {
    const nightStrollChance = h.eveningWalker ? 0.22 : 0.08;
    if (profile.activity === 'at_home') {
      return {
        activity: 'at_home',
        destinationLabel: profile.identity.homeLabel,
        targetX: profile.identity.homeDoorX,
        targetZ: profile.identity.homeDoorZ,
        durationSeconds: 30 + rngVal * 25,
      };
    }
    if (rngVal > nightStrollChance) {
      return {
        activity: 'going_home',
        destinationLabel: profile.identity.homeLabel,
        targetX: profile.identity.homeDoorX,
        targetZ: profile.identity.homeDoorZ,
        durationSeconds: 45,
      };
    }
  }

  // Morning wake-up: exit home if currently at_home
  if (profile.activity === 'at_home' && phase !== 'notte') {
    const leaveChance = phase === 'mattina' && !h.earlyBird && simHour < 7.5 ? 0.35 : 0.88;
    if (rngVal < leaveChance) {
      const targetPlace =
        places.shops.length > 0 && h.coffeeHabit
          ? places.shops[Math.floor(rngVal * places.shops.length) % places.shops.length]
          : null;
      if (targetPlace) {
        return {
          activity: 'going_to_shop',
          destinationLabel: targetPlace.name,
          targetX: targetPlace.x,
          targetZ: targetPlace.z,
          durationSeconds: 28,
        };
      }
      return {
        activity: 'commuting_out',
        destinationLabel: h.favoritePlaceName,
        targetX: places.places[0]?.x ?? 0,
        targetZ: places.places[0]?.z ?? 0,
        durationSeconds: 18,
      };
    }
  }

  // 2. Score candidate real-world activities based on Needs + Personality + Time of Day
  const scores: Array<{ kind: string; score: number }> = [];

  // A) Rest on a real bench
  const freeBenchIdx = places.benches.findIndex((b) => b.occupiedByNpcId === -1);
  if (freeBenchIdx !== -1 && phase !== 'notte') {
    const restUrgency = (100 - n.rest) * 0.9;
    const calmBonus = (1 - p.energy) * 28;
    const timeBonus = phase === 'mezzogiorno' || phase === 'pomeriggio' ? 16 : 6;
    scores.push({ kind: 'bench', score: restUrgency + calmBonus + timeBonus });
  }

  // B) Visit a real accessible shopfront (Bar, Panificio, Tabacchi, Farmacia)
  if (places.shops.length > 0 && phase !== 'notte') {
    const hungerUrgency = (100 - n.hunger) * 1.05;
    const morningErrand = phase === 'mattina' ? 24 : phase === 'mezzogiorno' ? 18 : 10;
    const coffeeBonus = h.coffeeHabit && (phase === 'mattina' || phase === 'pomeriggio') ? 14 : 0;
    scores.push({ kind: 'shop', score: hungerUrgency + morningErrand + coffeeBonus });
  }

  // C) Go to Piazza Garibaldi / Sagrato / Social hub
  const socialUrgency = (100 - n.social) * 0.95;
  const extroBonus = p.extraversion * 26 + p.sociability * 22;
  const eveningPlaza = phase === 'sera' ? 32 : phase === 'pomeriggio' ? 20 : 12;
  scores.push({ kind: 'plaza', score: socialUrgency + extroBonus + eveningPlaza });

  // D) Meet a specific friend
  const friendIds = Object.values(profile.relationships)
    .filter((r) => r.affinity >= 25 && r.avoidUntilSimHours <= simTotalHours && r.targetId >= 0)
    .map((r) => r.targetId);
  if (friendIds.length > 0 && phase !== 'notte') {
    scores.push({
      kind: 'friend',
      score: (100 - n.social) * 0.8 + p.sociability * 28 + (phase === 'pomeriggio' || phase === 'sera' ? 16 : 6),
    });
  }

  // E) Visit accessible landmark (Villa Comunale, Belvedere, Chiesa, Municipio)
  if (places.places.length > 0) {
    const funUrgency = (100 - n.fun) * 0.85;
    const curioBonus = p.curiosity * 28;
    scores.push({ kind: 'landmark', score: funUrgency + curioBonus + (phase === 'pomeriggio' ? 16 : 8) });
  }

  // F) Return home at midday or when tired
  const homeScore =
    (phase === 'mezzogiorno' ? 48 : 0) +
    (n.rest < 28 ? 38 : 0) +
    (n.hunger < 45 && phase === 'mezzogiorno' ? 20 : 0) +
    (1 - p.extraversion) * 20;
  scores.push({ kind: 'home', score: homeScore });

  // G) General neighborhood stroll
  scores.push({
    kind: 'stroll',
    score: 26 + p.energy * 22 + (phase === 'mattina' || phase === 'pomeriggio' ? 14 : 6),
  });

  // Sort & pick with subtle deterministic variety
  scores.sort((a, b) => b.score - a.score);
  const topPool = scores.slice(0, 3);
  const pickIdx = rngVal < 0.58 ? 0 : rngVal < 0.86 ? 1 : Math.min(2, topPool.length - 1);
  const chosen = topPool[pickIdx].kind;

  if (chosen === 'bench') {
    const freeBenches = places.benches
      .map((b, idx) => ({ b, idx }))
      .filter((item) => item.b.occupiedByNpcId === -1);
    if (freeBenches.length > 0) {
      const chosenBench = freeBenches[Math.floor(rngVal * freeBenches.length) % freeBenches.length];
      return {
        activity: 'going_to_bench',
        destinationLabel: chosenBench.b.name,
        targetX: chosenBench.b.x,
        targetZ: chosenBench.b.z,
        targetYaw: chosenBench.b.yaw,
        benchIndex: chosenBench.idx,
        durationSeconds: 14 + rngVal * 12,
      };
    }
  }

  if (chosen === 'shop' && places.shops.length > 0) {
    const preferredKind =
      n.hunger < 45
        ? rngVal < 0.55
          ? 'PANIFICIO'
          : 'BAR'
        : h.coffeeHabit && rngVal < 0.6
        ? 'BAR'
        : null;
    const filtered = preferredKind
      ? places.shops.filter((s) => s.kind === preferredKind)
      : places.shops;
    const pool = filtered.length > 0 ? filtered : places.shops;
    const shop = pool[Math.floor(rngVal * 97 * pool.length) % pool.length];
    return {
      activity: 'going_to_shop',
      destinationLabel: shop.name,
      targetX: shop.x,
      targetZ: shop.z,
      targetYaw: Math.atan2(shop.lookX - shop.x, shop.lookZ - shop.z),
      durationSeconds: 8 + rngVal * 8,
    };
  }

  if (chosen === 'friend' && friendIds.length > 0) {
    const fid = friendIds[Math.floor(rngVal * 37 * friendIds.length) % friendIds.length];
    const fPos = allPositions[fid];
    const fProf = allProfiles[fid];
    if (fPos && fProf && fProf.activity !== 'at_home') {
      return {
        activity: 'seeking_friend',
        destinationLabel: fProf.identity.nickname || fProf.identity.firstName,
        targetX: fPos.x,
        targetZ: fPos.z,
        friendNpcId: fid,
        durationSeconds: 18,
      };
    }
  }

  if (chosen === 'plaza' && places.places.length > 0) {
    const plazaPool = places.places.filter((pl) => pl.kind === 'piazza' || pl.kind === 'park');
    const pool = plazaPool.length > 0 ? plazaPool : places.places;
    const pl = pool[Math.floor(rngVal * 53 * pool.length) % pool.length];
    const ang = rngVal * Math.PI * 2;
    const rad = Math.min(pl.radius * 0.6, 8);
    return {
      activity: 'going_to_plaza',
      destinationLabel: pl.name,
      targetX: pl.x + Math.cos(ang) * rad,
      targetZ: pl.z + Math.sin(ang) * rad,
      durationSeconds: 14 + rngVal * 12,
    };
  }

  if (chosen === 'landmark' && places.places.length > 0) {
    const pl = places.places[Math.floor(rngVal * 71 * places.places.length) % places.places.length];
    const ang = rngVal * Math.PI * 2;
    return {
      activity: 'visiting_landmark',
      destinationLabel: pl.name,
      targetX: pl.x + Math.cos(ang) * 4.5,
      targetZ: pl.z + Math.sin(ang) * 4.5,
      durationSeconds: 10 + rngVal * 10,
    };
  }

  if (chosen === 'home') {
    return {
      activity: 'going_home',
      destinationLabel: profile.identity.homeLabel,
      targetX: profile.identity.homeDoorX,
      targetZ: profile.identity.homeDoorZ,
      durationSeconds: 16 + rngVal * 16,
    };
  }

  return {
    activity: 'strolling',
    destinationLabel: h.favoritePlaceName,
    targetX: places.places[0]?.x ?? 0,
    targetZ: places.places[0]?.z ?? 0,
    durationSeconds: 14 + rngVal * 14,
  };
}
