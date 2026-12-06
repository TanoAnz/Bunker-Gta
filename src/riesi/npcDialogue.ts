import { recordPlayerMemoryUpdate } from './npcBrain';
import { getTimeOfDayPhase } from './npcPersistence';
import { RiesiOsmData } from './osm';
import {
  buildVerifiedWorldContextSummary,
  resolveRiesiPlaceOrDirection,
} from './riesiWorldKnowledge';
import { pickLocalizedDictionarySpeech, resolveSpeechLanguage } from './sicilianDictionary';
import {
  ConversationBehaviorIntent,
  ConversationSessionState,
  ConversationTopic,
  DialogueChatMessage,
  DialogueMood,
  LanguageMode,
  NpcAiProfile,
  NpcEmotion,
  NpcRelationship,
  SicilianDictionaryCategory,
  TimeOfDayPhase,
  WorldPlaces,
} from './npcTypes';

interface BilingualCandidate {
  id: string;
  scn: string;
  it: string;
  mood: DialogueMood;
}

function pickNonRepeatingBilingual(
  profile: NpcAiProfile,
  candidates: BilingualCandidate[],
  languageMode: LanguageMode,
  seed: number
): { text: string; mood: DialogueMood; language: 'scn' | 'it' } {
  const recent = new Set(profile.recentLineIds);
  const fresh = candidates.filter((c) => !recent.has(c.id));
  const pool = fresh.length > 0 ? fresh : candidates;
  const idx = Math.abs(Math.floor(seed * 9973)) % pool.length;
  const chosen = pool[idx];
  profile.recentLineIds.push(chosen.id);
  if (profile.recentLineIds.length > 18) {
    profile.recentLineIds.shift();
  }
  const lang = resolveSpeechLanguage(profile, languageMode, profile.emotion, seed);
  return {
    text: lang === 'scn' ? chosen.scn : chosen.it,
    mood: chosen.mood,
    language: lang,
  };
}

function formatSalutation(phase: TimeOfDayPhase, lang: 'scn' | 'it', elder = false): string {
  if (lang === 'scn') {
    if (phase === 'mattina') return elder ? 'Sabbinirica' : 'Bongiornu';
    if (phase === 'mezzogiorno' || phase === 'pomeriggio') return 'Bon pomeriggiu';
    return 'Bona sira';
  }
  if (phase === 'mattina') return 'Buongiorno';
  if (phase === 'mezzogiorno' || phase === 'pomeriggio') return 'Buon pomeriggio';
  return 'Buonasera';
}

export function pickContextualTopic(
  speaker: NpcAiProfile,
  listener: NpcAiProfile | null,
  simHour: number,
  seed: number
): ConversationTopic {
  const phase = getTimeOfDayPhase(simHour);
  const scores: Record<ConversationTopic, number> = {
    meteo: phase === 'mattina' || phase === 'sera' ? 1.5 : 1.0,
    calcio: speaker.identity.gender === 'male' ? 1.6 : 0.7,
    quotidiano: phase === 'mattina' || phase === 'mezzogiorno' ? 1.7 : 1.1,
    paese: speaker.personality.curiosity * 1.4 + 0.8,
    persone: speaker.personality.sociability * 1.5 + 0.5,
    esperienze: speaker.identity.ageGroup === 'elder' ? 1.85 : 0.9,
  };

  for (const fav of speaker.habits.favoriteTopics) {
    scores[fav] += 1.3;
  }
  if (listener) {
    for (const fav of listener.habits.favoriteTopics) {
      scores[fav] += 0.9;
    }
    const rel = speaker.relationships[listener.identity.id];
    if (rel && rel.lastTopic) {
      scores[rel.lastTopic] *= 0.45;
    }
  }

  const topics = Object.keys(scores) as ConversationTopic[];
  let total = 0;
  for (const t of topics) total += scores[t];
  let roll = ((Math.sin(seed * 12.9898 + simHour * 7.13) + 1) * 0.5) * total;
  for (const t of topics) {
    roll -= scores[t];
    if (roll <= 0) return t;
  }
  return topics[0];
}

export function generateAmbientLine(
  speaker: NpcAiProfile,
  listener: NpcAiProfile | null,
  topic: ConversationTopic,
  simHour: number,
  turnKind:
    | 'open'
    | 'reply'
    | 'agree'
    | 'disagree'
    | 'joke'
    | 'laugh'
    | 'greet'
    | 'farewell'
    | 'apology'
    | 'mediate',
  allProfiles: NpcAiProfile[],
  seed: number,
  languageMode: LanguageMode = 'bilingual_scn'
): { text: string; mood: DialogueMood; language: 'scn' | 'it' } {
  const phase = getTimeOfDayPhase(simHour);
  const targetName = listener
    ? listener.identity.nickname || listener.identity.firstName
    : 'cumpà';
  const team = speaker.habits.footballTeam;
  const knownFriendIds = Object.values(speaker.relationships)
    .filter((r) => r.familiarity >= 35 && r.targetId >= 0 && r.targetId !== listener?.identity.id)
    .map((r) => r.targetId);
  const mentionedPerson =
    knownFriendIds.length > 0
      ? allProfiles[knownFriendIds[Math.abs(Math.floor(seed * 31)) % knownFriendIds.length]]
      : null;
  const mentionedName = mentionedPerson
    ? mentionedPerson.identity.nickname || mentionedPerson.identity.firstName
    : 'Totò';

  if (turnKind === 'apology' || turnKind === 'mediate') {
    const picked = pickLocalizedDictionarySpeech(
      'scuse',
      speaker,
      languageMode,
      speaker.emotion,
      seed,
      { name: targetName, team }
    );
    return {
      text: picked.text,
      mood: 'warm',
      language: picked.language,
    };
  }

  if (turnKind === 'greet') {
    if (speaker.personality.kindness >= 0.45) {
      const picked = pickLocalizedDictionarySpeech(
        'saluti',
        speaker,
        languageMode,
        speaker.emotion,
        seed,
        { name: targetName, team }
      );
      return { text: picked.text, mood: 'warm', language: picked.language };
    }
    return pickNonRepeatingBilingual(
      speaker,
      [
        {
          id: 'gr-5',
          scn: `Bongiornu, ${targetName}. Sempri ccà stai?`,
          it: `Buongiorno, ${targetName}. Sempre qui stai?`,
          mood: 'grumpy',
        },
        {
          id: 'gr-6',
          scn: `Salvi ${targetName}, oggi c’è movimentu nta chiazza.`,
          it: `Salve ${targetName}, oggi c’è movimento in piazza.`,
          mood: 'neutral',
        },
      ],
      languageMode,
      seed
    );
  }

  if (turnKind === 'farewell') {
    return pickNonRepeatingBilingual(
      speaker,
      [
        {
          id: 'fw-1',
          scn: `Va beni ${targetName}, nni videmu cchiù tardu nta chiazza!`,
          it: `Va bene ${targetName}, ci vediamo più tardi in piazza!`,
          mood: 'warm',
        },
        {
          id: 'fw-2',
          scn: `Haju a sbrigari na cosa, nni sintemu doppu!`,
          it: `Devo sbrigare una cosa, ci sentiamo dopo!`,
          mood: 'neutral',
        },
        {
          id: 'fw-3',
          scn: `Fazzu dui passi finu ô Cursu, a prestu!`,
          it: `Faccio due passi fino al Corso, a presto!`,
          mood: 'cheerful',
        },
        {
          id: 'fw-4',
          scn: `Statimi beni, a cchiù tardu!`,
          it: `Statemi bene, a più tardi!`,
          mood: 'warm',
        },
      ],
      languageMode,
      seed
    );
  }

  if (turnKind === 'joke') {
    return pickNonRepeatingBilingual(
      speaker,
      [
        {
          id: 'jk-1',
          scn: `Si aspittamu lu Cumuni, facemu prima a jiri a Cartanissetta a pedi!`,
          it: `Se aspettiamo il Comune, facciamo prima ad arrivare a Caltanissetta a piedi!`,
          mood: 'cheerful',
        },
        {
          id: 'jk-2',
          scn: `A stu puntu macari lu parrinu joca megghiu di l’attaccu dû ${team}!`,
          it: `A questo punto pure il parroco gioca meglio dell’attacco del ${team}!`,
          mood: 'laughing',
        },
        {
          id: 'jk-3',
          scn: `Cu stu suli forti macari li lucèrtuli cèrcanu l’umbra â Villa Cumunali!`,
          it: `Con questo sole pure le lucertole cercano l’ombra alla Villa Comunale!`,
          mood: 'cheerful',
        },
      ],
      languageMode,
      seed
    );
  }

  if (turnKind === 'laugh') {
    return pickNonRepeatingBilingual(
      speaker,
      [
        {
          id: 'lg-1',
          scn: `Ahahah! Chista sì ca è bedda, ${targetName}!`,
          it: `Ahahah! Questa sì che è bella, ${targetName}!`,
          mood: 'laughing',
        },
        {
          id: 'lg-2',
          scn: `Eh, hai propriu raggiuni stavota! Ahahah!`,
          it: `Eh, hai proprio ragione stavolta! Ahahah!`,
          mood: 'laughing',
        },
        {
          id: 'lg-3',
          scn: `Mamma mia, mi fai mòriri dî risi!`,
          it: `Mamma mia, mi fai morire dal ridere!`,
          mood: 'laughing',
        },
      ],
      languageMode,
      seed
    );
  }

  if (turnKind === 'disagree') {
    const picked = pickLocalizedDictionarySpeech(
      speaker.emotion === 'rabbia' ? 'lite' : topic === 'calcio' ? 'calcio' : 'lite',
      speaker,
      languageMode,
      speaker.emotion,
      seed,
      { name: targetName, team }
    );
    return {
      text: picked.text,
      mood: speaker.emotion === 'rabbia' ? 'grumpy' : 'disagreeing',
      language: picked.language,
    };
  }

  if (turnKind === 'agree' || turnKind === 'reply') {
    return pickNonRepeatingBilingual(
      speaker,
      [
        {
          id: 'ag-1',
          scn: `Paroli santi! Propriu chiddu ca pinzava macari iu stamatina.`,
          it: `Parole sante! Proprio quello che pensavo anch’io stamattina.`,
          mood: 'warm',
        },
        {
          id: 'ag-2',
          scn: `Hai raggiuni, ${targetName}. Ccà a Riesi â fini nni capemu ô volu.`,
          it: `Hai ragione, ${targetName}. Qui a Riesi alla fine ci si capisce al volo.`,
          mood: 'warm',
        },
        {
          id: 'ag-3',
          scn: `Veru è, l’aju nutatu puru iu passannu davanti ô Municipiu.`,
          it: `Vero, l’ho notato pure io passando davanti al Municipio.`,
          mood: 'neutral',
        },
        {
          id: 'ag-4',
          scn: `Eh sì, li tempi càncianu ma la chiazza arresta sempri lu nostru puntu d’incontru.`,
          it: `Eh sì, i tempi cambiano ma la piazza resta sempre il nostro punto d’incontro.`,
          mood: 'warm',
        },
      ],
      languageMode,
      seed
    );
  }

  const dictCat: SicilianDictionaryCategory | null =
    topic === 'meteo'
      ? 'meteo'
      : topic === 'calcio'
      ? 'calcio'
      : topic === 'quotidiano'
      ? speaker.identity.ageGroup === 'young' && Math.sin(seed * 7) > 0
        ? 'giovani'
        : 'quotidiano'
      : topic === 'paese'
      ? 'piazza'
      : null;

  if (dictCat && Math.abs(Math.sin(seed * 5.3)) > 0.28) {
    const picked = pickLocalizedDictionarySpeech(
      dictCat,
      speaker,
      languageMode,
      speaker.emotion,
      seed,
      { name: targetName, team }
    );
    return {
      text: picked.text,
      mood:
        speaker.emotion === 'rabbia'
          ? 'grumpy'
          : speaker.emotion === 'felicita'
          ? 'cheerful'
          : 'warm',
      language: picked.language,
    };
  }

  const bank: Record<ConversationTopic, BilingualCandidate[]> = {
    meteo: [
      {
        id: 'mt-1',
        scn:
          phase === 'sera'
            ? `Finalmenti scinni tanticchia di friscu dî cuddini versu Chiazza Garibbaldi.`
            : `Chi luci pulita oggi supra Riesi, si vìdinu chiari li munti di Trabia!`,
        it:
          phase === 'sera'
            ? `Finalmente scende un po’ di fresco dalle colline verso Piazza Garibaldi.`
            : `Che luce limpida oggi sopra Riesi, si vedono benissimo le creste di Trabia!`,
        mood: 'cheerful',
      },
      {
        id: 'mt-2',
        scn: `Cu stu vinticeddu leggiu è nu piaciri firmàrisi dui minuti ô Sagratu.`,
        it: `Con questo venticello leggero è un piacere fermarsi due minuti al Sagrato.`,
        mood: 'warm',
      },
    ],
    calcio: [
      {
        id: 'cl-1',
        scn: `La vidisti duminica lu ${team}? Cu dda difisa c’è di soffriri finu ô novantesimu!`,
        it: `Hai visto domenica il ${team}? Con quella difesa c’è da soffrire fino al novantesimo!`,
        mood: 'curious',
      },
      {
        id: 'cl-2',
        scn: `Duminica ô bar tutti chi discutevanu dû rigori, ma pi mia era nettu!`,
        it: `Domenica al bar tutti discutevano del rigore, ma per me era netto!`,
        mood: 'cheerful',
      },
    ],
    quotidiano: [
      {
        id: 'qt-1',
        scn: `Stamatina pigghiai lu pani càudu ô furnu dû Cursu, prufumava tutta la strata.`,
        it: `Stamattina ho preso il pane caldo al panificio sul Corso, profumava tutta la strada.`,
        mood: 'warm',
      },
      {
        id: 'qt-2',
        scn: `Doppu manciari mi pigghiu sempri menz’ura tranquilla supra na panchina â Villa.`,
        it: `Dopo pranzo mi concedo sempre una mezz’ora tranquilla su una panchina in Villa.`,
        mood: 'warm',
      },
    ],
    paese: [
      {
        id: 'ps-1',
        scn: `Stannu priparannu li luminari vicinu â Chiesa Matri, si senti già aria di festa.`,
        it: `Stanno preparando gli addobbi vicino alla Chiesa Madre, si sente già aria di festa.`,
        mood: 'cheerful',
      },
      {
        id: 'ps-2',
        scn: `Aieri sira dû Belvederi c’era na vista spittaculari supra l’uliveti e li mènnuli.`,
        it: `Ieri sera dal Belvedere c’era una vista spettacolare sulle campagne di ulivi e mandorli.`,
        mood: 'warm',
      },
    ],
    persone: [
      {
        id: 'pr-1',
        scn: `Picca fa ncrusciai ${mentionedName} vicinu ô Cursu, parìa di bonu umori.`,
        it: `Poco fa ho incrociato ${mentionedName} vicino al Corso, sembrava di ottimo umore.`,
        mood: 'warm',
      },
      {
        id: 'pr-2',
        scn: `Ccà nni canuscemu tutti di na vita, basta na talìata pi capiri comu va la jurnata.`,
        it: `Qui ci conosciamo tutti da una vita, basta uno sguardo per capire come va la giornata.`,
        mood: 'warm',
      },
    ],
    esperienze: [
      {
        id: 'ex-1',
        scn: `M’arricordu quannu di picciriddi jucàvamu ô palluni darrè lu Crucifissu finu a sira!`,
        it: `Ricordo quando da ragazzi giocavamo a pallone dietro il Crocifisso fino a sera tarda!`,
        mood: 'warm',
      },
      {
        id: 'ex-2',
        scn: `Mio patri travagghiava versu la minera di Trabia Tallarita: ni avìa di cunti di fari!`,
        it: `Mio padre lavorava verso la miniera di Trabia Tallarita: ne aveva di storie da raccontare!`,
        mood: 'curious',
      },
    ],
  };

  return pickNonRepeatingBilingual(speaker, bank[topic], languageMode, seed);
}

export function generateTrafficOrBumpLine(
  speaker: NpcAiProfile,
  kind: 'car_close' | 'driver_stuck' | 'player_bump',
  languageMode: LanguageMode,
  seed: number
): { text: string; mood: DialogueMood; emotion: NpcEmotion; language: 'scn' | 'it' } {
  if (kind === 'player_bump') {
    const picked = pickLocalizedDictionarySpeech(
      'lite',
      speaker,
      languageMode,
      'rabbia',
      seed,
      {}
    );
    const isBump = picked.id === 'lit-2' || picked.id === 'lit-4';
    if (!isBump) {
      const lang = resolveSpeechLanguage(speaker, languageMode, 'rabbia', seed);
      return {
        text:
          lang === 'scn'
            ? `Talìa unn’è chi camini! Mi dasti na spinta!`
            : `Guarda dove cammini! Mi hai spintonato!`,
        mood: 'grumpy',
        emotion: speaker.personality.kindness >= 0.65 ? 'sorpresa' : 'rabbia',
        language: lang,
      };
    }
    return {
      text: picked.text,
      mood: 'grumpy',
      emotion: speaker.personality.kindness >= 0.65 ? 'sorpresa' : 'rabbia',
      language: picked.language,
    };
  }

  const picked = pickLocalizedDictionarySpeech(
    'traffico',
    speaker,
    languageMode,
    kind === 'car_close' ? 'paura' : 'frustrazione',
    seed,
    {}
  );
  return {
    text: picked.text,
    mood: kind === 'car_close' ? 'grumpy' : 'disagreeing',
    emotion:
      kind === 'car_close'
        ? speaker.personality.kindness < 0.45
          ? 'rabbia'
          : 'paura'
        : 'frustrazione',
    language: picked.language,
  };
}

export function generatePlayerProximityGreeting(
  npc: NpcAiProfile,
  simHour: number,
  seed: number,
  simTotalHours: number = simHour,
  languageMode: LanguageMode = 'bilingual_scn'
): { text: string; mood: DialogueMood; language: 'scn' | 'it' } {
  const phase = getTimeOfDayPhase(simHour);
  const rel = npc.playerRelation;
  const pm = npc.playerMemory;
  const lang = resolveSpeechLanguage(npc, languageMode, npc.emotion, seed);
  const sal = formatSalutation(phase, lang, npc.identity.role === 'piazza_elder');
  const pName = pm.playerName;

  // Remember prior conflict / hostility
  if (
    npc.emotion === 'rabbia' ||
    rel.avoidUntilSimHours > simTotalHours ||
    rel.affinity < -20 ||
    (pm.pastDisputes > 0 && rel.affinity < 0)
  ) {
    if (pName) {
      return {
        text:
          lang === 'scn'
            ? `Ancora tu, ${pName}? Doppu l’ùrtima vota unn’haju tanta pacenzia... dimmi lestu.`
            : `Ancora tu, ${pName}? Dopo l’ultima volta non ho molta pazienza... dimmi pure in fretta.`,
        mood: 'grumpy',
        language: lang,
      };
    }
    return pickNonRepeatingBilingual(
      npc,
      [
        {
          id: 'pg-av-1',
          scn: `Làssami stari, doppu l’ùrtima discussioni unn’haju vogghia di perdiri tempu.`,
          it: `Lasciami stare, dopo l’ultima discussione non ho voglia di perdere tempo.`,
          mood: 'grumpy',
        },
        {
          id: 'pg-av-2',
          scn: `Megghiu ca ognidunu va pâ strata sò oggi.`,
          it: `Meglio che ognuno vada per la sua strada oggi.`,
          mood: 'grumpy',
        },
      ],
      languageMode,
      seed
    );
  }

  if (npc.emotion === 'paura') {
    return {
      text:
        lang === 'scn'
          ? `Mizzica, ancora haju lu batticori pî màchini ca pàssanu viloci...`
          : `Mamma mia, ho ancora il batticuore per le auto che sfrecciano vicino...`,
      mood: 'curious',
      language: lang,
    };
  }

  // Returning recognized player with saved name & interests!
  if (pName) {
    const firstInterest = pm.playerInterests[0];
    if (firstInterest === 'calcio') {
      return {
        text:
          lang === 'scn'
            ? `Oh ${pName}, ${sal.toLowerCase()}! Comu va cu lu palluni? La vidisti l’ùrtima partita?`
            : `Oh ${pName}, ${sal.toLowerCase()}! Come va col calcio? Hai seguito l’ultima partita?`,
        mood: npc.personality.kindness >= 0.45 ? 'cheerful' : 'neutral',
        language: lang,
      };
    }
    if (firstInterest) {
      return {
        text:
          lang === 'scn'
            ? `Oh ${pName}, ${sal.toLowerCase()}! Chi si cunta oggi? Ancora ti dedichi a ${firstInterest}?`
            : `Oh ${pName}, ${sal.toLowerCase()}! Che si racconta oggi? Ti dedichi sempre a ${firstInterest}?`,
        mood: 'warm',
        language: lang,
      };
    }
    return {
      text:
        lang === 'scn'
          ? `Oh ${pName}, ${sal.toLowerCase()}! Mi fa piaciri ncrusciàriti n’àutra vota ccà a Riesi!`
          : `Oh ${pName}, ${sal.toLowerCase()}! Che piacere incrociarti di nuovo qui a Riesi!`,
      mood: 'warm',
      language: lang,
    };
  }

  if (rel.familiarity >= 30 && rel.affinity >= 15) {
    return pickNonRepeatingBilingual(
      npc,
      [
        {
          id: 'pg-fr-1',
          scn: `${sal}! Chi beddu vìdiriti n’àutra vota nta Riesi!`,
          it: `${sal}! Che bello rivederti in giro per Riesi!`,
          mood: 'cheerful',
        },
        {
          id: 'pg-fr-2',
          scn: `Ehi cumpà! Ti fermi dui minuti a fari na chiacchierata?`,
          it: `Ehi amico! Ti fermi due minuti a scambiare una parola?`,
          mood: 'warm',
        },
      ],
      languageMode,
      seed
    );
  }

  if (npc.facets.shyness >= 0.68 && rel.familiarity < 20) {
    return {
      text:
        lang === 'scn'
          ? `${sal}... sì, dimmi puru, ti sacciu aiutari?`
          : `${sal}... sì, dimmi pure, posso esserti utile?`,
      mood: 'neutral',
      language: lang,
    };
  }

  if (npc.personality.kindness < 0.36 || npc.facets.nervousness >= 0.68) {
    return pickNonRepeatingBilingual(
      npc,
      [
        {
          id: 'pg-gr-1',
          scn: `${sal}. Sbrigamu ca haju di fari, dimmi chi voi.`,
          it: `${sal}. Dimmi in fretta cosa vuoi che ho da fare.`,
          mood: 'grumpy',
        },
        {
          id: 'pg-gr-2',
          scn: `Sì? Chi c’è? Stai circannu na strata o chi?`,
          it: `Sì? Cosa c’è? Cerchi una strada o altro?`,
          mood: 'neutral',
        },
      ],
      languageMode,
      seed
    );
  }

  if (npc.personality.extraversion >= 0.55 || npc.personality.curiosity >= 0.6) {
    return pickNonRepeatingBilingual(
      npc,
      [
        {
          id: 'pg-ex-1',
          scn: `${sal}! Visiti Riesi oggi? Si voi facemu dui chiacchiari, comu ti chiami?`,
          it: `${sal}! Visiti Riesi oggi? Se vuoi facciamo due chiacchiere, come ti chiami?`,
          mood: 'cheerful',
        },
        {
          id: 'pg-ex-2',
          scn: `${sal}! Benvenutu dî nostri parti!`,
          it: `${sal}! Benvenuto dalle nostre parti!`,
          mood: 'warm',
        },
      ],
      languageMode,
      seed
    );
  }

  return pickNonRepeatingBilingual(
    npc,
    [
      { id: 'pg-rs-1', scn: `${sal}.`, it: `${sal}.`, mood: 'neutral' },
      { id: 'pg-rs-2', scn: `${sal}, tuttu beni?`, it: `${sal}, tutto bene?`, mood: 'warm' },
    ],
    languageMode,
    seed
  );
}

// =====================================================================
// NPC BRAIN 2.0 — NLU, CONTEXT THREADING, MEMORY & COHERENT DIALOGUE
// =====================================================================

export type PlayerIntent =
  | 'farewell'
  | 'apologize'
  | 'provoke'
  | 'disagree_or_challenge'
  | 'follow_up_duration'
  | 'follow_up_previous_job'
  | 'follow_up_enjoyment'
  | 'follow_up_why'
  | 'ask_npc_name'
  | 'ask_npc_occupation'
  | 'ask_npc_hobbies'
  | 'introduce_self'
  | 'ask_directions'
  | 'ask_unknown_or_secret'
  | 'ask_activity'
  | 'ask_memories_or_past'
  | 'ask_football'
  | 'ask_weather'
  | 'ask_people'
  | 'ask_town'
  | 'joke'
  | 'agree'
  | 'greeting'
  | 'general_chat';

export interface UtteranceAnalysis {
  intent: PlayerIntent;
  attitude: ConversationSessionState['playerAttitude'];
  extractedName?: string;
  extractedInterests: string[];
  extractedOccupation?: string;
  extractedOrigin?: string;
  extractedPromise?: string;
  isQuestion: boolean;
  insistent: boolean;
}

const NAME_STOPWORDS = new Set([
  'di', 'da', 'a', 'in', 'il', 'lo', 'la', 'un', 'una', 'qui', 'qua', 'nuovo', 'nuova',
  'contento', 'stanco', 'pronto', 'siciliano', 'italiano', 'riesi', 'amico', 'ragazzo',
  'pensionato', 'studente', 'turista', 'visitatore', 'passaggio', 'buono', 'male', 'bene',
]);

export function createConversationSession(npc: NpcAiProfile): ConversationSessionState {
  return {
    npcId: npc.identity.id,
    activeTopic: npc.habits.favoriteTopics[0] ?? 'paese',
    activeSubTopic: undefined,
    lastEntityDiscussed: undefined,
    lastQuestionAskedByNpc: undefined,
    lastReplySummary: undefined,
    turnCount: 0,
    insistenceCount: 0,
    playerAttitude: 'neutral',
  };
}

function extractPlayerEntities(text: string): {
  name?: string;
  interests: string[];
  occupation?: string;
  origin?: string;
  promise?: string;
} {
  const interests: string[] = [];
  let name: string | undefined;
  let occupation: string | undefined;
  let origin: string | undefined;
  let promise: string | undefined;

  // Name extraction: "mi chiamo Filippo", "sono Filippo", "chiamami Marco"
  const nameMatch = text.match(
    /(?:mi chiamo|u me nomi è|il mio nome è|chiamami|io sono|sono)\s+([A-ZÀ-Üa-zà-ü]{2,18})(?=\s|$|[.,!?])/i
  );
  if (nameMatch) {
    const candidate = nameMatch[1].trim();
    const low = candidate.toLowerCase();
    if (!NAME_STOPWORDS.has(low) && !/^(un|una|di|da|in|qui|molto|abbastanza)$/.test(low)) {
      name = candidate.charAt(0).toUpperCase() + candidate.slice(1).toLowerCase();
    }
  }

  const low = text.toLowerCase();
  if (/\b(calcio|pallone|palluni|partita|partite)\b/.test(low) && /\b(piace|amo|gioco|jocu|seguo|adoro|passione|tifo)\b/.test(low)) {
    interests.push('calcio');
  }
  if (/\b(musica|chitarra|suonare|cantare)\b/.test(low) && /\b(piace|amo|suono|canto|passione)\b/.test(low)) {
    interests.push('musica');
  }
  if (/\b(cucina|cucinare|cibo|dolci|cannoli)\b/.test(low) && /\b(piace|amo|cucino|passione)\b/.test(low)) {
    interests.push('cucina');
  }
  if (/\b(storia|riesi|fotografia|foto|leggere|libri|camminare|passeggiare)\b/.test(low) && /\b(piace|amo|passione|interessa)\b/.test(low)) {
    if (low.includes('storia')) interests.push('storia');
    else if (low.includes('fot')) interests.push('fotografia');
    else if (low.includes('libri') || low.includes('leggere')) interests.push('lettura');
    else interests.push('passeggiate');
  }

  const occMatch = text.match(/\b(?:faccio il|faccio la|lavoro come)\s+([a-zà-ü\s]{3,28})(?=[.,!?]|$)/i);
  if (occMatch) {
    occupation = occMatch[1].trim();
  }

  const originMatch = text.match(/\b(?:vengo da|sono di)\s+([A-ZÀ-Üa-zà-ü\s]{3,24})(?=[.,!?]|$)/i);
  if (originMatch) {
    const raw = originMatch[1].trim();
    if (!/^(qui|qua|lontano|vicino)$/i.test(raw)) origin = raw;
  }

  if (/\b(prometto|ci vediamo domani|ripasso più tardi|torno a trovarti)\b/i.test(text)) {
    promise = text.trim().slice(0, 60);
  }

  return { name, interests, occupation, origin, promise };
}

export function analyzePlayerUtterance(
  input: string,
  session: ConversationSessionState,
  npc: NpcAiProfile,
  osm?: RiesiOsmData | null,
  worldPlaces?: WorldPlaces | null,
  npcPos?: { x: number; z: number; yaw: number }
): UtteranceAnalysis {
  const trimmed = input.trim();
  const low = trimmed.toLowerCase();
  const isQuestion =
    trimmed.includes('?') ||
    /^(chi|che|cosa|come|comu|dove|unni|quando|quannu|quanto|quanti|perché|picchì|conosci|sai|dimmi)/i.test(
      low
    );

  const entities = extractPlayerEntities(trimmed);

  const rudeRe =
    /\b(antipatico|antipaticu|scortese|cretino|idiota|stupido|scemo|zitto|taci|stai zitto|sparisci|vattene|non capisci|rompiscatole|che vuoi|fatti i fatti tuoi)\b/;
  const insistRe =
    /\b(dai|rispondi|devi|dimmelo|insisto|per forza|parla|non fare finta|allora\??|su rispondi|sveglia|sbrigati)\b/;
  const challengeRe =
    /\b(non è vero|unn’è veru|unn'è veru|non sono d'accordo|non sono d’accordo|sbagli|ti sbagli|macché|ma va|non credo|assolutamente no|non penso proprio|falso|esageri)\b/;
  const friendlyRe =
    /\b(grazie|piacere|gentile|bravo|bello|simpatico|caro|amico|cumpà|mi fa piacere|volentieri)\b/;

  const attitude: UtteranceAnalysis['attitude'] = rudeRe.test(low)
    ? 'rude'
    : challengeRe.test(low)
    ? 'challenging'
    : friendlyRe.test(low) || entities.name || entities.interests.length > 0
    ? 'friendly'
    : 'neutral';

  const insistent =
    insistRe.test(low) ||
    rudeRe.test(low) ||
    (npc.emotion === 'rabbia' && session.turnCount >= 2 && !friendlyRe.test(low));

  let intent: PlayerIntent = 'general_chat';

  if (/\b(ciao|arrivederci|a dopo|a presto|devo andare|vado via|statti bonu|stammi bene|nni videmu|addio)\b/.test(low) && trimmed.length < 48) {
    intent = 'farewell';
  } else if (/\b(scusa|scusami|perdona|perdonami|mi dispiace|facciamo pace|hai ragione tu|calma)\b/.test(low)) {
    intent = 'apologize';
  } else if (rudeRe.test(low)) {
    intent = 'provoke';
  } else if (challengeRe.test(low)) {
    intent = 'disagree_or_challenge';
  } else if (
    /\b(da quanto tempo|da quanti anni|quanti anni fa|da quando)\b/.test(low) ||
    (session.lastEntityDiscussed === 'pensione' && /\b(quanto|quanti anni|da quando)\b/.test(low))
  ) {
    intent = 'follow_up_duration';
  } else if (
    /\b(cosa facevi prima|che lavoro facevi|prima di andare in pensione|prima che facevi|chi facivi prima|il tuo vecchio lavoro|che mestiere facevi)\b/.test(
      low
    )
  ) {
    intent = 'follow_up_previous_job';
  } else if (
    /\b(ti piaceva|ti piace|com'era|com’era|ti trovavi bene|era bello|era duro|ti mancava|ti manca)\b/.test(
      low
    )
  ) {
    intent = 'follow_up_enjoyment';
  } else if (
    /^(perché|perche|come mai|comu mai|in che senso|spiegami|picchì)\b/.test(low) ||
    /\b(perché dici|come mai dici|in che senso)\b/.test(low)
  ) {
    intent = 'follow_up_why';
  } else if (/\b(come ti chiami|il tuo nome|comu ti chiami|chi sei|cu sì)\b/.test(low)) {
    intent = 'ask_npc_name';
  } else if (
    /\b(che lavoro fai|cosa fai nella vita|che mestiere|sei in pensione|lavori|di cosa ti occupi|chi travagghiu)\b/.test(
      low
    )
  ) {
    intent = 'ask_npc_occupation';
  } else if (/\b(hobby|passatempi|tempo libero|cosa ti piace fare)\b/.test(low)) {
    intent = 'ask_npc_hobbies';
  } else if (
    /\b(segreto|numero del lotto|numeri al lotto|vincerà|vincera|cosa ha fatto.*sindaco|quanti abitanti esatti|quante pietre|codice|password|chi ha inventato|formula|quantistica|ufo|alieni|supermercato mega|aeroporto di riesi|metropolitana)\b/.test(
      low
    )
  ) {
    intent = 'ask_unknown_or_secret';
  } else {
    // Check world place / direction match
    const pos = npcPos ?? { x: npc.identity.homeDoorX, z: npc.identity.homeDoorZ, yaw: 0 };
    const worldRes = resolveRiesiPlaceOrDirection(trimmed, pos.x, pos.z, pos.yaw, osm, worldPlaces);
    if (worldRes.found) {
      intent = 'ask_directions';
    } else if (worldRes.unknownLocationQuery) {
      intent = 'ask_unknown_or_secret';
    } else if (
      /\b(che fai|cosa stai facendo|dove vai|impegn|attività|fame|stanco)\b/.test(low)
    ) {
      intent = 'ask_activity';
    } else if (
      /\b(ricord|giovane|passato|raccont|storia tua|vecchi tempi|com'era prima|com’era prima|miniera|trabia)\b/.test(
        low
      )
    ) {
      intent = 'ask_memories_or_past';
    } else if (/\b(calcio|pallone|palluni|partita|gol|palermo|catania|squadra|juve|juventus|milan|inter|serie)\b/.test(low)) {
      intent = entities.interests.length > 0 && !isQuestion ? 'introduce_self' : 'ask_football';
    } else if (/\b(tempo|sole|pioggia|caldo|freddo|vento|meteo|scirocco)\b/.test(low)) {
      intent = 'ask_weather';
    } else if (/\b(amici|gente|persone|anziani|compaesani|conosci qualcuno)\b/.test(low)) {
      intent = 'ask_people';
    } else if (
      /\b(riesi|chiesa|piazza|corso|villa|belvedere|paese|paìsi|vivere qui|quartiere)\b/.test(low)
    ) {
      intent = 'ask_town';
    } else if (/\b(battuta|ridi|scherzo|barzelletta)\b/.test(low)) {
      intent = 'joke';
    } else if (
      entities.name ||
      entities.interests.length > 0 ||
      entities.occupation ||
      entities.origin ||
      entities.promise
    ) {
      intent = 'introduce_self';
    } else if (/^(sì|si|esatto|vero|hai ragione|d'accordo|d’accordo|certo|proprio così)\b/.test(low)) {
      intent = 'agree';
    } else if (
      /\b(ciao|buongiorno|bongiornu|buonasera|sabbinirica|salve|ehilà|ehila)\b/.test(low) &&
      trimmed.length < 40
    ) {
      intent = 'greeting';
    } else if (
      isQuestion &&
      /\b(dove|chi|quanto|quanti|quale|quando|sai|conosci)\b/.test(low)
    ) {
      // Unknown open question outside local knowledge -> honest ignorance rather than random line
      intent = 'ask_unknown_or_secret';
    }
  }

  return {
    intent,
    attitude,
    extractedName: entities.name,
    extractedInterests: entities.interests,
    extractedOccupation: entities.occupation,
    extractedOrigin: entities.origin,
    extractedPromise: entities.promise,
    isQuestion,
    insistent,
  };
}

export interface LocalPlayerReply {
  text: string;
  mood: DialogueMood;
  emotion: NpcEmotion;
  topic: ConversationTopic;
  language: 'scn' | 'it';
  affinityDelta: number;
  familiarityDelta: number;
  behaviorIntent: ConversationBehaviorIntent;
  memorySummary?: string;
  sessionUpdate?: Partial<ConversationSessionState>;
  playerMemoryPatch?: Parameters<typeof recordPlayerMemoryUpdate>[1];
}

function styleReplyByPersonality(
  npc: NpcAiProfile,
  baseText: string,
  lang: 'scn' | 'it',
  allowQuestion: boolean,
  questionScn: string,
  questionIt: string
): { text: string; behaviorIntent: ConversationBehaviorIntent } {
  const f = npc.facets;
  let out = baseText.trim();
  let behaviorIntent: ConversationBehaviorIntent = 'continue';

  // Shy / introverted NPCs keep replies slightly brief or softer
  if (f.shyness >= 0.72 && npc.playerRelation.familiarity < 25) {
    return { text: out, behaviorIntent: 'continue' };
  }

  // Curious or loquacious friendly NPCs naturally ask a short follow-up
  if (
    allowQuestion &&
    (npc.personality.curiosity >= 0.62 || f.loquacity >= 0.68) &&
    npc.personality.kindness >= 0.4 &&
    npc.emotion !== 'rabbia'
  ) {
    out = `${out} ${lang === 'scn' ? questionScn : questionIt}`;
    behaviorIntent = 'ask_question';
  }

  return { text: out, behaviorIntent };
}

function townOpinionScn(npc: NpcAiProfile): string {
  return npc.personality.kindness >= 0.45
    ? `Ccà a Riesi nni canuscemu tutti, la genti è schietta e ospitali quannu porti rispettu.`
    : `Ccà ô paisi ognunu voli diri la sò supra tutti, ma cu campa onestu tira avanti.`;
}

function workMemoirScn(npc: NpcAiProfile): string {
  const prev = npc.backstory.previousOccupation || npc.identity.occupation.toLowerCase();
  return npc.backstory.enjoyedOccupation
    ? `Facìa ${prev} cu passioni, era fatica vera ma ni dava suddisfazioni.`
    : `Era na fatica pisanti fari ${prev}, però ni dava lu pani onestu ogni jornu.`;
}

function footballStanceScn(npc: NpcAiProfile): string {
  return npc.facets.sarcasm >= 0.62
    ? `Seguiu lu ${npc.habits.footballTeam}, puru si certi duminichi fannu vèniri lu mal di panza a tuttu lu bar!`
    : `Tifu ${npc.habits.footballTeam} di sempri e unn’mi perdu na partita quannu pozzu.`;
}

export function generateBrainDialogueReply(
  npc: NpcAiProfile,
  playerInput: string,
  session: ConversationSessionState,
  simHour: number,
  allProfiles: NpcAiProfile[],
  languageMode: LanguageMode = 'bilingual_scn',
  options?: {
    requestedQuickTopic?:
      | ConversationTopic
      | 'greeting'
      | 'activity'
      | 'joke'
      | 'provoke'
      | 'apologize'
      | 'farewell';
    osm?: RiesiOsmData | null;
    worldPlaces?: WorldPlaces | null;
    npcPos?: { x: number; z: number; yaw: number };
    simTotalHours?: number;
  }
): LocalPlayerReply {
  const phase = getTimeOfDayPhase(simHour);
  const p = npc.personality;
  const f = npc.facets;
  const b = npc.backstory;
  const rel: NpcRelationship = npc.playerRelation;
  const pm = npc.playerMemory;
  const seed = simHour * 17 + npc.identity.id + playerInput.length + session.turnCount * 3;
  const lang = resolveSpeechLanguage(npc, languageMode, npc.emotion, seed);
  const sal = formatSalutation(phase, lang, npc.identity.role === 'piazza_elder');
  const simHours = options?.simTotalHours ?? simHour;

  const analysis = analyzePlayerUtterance(
    playerInput,
    session,
    npc,
    options?.osm,
    options?.worldPlaces,
    options?.npcPos
  );

  // Override intent if user clicked explicit quick-topic button
  if (options?.requestedQuickTopic === 'provoke') analysis.intent = 'provoke';
  else if (options?.requestedQuickTopic === 'apologize') analysis.intent = 'apologize';
  else if (options?.requestedQuickTopic === 'farewell') analysis.intent = 'farewell';
  else if (options?.requestedQuickTopic === 'joke') analysis.intent = 'joke';
  else if (options?.requestedQuickTopic === 'activity') analysis.intent = 'ask_activity';
  else if (options?.requestedQuickTopic === 'greeting') analysis.intent = 'greeting';
  else if (options?.requestedQuickTopic === 'calcio' && analysis.intent === 'general_chat')
    analysis.intent = 'ask_football';
  else if (options?.requestedQuickTopic === 'paese' && analysis.intent === 'general_chat')
    analysis.intent = 'ask_town';
  else if (options?.requestedQuickTopic === 'esperienze' && analysis.intent === 'general_chat')
    analysis.intent = 'ask_memories_or_past';

  const memoryPatch: Parameters<typeof recordPlayerMemoryUpdate>[1] = {
    playerName: analysis.extractedName,
    addInterest: analysis.extractedInterests[0],
    playerOccupation: analysis.extractedOccupation,
    playerOrigin: analysis.extractedOrigin,
    addPromise: analysis.extractedPromise,
    simHours,
  };

  if (
    analysis.extractedName ||
    analysis.extractedInterests.length > 0 ||
    analysis.extractedOccupation ||
    analysis.extractedOrigin ||
    analysis.extractedPromise
  ) {
    recordPlayerMemoryUpdate(npc, memoryPatch);
  }

  const pName = npc.playerMemory.playerName;
  const pNamePrefix = pName ? `${pName}, ` : '';
  const nextInsistence = analysis.insistent ? session.insistenceCount + 1 : Math.max(0, session.insistenceCount - 1);

  const finalizeReply = (reply: LocalPlayerReply): LocalPlayerReply => ({
    ...reply,
    sessionUpdate: {
      insistenceCount: nextInsistence,
      playerAttitude: analysis.attitude,
      ...reply.sessionUpdate,
    },
  });

  const computeReply = (): LocalPlayerReply => {
  // 1. APOLOGIZE / DE-ESCALATE
  if (analysis.intent === 'apologize') {
    const canForgive = p.kindness >= 0.38 || rel.affinity > -45 || f.touchiness < 0.78;
    if (!canForgive && session.insistenceCount >= 1) {
      return finalizeReply({
        text:
          lang === 'scn'
            ? `Va beni, ma dammi tempu di carmàrimi. Ora megghiu si camini.`
            : `Va bene, ma dammi tempo di sbollire. Adesso meglio se prosegui per la tua strada.`,
        mood: 'grumpy',
        emotion: 'frustrazione',
        topic: 'persone',
        language: lang,
        affinityDelta: 3,
        familiarityDelta: 3,
        behaviorIntent: 'continue',
        memorySummary: 'Il visitatore ha chiesto scusa dopo una tensione',
        sessionUpdate: { activeTopic: 'persone', activeSubTopic: 'apology', insistenceCount: 0 },
        playerMemoryPatch: { ...memoryPatch, resolvedDispute: true },
      });
    }

    const replyScn = pName
      ? `Va beni ${pName}, facemu paci. Unn’c’è bisognu di sciarriàrisi ccà ô paisi.`
      : `Va beni, facemu paci: ccà ô paisi unn’c’è bisognu di sciarriàrisi pi nenti.`;
    const replyIt = pName
      ? `Va bene ${pName}, facciamo pace. Non c’è bisogno di litigare qui in paese.`
      : `Va bene, facciamo pace: qui in paese non serve litigare per nulla.`;
    return finalizeReply({
      text: lang === 'scn' ? replyScn : replyIt,
      mood: 'warm',
      emotion: 'calma',
      topic: 'persone',
      language: lang,
      affinityDelta: 10,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      memorySummary: 'Chiarimento pacifico con il visitatore',
      sessionUpdate: { activeTopic: 'persone', activeSubTopic: 'apology', insistenceCount: 0 },
      playerMemoryPatch: { ...memoryPatch, resolvedDispute: true },
    });
  }

  // 2. FAREWELL
  if (analysis.intent === 'farewell') {
    const warmBye = p.kindness >= 0.42 && rel.affinity >= -15;
    const text =
      lang === 'scn'
        ? warmBye
          ? `A prestu${pName ? ` ${pName}` : ''}! Bona passiata pi Riesi, nni videmu nta chiazza!`
          : `Va beni, haju li cosi mei di fari. Saluti.`
        : warmBye
        ? `A presto${pName ? ` ${pName}` : ''}! Buona passeggiata per Riesi, ci si vede in piazza!`
        : `Va bene, ho le mie cose da sbrigare. Saluti.`;
    return finalizeReply({
      text,
      mood: warmBye ? 'warm' : 'neutral',
      emotion: npc.emotion,
      topic: session.activeTopic,
      language: lang,
      affinityDelta: warmBye ? 2 : 0,
      familiarityDelta: 2,
      behaviorIntent: 'end_chat',
      sessionUpdate: { activeSubTopic: 'farewell' },
      playerMemoryPatch: memoryPatch,
    });
  }

  // 3. PROVOKE OR GRUMPY ESCALATION UNDER INSISTENCE
  const isGrumpyOrTouchy =
    p.kindness < 0.38 ||
    f.nervousness >= 0.65 ||
    f.touchiness >= 0.68 ||
    npc.emotion === 'rabbia' ||
    npc.emotion === 'frustrazione';

  if (
    analysis.intent === 'provoke' ||
    (analysis.insistent && (isGrumpyOrTouchy || nextInsistence >= 2))
  ) {
    const endNow =
      nextInsistence >= 3 ||
      (npc.emotion === 'rabbia' && (analysis.insistent || analysis.intent === 'provoke'));
    const angryNow =
      endNow ||
      (nextInsistence >= 2 && isGrumpyOrTouchy) ||
      nextInsistence >= 3 ||
      (analysis.intent === 'provoke' && (p.kindness < 0.5 || npc.emotion === 'rabbia'));
    const nextEmo: NpcEmotion = angryNow ? 'rabbia' : 'frustrazione';

    let text: string;
    if (endNow) {
      text =
        lang === 'scn'
          ? `Ora abbasta! Ti dissi di lassàrimi stari, unn’haju cchiù pacenzia cu tia!`
          : `Adesso basta! Ti ho detto di lasciarmi in pace, ho perso la pazienza con te!`;
    } else if (nextInsistence === 1 && analysis.intent !== 'provoke') {
      text =
        f.sarcasm >= 0.62
          ? lang === 'scn'
            ? `Senti, unn’curri troppu ca unn’haju tempu di perdiri cu stu tonu!`
            : `Senti, non correre troppo che non ho tempo da perdere con questo tono!`
          : lang === 'scn'
          ? `Senti, unn’insistiri accussì: cu mia la fretta unn’servi a nenti!`
          : `Senti, non insistere così: con me i modi bruschi non servono a nulla!`;
    } else if (f.sarcasm >= 0.62 && !angryNow) {
      text =
        lang === 'scn'
          ? `Ma chi ti pari, ca sugnu ccà a fari l’intrattenimentu pi tia? Talìa di pigghiari aria!`
          : `Ma che ti sembra, che sono qui a farti da intrattenimento? Vedi di non insistere!`;
    } else {
      text =
        lang === 'scn'
          ? `Cu mia stu tonu unn’attacca! Porta rispettu e unn’mi fari pèrdiri la pacenzia!`
          : `Con me questo tono non attacca! Porta rispetto e non farmi perdere la pazienza!`;
    }

    return finalizeReply({
      text,
      mood: 'grumpy',
      emotion: nextEmo,
      topic: session.activeTopic,
      language: lang,
      affinityDelta: angryNow ? -12 : -5,
      familiarityDelta: 3,
      behaviorIntent: endNow ? 'end_chat' : 'continue',
      memorySummary: 'Discussione tesa con il visitatore',
      sessionUpdate: {
        insistenceCount: nextInsistence,
        playerAttitude: analysis.attitude,
      },
      playerMemoryPatch: {
        ...memoryPatch,
        disputeReason: endNow ? 'Insistenza e litigio in strada' : 'Tono scortese o insistente',
      },
    });
  }

  // 4. DISAGREE OR CHALLENGE — RESPECTFUL OPPOSING STANCE ON SAME TOPIC!
  if (analysis.intent === 'disagree_or_challenge') {
    const sub = session.lastEntityDiscussed || session.activeTopic;
    const stubborn = f.stubbornness >= 0.55 || f.pride >= 0.6;
    let textScn = '';
    let textIt = '';

    if (sub === 'calcio' || session.activeTopic === 'calcio') {
      textScn = stubborn
        ? `Eh no, ccà ti sbagli di granni! Lu ${npc.habits.footballTeam} quannu joca cu cori unn’havi paura di nuddu, poi ognidunu teni li sò idei.`
        : `Capìu comu la pensi, ma pi mia lu ${npc.habits.footballTeam} miritava cchiù rispettu st’annu.`;
      textIt = stubborn
        ? `Eh no, su questo non sono proprio d’accordo! Il ${npc.habits.footballTeam} quando ci mette il cuore non teme nessuno, poi ognuno resta della sua idea.`
        : `Capisco il tuo punto di vista, ma secondo me il ${npc.habits.footballTeam} meritava molto di più quest’anno.`;
    } else if (sub === 'pensione' || sub === 'occupation') {
      textScn = `Ognidunu parra pâ sò spirienza, ma doppu ${b.yearsInOccupation} anni ti dicu ca lu sacciu beni chiddu ca passai.`;
      textIt = `Ognuno parla per la propria esperienza, ma dopo ${b.yearsInOccupation} anni ti assicuro che so bene cosa ho vissuto.`;
    } else {
      textScn = stubborn
        ? `Rispettu chiddu ca dici, ma iu la vidu ô cuntrariu: ${townOpinionScn(npc)} Nni putemu puru ristari cu dui pinseri diversi.`
        : `Unn’la pinsamu ô stissu modu supra sta cosa, però è giustu ca ognidunu dici la sò.`;
      textIt = stubborn
        ? `Rispetto quello che dici, ma io la vedo all’opposto: ${b.townOpinion} Si può pure restare di opinioni diverse.`
        : `Non la pensiamo allo stesso modo su questo punto, però è giusto confrontarsi con educazione.`;
    }

    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: f.stubbornness >= 0.6 ? 'disagreeing' : 'neutral',
      emotion: p.kindness < 0.45 ? 'frustrazione' : 'calma',
      topic: session.activeTopic,
      language: lang,
      affinityDelta: p.kindness >= 0.5 ? 1 : -2,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      memorySummary: `Confronto di opinioni su ${session.activeTopic}`,
      sessionUpdate: {
        activeTopic: session.activeTopic,
        lastEntityDiscussed: sub,
        playerAttitude: 'challenging',
      },
      playerMemoryPatch: { ...memoryPatch, addTopicDiscussed: session.activeTopic },
    };
  }

  // 5. FOLLOW-UP: "Da quanto tempo?" / Duration
  if (analysis.intent === 'follow_up_duration') {
    const ent = session.lastEntityDiscussed || session.activeSubTopic || 'occupation';
    if (ent === 'pensione' || ent === 'occupation' || ent === 'previous_job') {
      const isRet = Boolean(b.previousOccupation);
      const textScn = isRet
        ? `Sugnu in pinsioni di circa ${b.yearsInOccupation} anni. Prima facìa ${b.previousOccupation}.`
        : `Fazzu stu travagghiu di ${b.yearsInOccupation} anni ccà a Riesi.`;
      const textIt = isRet
        ? `Sono in pensione da circa ${b.yearsInOccupation} anni. Prima facevo ${b.previousOccupation}.`
        : `Faccio questo lavoro da circa ${b.yearsInOccupation} anni qui a Riesi.`;
      return {
        text: lang === 'scn' ? textScn : textIt,
        mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
        emotion: npc.emotion,
        topic: 'esperienze',
        language: lang,
        affinityDelta: 3,
        familiarityDelta: 5,
        behaviorIntent: 'continue',
        sessionUpdate: {
          activeTopic: 'esperienze',
          activeSubTopic: 'occupation',
          lastEntityDiscussed: 'pensione',
          lastReplySummary: textIt,
        },
        playerMemoryPatch: memoryPatch,
      };
    }

    if (ent === 'calcio' || session.activeTopic === 'calcio') {
      const textScn = `Tifu ${npc.habits.footballTeam} di quannu era picciriddu, na vita sana!`;
      const textIt = `Tifo ${npc.habits.footballTeam} da quando ero ragazzo, praticamente da sempre!`;
      return {
        text: lang === 'scn' ? textScn : textIt,
        mood: 'warm',
        emotion: npc.emotion,
        topic: 'calcio',
        language: lang,
        affinityDelta: 3,
        familiarityDelta: 4,
        behaviorIntent: 'continue',
        sessionUpdate: { activeTopic: 'calcio', lastEntityDiscussed: 'calcio' },
        playerMemoryPatch: memoryPatch,
      };
    }

    const textScn = `Sugnu ccà a Riesi di tutta la vita, ormai canusciu ogni petra dû centru.`;
    const textIt = `Vivo qui a Riesi da tutta la vita, ormai conosco ogni pietra del centro.`;
    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: 'warm',
      emotion: npc.emotion,
      topic: 'paese',
      language: lang,
      affinityDelta: 3,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      sessionUpdate: { activeTopic: 'paese', lastEntityDiscussed: 'riesi' },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 6. FOLLOW-UP: "Cosa facevi prima?"
  if (analysis.intent === 'follow_up_previous_job') {
    const prev = b.previousOccupation;
    const textScn = prev
      ? `Prima di jiri in pinsioni facìa ${prev}. ${workMemoirScn(npc)}`
      : `Fazzu ancora ${npc.identity.occupation.toLowerCase()} di ${b.yearsInOccupation} anni!`;
    const textIt = prev
      ? `Prima della pensione facevo ${prev}. ${b.workMemoir}`
      : `Faccio ancora ${npc.identity.occupation.toLowerCase()} da ${b.yearsInOccupation} anni!`;
    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: 'warm',
      emotion: npc.emotion,
      topic: 'esperienze',
      language: lang,
      affinityDelta: 4,
      familiarityDelta: 5,
      behaviorIntent: 'continue',
      sessionUpdate: {
        activeTopic: 'esperienze',
        activeSubTopic: 'previous_job',
        lastEntityDiscussed: 'pensione',
        lastReplySummary: textIt,
      },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 7. FOLLOW-UP: "Ti piaceva?" / Enjoyment
  if (analysis.intent === 'follow_up_enjoyment') {
    const ent = session.lastEntityDiscussed;
    if (ent === 'calcio' || session.activeTopic === 'calcio') {
      const text =
        lang === 'scn'
          ? `Sì, mi appassiuna ancora oggi, puru quannu nni fannu soffriri!`
          : `Sì, mi appassiona ancora oggi, anche quando ci fanno soffrire fino al novantesimo!`;
      return {
        text,
        mood: 'cheerful',
        emotion: 'felicita',
        topic: 'calcio',
        language: lang,
        affinityDelta: 4,
        familiarityDelta: 4,
        behaviorIntent: 'continue',
        sessionUpdate: { activeTopic: 'calcio', lastEntityDiscussed: 'calcio' },
        playerMemoryPatch: memoryPatch,
      };
    }

    const replyScn = b.enjoyedOccupation
      ? `Sì, puru cu tutta la fatica mi piacìa veru. ${workMemoirScn(npc)}`
      : `A diri lu veru era un travagghiu pisanti, ma ci vulìa pacenzia. ${workMemoirScn(npc)}`;
    const replyIt = b.enjoyedOccupation
      ? `Sì, nonostante la fatica mi piaceva davvero. ${b.workMemoir}`
      : `A dire il vero era un lavoro pesante, non sempre piacevole. ${b.workMemoir}`;
    return {
      text: lang === 'scn' ? replyScn : replyIt,
      mood: b.enjoyedOccupation ? 'warm' : 'neutral',
      emotion: npc.emotion,
      topic: 'esperienze',
      language: lang,
      affinityDelta: 4,
      familiarityDelta: 5,
      behaviorIntent: 'continue',
      sessionUpdate: {
        activeTopic: 'esperienze',
        activeSubTopic: 'work_enjoyment',
        lastEntityDiscussed: 'pensione',
        lastReplySummary: replyIt,
      },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 8. FOLLOW-UP: "Perché?" / Elaboration
  if (analysis.intent === 'follow_up_why') {
    const sub = session.lastEntityDiscussed || session.activeTopic;
    let textScn = '';
    let textIt = '';
    if (sub === 'pensione' || sub === 'occupation') {
      textScn = `${workMemoirScn(npc)} Ddu mistieri mi nsignau a rispittari tutti.`;
      textIt = `${b.workMemoir} Quel mestiere mi ha insegnato a stare al mondo.`;
    } else if (sub === 'calcio') {
      textScn = footballStanceScn(npc);
      textIt = b.footballStance;
    } else if (sub === 'unknown') {
      textScn = `Picchì si na cosa unn’la vitti cu l’occhi mei o unn’la canusciu, unn’la mmentu!`;
      textIt = `Perché se una cosa non la so per davvero, preferisco dirlo chiaro invece di inventare!`;
    } else {
      textScn = `${townOpinionScn(npc)} È chiddu chi vidu ogni jornu caminannu ccà.`;
      textIt = `${b.townOpinion} È quello che vedo ogni giorno camminando per il paese.`;
    }
    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
      emotion: npc.emotion,
      topic: session.activeTopic,
      language: lang,
      affinityDelta: 3,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      sessionUpdate: { lastReplySummary: textIt },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 9. ASK NPC NAME
  if (analysis.intent === 'ask_npc_name') {
    const nickPart = npc.identity.nickname
      ? lang === 'scn'
        ? `, ma ccà tutti mi chiàmanu ${npc.identity.nickname}`
        : `, ma qui tutti mi chiamano ${npc.identity.nickname}`
      : '';
    const suspicious = f.suspicion >= 0.65 && rel.familiarity < 20;
    const baseScn = suspicious
      ? `Mi chiamu ${npc.identity.firstName}${nickPart}. E tu cu sì?`
      : `Mi chiamu ${npc.identity.fullName}${nickPart}.`;
    const baseIt = suspicious
      ? `Mi chiamo ${npc.identity.firstName}${nickPart}. E tu chi sei?`
      : `Mi chiamo ${npc.identity.fullName}${nickPart}.`;

    const styled = styleReplyByPersonality(
      npc,
      lang === 'scn' ? baseScn : baseIt,
      lang,
      !pName && !suspicious,
      `E tu comu ti chiami?`,
      `E tu come ti chiami?`
    );

    return {
      text: styled.text,
      mood: suspicious ? 'neutral' : 'warm',
      emotion: npc.emotion,
      topic: 'persone',
      language: lang,
      affinityDelta: 3,
      familiarityDelta: 5,
      behaviorIntent: suspicious ? 'ask_question' : styled.behaviorIntent,
      sessionUpdate: { activeTopic: 'persone', lastEntityDiscussed: 'name' },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 10. ASK NPC OCCUPATION
  if (analysis.intent === 'ask_npc_occupation') {
    const isRet = Boolean(b.previousOccupation);
    const baseScn = isRet
      ? `Ora sugnu in pinsioni di ${b.yearsInOccupation} anni; prima facìa ${b.previousOccupation}.`
      : `Fazzu ${npc.identity.occupation.toLowerCase()} ccà a Riesi di ${b.yearsInOccupation} anni.`;
    const baseIt = isRet
      ? `Adesso sono in pensione da ${b.yearsInOccupation} anni; prima facevo ${b.previousOccupation}.`
      : `Faccio ${npc.identity.occupation.toLowerCase()} qui a Riesi da ${b.yearsInOccupation} anni.`;

    const styled = styleReplyByPersonality(
      npc,
      lang === 'scn' ? baseScn : baseIt,
      lang,
      !pm.playerOccupation,
      `E tu chi travagghiu fai?`,
      `E tu di cosa ti occupi?`
    );

    return {
      text: styled.text,
      mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
      emotion: npc.emotion,
      topic: 'quotidiano',
      language: lang,
      affinityDelta: 4,
      familiarityDelta: 5,
      behaviorIntent: styled.behaviorIntent,
      memorySummary: `Ha raccontato del proprio mestiere (${npc.identity.occupation})`,
      sessionUpdate: {
        activeTopic: 'esperienze',
        activeSubTopic: 'occupation',
        lastEntityDiscussed: isRet ? 'pensione' : 'occupation',
        lastReplySummary: baseIt,
      },
      playerMemoryPatch: { ...memoryPatch, addTopicDiscussed: 'lavoro' },
    };
  }

  // 11. ASK NPC HOBBIES
  if (analysis.intent === 'ask_npc_hobbies') {
    const listStr = b.hobbies.join(' e ');
    const textScn = `Quannu haju tempu lìbbiru mi piaci: ${listStr}. Spissu mi trovi versu ${npc.habits.favoritePlaceName}.`;
    const textIt = `Nel tempo libero mi dedico a: ${listStr}. Spesso mi trovi vicino a ${npc.habits.favoritePlaceName}.`;
    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: 'warm',
      emotion: npc.emotion,
      topic: 'quotidiano',
      language: lang,
      affinityDelta: 4,
      familiarityDelta: 5,
      behaviorIntent: 'continue',
      sessionUpdate: { activeTopic: 'quotidiano', lastEntityDiscussed: 'hobbies' },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 12. HONEST IGNORANCE / UNKNOWN QUESTION OR INVENTED PLACE
  if (analysis.intent === 'ask_unknown_or_secret') {
    let textScn = `Unn’u sacciu propriu, ${pNamePrefix}a diri la verità unn’aiu sta nfurmazioni.`;
    let textIt = `Non lo so proprio, ${pNamePrefix}a dire il vero non ho questa informazione.`;

    if (f.sarcasm >= 0.65) {
      textScn = `Ma chi ti pari, ca sugnu l’enciclopedia dû Cumuni? Unn’u sacciu propriu!`;
      textIt = `Ma ti sembro l’enciclopedia del Comune? Questo proprio non lo so!`;
    } else if (p.kindness >= 0.6) {
      textScn = `Scusami, ma chistu unn’u sacciu pi daveru e unn’vogghiu diri na fissa.`;
      textIt = `Mi dispiace, ma questo non lo so davvero e preferisco non inventare nulla.`;
    }

    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: p.kindness >= 0.5 ? 'curious' : 'neutral',
      emotion: npc.emotion,
      topic: 'paese',
      language: lang,
      affinityDelta: 2,
      familiarityDelta: 3,
      behaviorIntent: 'continue',
      sessionUpdate: {
        activeTopic: 'paese',
        lastEntityDiscussed: 'unknown',
      },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 13. VERIFIED DIRECTIONS & WORLD KNOWLEDGE
  if (analysis.intent === 'ask_directions') {
    const pos = options?.npcPos ?? {
      x: npc.identity.homeDoorX,
      z: npc.identity.homeDoorZ,
      yaw: 0,
    };
    const res = resolveRiesiPlaceOrDirection(
      playerInput,
      pos.x,
      pos.z,
      pos.yaw,
      options?.osm,
      options?.worldPlaces
    );
    if (res.found && res.replyScn && res.replyIt) {
      const grumpyTail =
        p.kindness < 0.35
          ? lang === 'scn'
            ? ` Unn’ti poi sbagliari.`
            : ` Non puoi sbagliarti.`
          : '';
      return {
        text: `${lang === 'scn' ? res.replyScn : res.replyIt}${grumpyTail}`,
        mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
        emotion: npc.emotion,
        topic: 'paese',
        language: lang,
        affinityDelta: 4,
        familiarityDelta: 4,
        behaviorIntent: 'continue',
        memorySummary: `Ha dato indicazioni per ${res.place?.name || 'Riesi'}`,
        sessionUpdate: {
          activeTopic: 'paese',
          activeSubTopic: 'directions',
          lastEntityDiscussed: res.place?.name,
        },
        playerMemoryPatch: { ...memoryPatch, addTopicDiscussed: res.place?.name || 'paese' },
      };
    }
  }

  // 14. INTRODUCE SELF (player shares name, hobby, occupation, origin)
  if (analysis.intent === 'introduce_self') {
    const partsScn: string[] = [];
    const partsIt: string[] = [];

    if (analysis.extractedName) {
      partsScn.push(`Piaciri di canùsciriti, ${analysis.extractedName}! Iu sugnu ${npc.identity.nickname || npc.identity.firstName}.`);
      partsIt.push(`Piacere di conoscerti, ${analysis.extractedName}! Io sono ${npc.identity.nickname || npc.identity.firstName}.`);
    }
    if (analysis.extractedInterests.includes('calcio')) {
      partsScn.push(`Ah, macari a tia ti piaci lu palluni? Iu tifu ${npc.habits.footballTeam}! M’arricordu di tia pâ pròssima partita.`);
      partsIt.push(`Ah, anche a te piace il calcio? Io tifo ${npc.habits.footballTeam}! Me lo ricorderò per la prossima volta.`);
    } else if (analysis.extractedInterests.length > 0) {
      const intr = analysis.extractedInterests[0];
      partsScn.push(`Beddu interessu ${intr}, fa beni tèniri na passioni.`);
      partsIt.push(`Bello interesse ${intr}, fa sempre bene coltivare una passione.`);
    }
    if (analysis.extractedOccupation) {
      partsScn.push(`Bravu, fari ${analysis.extractedOccupation} è na cosa bona.`);
      partsIt.push(`Bravo, fare ${analysis.extractedOccupation} è un bel lavoro.`);
    }
    if (analysis.extractedOrigin) {
      partsScn.push(`Veni di ${analysis.extractedOrigin}? Ccà a Riesi sì sempri benvenutu.`);
      partsIt.push(`Vieni da ${analysis.extractedOrigin}? Qui a Riesi sei sempre il benvenuto.`);
    }
    if (analysis.extractedPromise && partsScn.length === 0) {
      partsScn.push(`Va beni, mi l’arricordu! Quannu passi di ccà nni salùtamu.`);
      partsIt.push(`Va bene, me lo segno! Quando ripassi ci salutiamo.`);
    }

    const text =
      lang === 'scn'
        ? partsScn.join(' ') || `Piaciri, mi l’arricordu!`
        : partsIt.join(' ') || `Piacere, me lo ricorderò!`;

    return {
      text,
      mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
      emotion: p.kindness >= 0.55 ? 'felicita' : npc.emotion,
      topic: analysis.extractedInterests.includes('calcio') ? 'calcio' : 'persone',
      language: lang,
      affinityDelta: 7,
      familiarityDelta: 8,
      behaviorIntent: 'continue',
      memorySummary: analysis.extractedName
        ? `Si è presentato come ${analysis.extractedName}`
        : `Ha condiviso interessi personali (${analysis.extractedInterests.join(', ') || 'dialogo'})`,
      sessionUpdate: {
        activeTopic: analysis.extractedInterests.includes('calcio') ? 'calcio' : 'persone',
        lastEntityDiscussed: analysis.extractedInterests[0] || 'player_info',
      },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 15. ACTIVITY
  if (analysis.intent === 'ask_activity') {
    const needHint =
      npc.needs.hunger < 42
        ? lang === 'scn'
          ? `A diri lu veru haju macari tanticchia di pitittu, pinzava di passari ô furnu.`
          : `A dire il vero ho anche un po’ di fame, pensavo di passare al panificio.`
        : npc.needs.rest < 40
        ? lang === 'scn'
          ? `Sugnu tanticchia stancu oggi, cercu na panchina pi ripusari.`
          : `Sono un po’ stanco oggi, cerco una panchina per riposare.`
        : lang === 'scn'
        ? `Mi la pigghiu chianu chianu ntô quarteri (${b.neighborhood}).`
        : `Me la prendo con calma nella mia zona (${b.neighborhood}).`;

    const prefix =
      lang === 'scn'
        ? `${pNamePrefix}ora staiu facennu chistu: ${npc.activityLabel.toLowerCase()} versu ${npc.destinationLabel}. `
        : `${pNamePrefix}adesso sto facendo questo: ${npc.activityLabel.toLowerCase()} verso ${npc.destinationLabel}. `;

    return {
      text: `${prefix}${needHint}`,
      mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
      emotion: npc.emotion,
      topic: 'quotidiano',
      language: lang,
      affinityDelta: 3,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      sessionUpdate: { activeTopic: 'quotidiano', lastEntityDiscussed: 'activity' },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 16. MEMORIES / PAST / ELDERS / MINES
  if (analysis.intent === 'ask_memories_or_past') {
    const isElder = npc.identity.role === 'piazza_elder' || npc.identity.ageGroup === 'elder';
    const textScn = isElder
      ? `${pNamePrefix}nuàutri anziani davanti â Matrici ni avemu vistu canciari tantu Riesi. ${workMemoirScn(npc)}`
      : `${pNamePrefix}campu ccà ntô quarteri (${b.neighborhood}) di sempri. ${workMemoirScn(npc)}`;
    const textIt = isElder
      ? `${pNamePrefix}noi anziani qui davanti alla Chiesa Madre ne abbiamo viste cambiare di cose a Riesi. ${b.workMemoir} ${b.lifeStory}`
      : `${pNamePrefix}${b.lifeStory} ${b.workMemoir}`;

    return {
      text: lang === 'scn' ? textScn : textIt,
      mood: 'warm',
      emotion: npc.emotion,
      topic: 'esperienze',
      language: lang,
      affinityDelta: 5,
      familiarityDelta: 6,
      behaviorIntent: 'continue',
      memorySummary: 'Ha condiviso ricordi di vita e lavoro',
      sessionUpdate: {
        activeTopic: 'esperienze',
        activeSubTopic: 'memories',
        lastEntityDiscussed: b.previousOccupation ? 'pensione' : 'occupation',
        lastReplySummary: textIt,
      },
      playerMemoryPatch: { ...memoryPatch, addTopicDiscussed: 'ricordi' },
    };
  }

  // 17. FOOTBALL
  if (analysis.intent === 'ask_football') {
    const playerLikesSoccer = pm.playerInterests.includes('calcio');
    const baseScn = playerLikesSoccer
      ? `${pNamePrefix}comu sai macari tu, lu ${npc.habits.footballTeam} fa sempri soffriri e gioia! ${footballStanceScn(npc)}`
      : footballStanceScn(npc);
    const baseIt = playerLikesSoccer
      ? `${pNamePrefix}come ben sai anche tu, col calcio non ci si annoia mai! ${b.footballStance}`
      : `${b.footballStance}`;
    const styled = styleReplyByPersonality(
      npc,
      lang === 'scn' ? baseScn : baseIt,
      lang,
      !playerLikesSoccer,
      `E tu pi chi squatra tifi?`,
      `E tu che squadra tifi?`
    );
    return {
      text: styled.text,
      mood: f.sarcasm >= 0.6 ? 'disagreeing' : 'cheerful',
      emotion: npc.emotion,
      topic: 'calcio',
      language: lang,
      affinityDelta: 4,
      familiarityDelta: 5,
      behaviorIntent: styled.behaviorIntent,
      sessionUpdate: { activeTopic: 'calcio', lastEntityDiscussed: 'calcio' },
      playerMemoryPatch: { ...memoryPatch, addTopicDiscussed: 'calcio' },
    };
  }

  // 18. WEATHER
  if (analysis.intent === 'ask_weather') {
    const picked = generateAmbientLine(npc, null, 'meteo', simHour, 'open', allProfiles, seed, languageMode);
    return {
      text: picked.text,
      mood: picked.mood,
      emotion: npc.emotion,
      topic: 'meteo',
      language: picked.language,
      affinityDelta: 3,
      familiarityDelta: 3,
      behaviorIntent: 'continue',
      sessionUpdate: { activeTopic: 'meteo', lastEntityDiscussed: 'meteo' },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 19. PEOPLE
  if (analysis.intent === 'ask_people') {
    const picked = generateAmbientLine(npc, null, 'persone', simHour, 'open', allProfiles, seed, languageMode);
    return {
      text: picked.text,
      mood: picked.mood,
      emotion: npc.emotion,
      topic: 'persone',
      language: picked.language,
      affinityDelta: 3,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      sessionUpdate: { activeTopic: 'persone', lastEntityDiscussed: 'persone' },
      playerMemoryPatch: memoryPatch,
    };
  }

  // 20. TOWN / RIESI
  if (analysis.intent === 'ask_town') {
    const textScn = `${pNamePrefix}${townOpinionScn(npc)} Spissu passu di ${npc.habits.favoritePlaceName}.`;
    const textIt = `${pNamePrefix}${b.townOpinion} Passo spesso da ${npc.habits.favoritePlaceName}.`;
    const styled = styleReplyByPersonality(
      npc,
      lang === 'scn' ? textScn : textIt,
      lang,
      true,
      `A tia ti piaci Riesi?`,
      `A te come sembra Riesi?`
    );
    return {
      text: styled.text,
      mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
      emotion: npc.emotion,
      topic: 'paese',
      language: lang,
      affinityDelta: 4,
      familiarityDelta: 5,
      behaviorIntent: styled.behaviorIntent,
      sessionUpdate: { activeTopic: 'paese', lastEntityDiscussed: 'riesi' },
      playerMemoryPatch: { ...memoryPatch, addTopicDiscussed: 'riesi' },
    };
  }

  // 21. JOKE
  if (analysis.intent === 'joke') {
    if ((p.kindness < 0.34 && rel.affinity < 10) || npc.emotion === 'rabbia') {
      return {
        text:
          lang === 'scn'
            ? `Unn’haju propriu vogghia di schirzari oggi, haju li nervi tisi!`
            : `Non ho proprio voglia di scherzare oggi, ho mille pensieri per la testa.`,
        mood: 'grumpy',
        emotion: 'frustrazione',
        topic: 'quotidiano',
        language: lang,
        affinityDelta: -2,
        familiarityDelta: 3,
        behaviorIntent: 'continue',
        sessionUpdate: { insistenceCount: nextInsistence },
        playerMemoryPatch: memoryPatch,
      };
    }
    const line = generateAmbientLine(npc, null, 'paese', simHour, 'joke', allProfiles, seed, languageMode);
    return {
      text: line.text,
      mood: 'laughing',
      emotion: 'felicita',
      topic: 'esperienze',
      language: line.language,
      affinityDelta: 7,
      familiarityDelta: 6,
      behaviorIntent: 'continue',
      memorySummary: 'Si è fatto una bella risata con il visitatore',
      playerMemoryPatch: memoryPatch,
    };
  }

  // 22. AGREE
  if (analysis.intent === 'agree') {
    const text =
      lang === 'scn'
        ? `Menu mali ca ccà nni capemu, ${pName || 'cumpà'}! Fa piaciri parrari cu cu ragiona.`
        : `Meno male che ci capiamo, ${pName || 'amico'}! Fa piacere parlare con chi ragiona.`;
    return {
      text,
      mood: 'warm',
      emotion: p.kindness >= 0.5 ? 'felicita' : 'calma',
      topic: session.activeTopic,
      language: lang,
      affinityDelta: 5,
      familiarityDelta: 4,
      behaviorIntent: 'continue',
      playerMemoryPatch: memoryPatch,
    };
  }

  // 23. GREETING
  if (analysis.intent === 'greeting') {
    const greet = generatePlayerProximityGreeting(npc, simHour, seed, simHours, languageMode);
    return {
      text: greet.text,
      mood: greet.mood,
      emotion: p.kindness >= 0.55 ? 'felicita' : npc.emotion,
      topic: 'quotidiano',
      language: greet.language,
      affinityDelta: p.kindness >= 0.45 ? 4 : 1,
      familiarityDelta: 5,
      behaviorIntent: 'continue',
      memorySummary: rel.interactionsCount === 0 ? 'Primo saluto scambiato' : undefined,
      playerMemoryPatch: memoryPatch,
    };
  }

  // 24. GENERAL CHAT — stay coherent with active topic, personality & memory!
  const activeTopic = session.activeTopic || npc.habits.favoriteTopics[0] || 'paese';
  const fallbackNameNote = pName
    ? lang === 'scn'
      ? `${pName}, `
      : `${pName}, `
    : '';
  const contextual =
    lang === 'scn'
      ? `${fallbackNameNote}capìu. Ccà nta ${b.neighborhood} nni pigghiamu li cosi cu carma: ${townOpinionScn(npc)}`
      : `${fallbackNameNote}capisco. Qui in ${b.neighborhood} prendiamo le cose con calma: ${b.townOpinion}`;

  return {
    text: contextual,
    mood: p.kindness >= 0.45 ? 'warm' : 'neutral',
    emotion: npc.emotion,
    topic: activeTopic,
    language: lang,
    affinityDelta: 3,
    familiarityDelta: 4,
    behaviorIntent: 'continue',
    sessionUpdate: { activeTopic, lastReplySummary: contextual },
    playerMemoryPatch: memoryPatch,
  };
  };

  return finalizeReply(computeReply());
}

/**
 * Compatibility wrapper preserving existing call sites while delegating to Brain 2.0.
 */
export function generateLocalPlayerDialogueReply(
  npc: NpcAiProfile,
  playerInput: string,
  requestedTopic:
    | ConversationTopic
    | 'greeting'
    | 'activity'
    | 'joke'
    | 'provoke'
    | 'apologize'
    | 'farewell',
  simHour: number,
  allProfiles: NpcAiProfile[],
  languageMode: LanguageMode = 'bilingual_scn',
  session?: ConversationSessionState
): LocalPlayerReply {
  const activeSession = session ?? createConversationSession(npc);
  return generateBrainDialogueReply(npc, playerInput, activeSession, simHour, allProfiles, languageMode, {
    requestedQuickTopic: requestedTopic,
  });
}

// --- Hybrid Server AI Integration (Rate-limited, Async, Non-blocking, Timeout-protected) ---
let lastApiCallAtMs = 0;
const apiCallTimestamps: number[] = [];

export async function requestHybridNpcDialogue(
  npc: NpcAiProfile,
  playerMessage: string,
  history: DialogueChatMessage[],
  simHour: number,
  allProfiles: NpcAiProfile[],
  languageMode: LanguageMode = 'bilingual_scn',
  session?: ConversationSessionState,
  worldContext?: {
    osm?: RiesiOsmData | null;
    worldPlaces?: WorldPlaces | null;
    npcPos?: { x: number; z: number; yaw: number };
    simTotalHours?: number;
  }
): Promise<{
  text: string;
  mood: DialogueMood;
  emotion: NpcEmotion;
  topic: ConversationTopic;
  language: 'scn' | 'it' | 'mixed';
  affinityDelta: number;
  familiarityDelta: number;
  behaviorIntent: ConversationBehaviorIntent;
  source: 'local' | 'openai' | 'gemini';
  sessionUpdate?: Partial<ConversationSessionState>;
  playerMemoryPatch?: Parameters<typeof recordPlayerMemoryUpdate>[1];
}> {
  const activeSession = session ?? createConversationSession(npc);
  const localReply = generateBrainDialogueReply(
    npc,
    playerMessage,
    activeSession,
    simHour,
    allProfiles,
    languageMode,
    {
      osm: worldContext?.osm,
      worldPlaces: worldContext?.worldPlaces,
      npcPos: worldContext?.npcPos,
      simTotalHours: worldContext?.simTotalHours,
    }
  );

  // Use deterministic local Brain 2.0 immediately for explicit farewells or rate-limit protection
  const now = Date.now();
  if (
    localReply.behaviorIntent === 'end_chat' ||
    now - lastApiCallAtMs < 1500
  ) {
    return { ...localReply, source: 'local' };
  }
  while (apiCallTimestamps.length > 0 && now - apiCallTimestamps[0] > 60000) {
    apiCallTimestamps.shift();
  }
  if (apiCallTimestamps.length >= 16) {
    return { ...localReply, source: 'local' };
  }

  lastApiCallAtMs = now;
  apiCallTimestamps.push(now);

  const pos = worldContext?.npcPos ?? {
    x: npc.identity.homeDoorX,
    z: npc.identity.homeDoorZ,
    yaw: 0,
  };
  const verifiedPlacesSummary = buildVerifiedWorldContextSummary(
    pos.x,
    pos.z,
    pos.yaw,
    worldContext?.osm,
    worldContext?.worldPlaces
  );

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch('/api/npc-dialogue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        playerMessage: playerMessage.slice(0, 320),
        simHour,
        phase: getTimeOfDayPhase(simHour),
        languageMode,
        npc: {
          name: npc.identity.fullName,
          nickname: npc.identity.nickname,
          age: npc.identity.age,
          gender: npc.identity.gender,
          ageGroup: npc.identity.ageGroup,
          occupation: npc.identity.occupation,
          role: npc.identity.role,
          emotion: npc.emotion,
          personalityLabels: npc.personalityLabels,
          backstory: npc.backstory,
          activityLabel: npc.activityLabel,
          destinationLabel: npc.destinationLabel,
          favoriteTopics: npc.habits.favoriteTopics,
          footballTeam: npc.habits.footballTeam,
          affinityWithPlayer: npc.playerRelation.affinity,
          familiarityWithPlayer: npc.playerRelation.familiarity,
          playerMemory: npc.playerMemory,
          recentMemories: npc.memories.slice(-5).map((m) => m.summary),
        },
        sessionContext: {
          activeTopic: activeSession.activeTopic,
          activeSubTopic: activeSession.activeSubTopic,
          lastEntityDiscussed: activeSession.lastEntityDiscussed,
          turnCount: activeSession.turnCount,
          insistenceCount: activeSession.insistenceCount,
        },
        verifiedWorldContext: verifiedPlacesSummary,
        history: history.slice(-8).map((h) => ({
          sender: h.sender,
          text: h.text.slice(0, 220),
        })),
      }),
    });

    if (!res.ok) {
      return { ...localReply, source: 'local' };
    }

    const data = (await res.json()) as {
      fallback?: boolean;
      reply?: string;
      emotion?: NpcEmotion;
      mood?: DialogueMood;
      behaviorIntent?: ConversationBehaviorIntent;
      topic?: ConversationTopic;
      affinityDelta?: number;
      memoryFact?: string;
      playerName?: string;
      playerInterest?: string;
      source?: 'openai' | 'gemini';
    };

    if (data.fallback || !data.reply) {
      return { ...localReply, source: 'local' };
    }

    const aiMemoryPatch: Parameters<typeof recordPlayerMemoryUpdate>[1] = {
      ...localReply.playerMemoryPatch,
      playerName: data.playerName || localReply.playerMemoryPatch?.playerName,
      addInterest: data.playerInterest || localReply.playerMemoryPatch?.addInterest,
      addFact: data.memoryFact,
    };
    if (data.playerName || data.playerInterest || data.memoryFact) {
      recordPlayerMemoryUpdate(npc, aiMemoryPatch);
    }

    return {
      text: data.reply,
      mood: data.mood || localReply.mood,
      emotion: data.emotion || localReply.emotion,
      topic: data.topic || localReply.topic,
      language: languageMode === 'it_only' ? 'it' : 'scn',
      affinityDelta:
        typeof data.affinityDelta === 'number' ? data.affinityDelta : localReply.affinityDelta,
      familiarityDelta: localReply.familiarityDelta,
      behaviorIntent: data.behaviorIntent || localReply.behaviorIntent,
      source: data.source || 'openai',
      sessionUpdate: {
        ...localReply.sessionUpdate,
        activeTopic: data.topic || localReply.topic,
      },
      playerMemoryPatch: aiMemoryPatch,
    };
  } catch {
    return { ...localReply, source: 'local' };
  } finally {
    window.clearTimeout(timeout);
  }
}
