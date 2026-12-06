import {
  LanguageMode,
  NpcAiProfile,
  NpcEmotion,
  SicilianDictionaryCategory,
  SicilianDictionaryEntry,
} from './npcTypes';

const CUSTOM_DICT_STORAGE_KEY = 'riesi_3d_custom_sicilian_dict_v1';

/**
 * Base linguistica siciliana centrale / nissena con parallelo italiano.
 * Le voci predefinite sono etichettate 'standard_sicilian' per trasparenza;
 * eventuali varianti locali verificate di Riesi possono essere aggiunte
 * dall'utente tramite l'editor ('custom_riesi') salvato in localStorage.
 */
export const BASE_SICILIAN_DICTIONARY: SicilianDictionaryEntry[] = [
  // --- SALUTI ---
  {
    id: 'sal-1',
    category: 'saluti',
    sicilian: 'Sabbinirica, {name}! Comu ti la passi oggi?',
    italian: 'Buongiorno, {name}! Come te la passi oggi?',
    register: 'anziani',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
    notes: 'Saluto tradizionale rispettoso siciliano',
  },
  {
    id: 'sal-2',
    category: 'saluti',
    sicilian: 'Bongiornu, {name}! Chi si dici di bonu ô paisi?',
    italian: 'Buongiorno, {name}! Che si dice di bello in paese?',
    register: 'neutro',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'sal-3',
    category: 'saluti',
    sicilian: 'Bona sira, cumpà! Scinnisti a fari dui passi â chiazza?',
    italian: 'Buonasera, amico! Sei sceso a fare due passi in piazza?',
    register: 'neutro',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'sal-4',
    category: 'saluti',
    sicilian: 'Oh {name}, chi piaciri vìdiri a tia ccà!',
    italian: 'Oh {name}, che piacere vederti qui!',
    register: 'neutro',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'sal-5',
    category: 'saluti',
    sicilian: 'Ehilà {name}, tuttu a postu? Sempri ccà nni trovi!',
    italian: 'Ehilà {name}, tutto a posto? Ci si ritrova sempre qui!',
    register: 'giovani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'sal-6',
    category: 'saluti',
    sicilian: 'Statti bonu, {name}, nni videmu cchiù tardu!',
    italian: 'Stammi bene, {name}, ci vediamo più tardi!',
    register: 'neutro',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },

  // --- METEO ---
  {
    id: 'met-1',
    category: 'meteo',
    sicilian: 'Chista jurnata è na maravigghia, si vidi pulitu finu ê munti!',
    italian: 'Che giornata limpida oggi, si vedono chiaramente le colline intorno!',
    register: 'neutro',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'met-2',
    category: 'meteo',
    sicilian: 'Cu stu vinticeddu friscu si sta propriu beni ô Sagratu.',
    italian: 'Con questo venticello fresco si sta proprio bene al Sagrato.',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'met-3',
    category: 'meteo',
    sicilian: 'Oggi fa càudu forti, macari li lucèrtuli cèrcanu l’umbra!',
    italian: 'Oggi fa proprio caldo, pure le lucertole cercano l’ombra!',
    register: 'neutro',
    emotionHint: 'frustrazione',
    origin: 'standard_sicilian',
  },
  {
    id: 'met-4',
    category: 'meteo',
    sicilian: 'Versu sira gira lu ventu di sciroccu, sientu l’aria pisanti.',
    italian: 'Verso sera gira lo scirocco, si sente l’aria più pesante.',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },

  // --- CALCIO ---
  {
    id: 'cal-1',
    category: 'calcio',
    sicilian: 'La vidisti duminica la partita dû {team}? C’è di soffriri finu ô novantesimu!',
    italian: 'Hai visto domenica la partita del {team}? C’è da soffrire fino al novantesimo!',
    register: 'neutro',
    emotionHint: 'sorpresa',
    origin: 'standard_sicilian',
  },
  {
    id: 'cal-2',
    category: 'calcio',
    sicilian: 'Ma chi dicennu sì?! Ddu rigori era nettu quantu na casa!',
    italian: 'Ma cosa stai dicendo?! Quel rigore era netto come una casa!',
    register: 'teso',
    emotionHint: 'rabbia',
    origin: 'standard_sicilian',
  },
  {
    id: 'cal-3',
    category: 'calcio',
    sicilian: 'A stu puntu macari lu parrinu joca megghiu di l’attaccu dû {team}!',
    italian: 'A questo punto pure il parroco gioca meglio dell’attacco del {team}!',
    register: 'anziani',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'cal-4',
    category: 'calcio',
    sicilian: 'L’annu chistu lu {team} havi bisognu di cchiù curaggiu a mità campu.',
    italian: 'Quest’anno il {team} ha bisogno di più grinta a centrocampo.',
    register: 'neutro',
    emotionHint: 'frustrazione',
    origin: 'standard_sicilian',
  },

  // --- PIAZZA CHIESA MADRE & ANZIANI ---
  {
    id: 'pia-1',
    category: 'piazza',
    sicilian: 'Ccà davanti â Matrici nni canuscemu tutti di quannu èramu picciriddi.',
    italian: 'Qui davanti alla Chiesa Madre ci conosciamo tutti fin da bambini.',
    register: 'anziani',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'pia-2',
    category: 'piazza',
    sicilian: 'Nta chiazza Garibbaldi c’è sempri movimentu tra li bancareddi, li bar e la genti.',
    italian: 'In Piazza Garibaldi c’è sempre vita tra i dehors, i bar e la gente che passa.',
    register: 'neutro',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'pia-3',
    category: 'piazza',
    sicilian: 'Ai tempi di la vinnigna nta li campagni di Riesi si partìa a l’arba cantannu.',
    italian: 'Ai tempi della vendemmia nelle campagne di Riesi si partiva all’alba cantando.',
    register: 'anziani',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'pia-4',
    category: 'piazza',
    sicilian: 'Mio patri travagghiava versu Trabia Tallarita: ni avìa di cunti di fari!',
    italian: 'Mio padre lavorava verso la miniera di Trabia Tallarita: ne aveva di storie da raccontare!',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },

  // --- TRAFFICO & STRADA ---
  {
    id: 'trf-1',
    category: 'traffico',
    sicilian: 'Accura cu ssa màchina! Sta strata unn’è na pista!',
    italian: 'Attento con questa macchina! Questa strada non è una pista!',
    register: 'teso',
    emotionHint: 'rabbia',
    origin: 'standard_sicilian',
  },
  {
    id: 'trf-2',
    category: 'traffico',
    sicilian: 'Mi fici spagnari! Passau troppu vicinu ô marciapedi!',
    italian: 'Mi ha fatto spaventare! È passato troppo vicino al marciapiede!',
    register: 'teso',
    emotionHint: 'paura',
    origin: 'standard_sicilian',
  },
  {
    id: 'trf-3',
    category: 'traffico',
    sicilian: 'Ogni matina sempri lu stissu trafficu ô Cursu, unn’si pò caminari cchiù!',
    italian: 'Ogni mattina sempre lo stesso traffico sul Corso, non si riesce a passare!',
    register: 'teso',
    emotionHint: 'frustrazione',
    origin: 'standard_sicilian',
  },
  {
    id: 'trf-4',
    category: 'traffico',
    sicilian: 'E fermati ô simàforu! Unn’è ca semu tutti di pressa?',
    italian: 'Fermati al semaforo! Non è che possiamo passare tutti insieme!',
    register: 'teso',
    emotionHint: 'rabbia',
    origin: 'standard_sicilian',
  },
  {
    id: 'trf-5',
    category: 'traffico',
    sicilian: 'Mizzica, chi frinata! Pi picca unn’si tuppàvanu ddà all’incrociu.',
    italian: 'Accidenti che frenata! Per poco non si toccavano lì all’incrocio.',
    register: 'neutro',
    emotionHint: 'sorpresa',
    origin: 'standard_sicilian',
  },

  // --- LITI, RABBIA E PROTESTE ---
  {
    id: 'lit-1',
    category: 'lite',
    sicilian: 'Ma chi stai dicennu, {name}?! Unn’è affattu veru, sinti a mia!',
    italian: 'Ma cosa stai dicendo, {name}?! Non è affatto vero, ascoltami!',
    register: 'teso',
    emotionHint: 'rabbia',
    origin: 'standard_sicilian',
  },
  {
    id: 'lit-2',
    category: 'lite',
    sicilian: 'Talìa unn’è chi metti li pedi! Mi dasti na spinta!',
    italian: 'Guarda dove metti i piedi! Mi hai spintonato!',
    register: 'teso',
    emotionHint: 'rabbia',
    origin: 'standard_sicilian',
  },
  {
    id: 'lit-3',
    category: 'lite',
    sicilian: 'Lassa pèrdiri, {name}, tu vidi sempri sulu chiddu chi ti cumveni!',
    italian: 'Lascia stare, {name}, tu vedi sempre solo quello che ti conviene!',
    register: 'teso',
    emotionHint: 'frustrazione',
    origin: 'standard_sicilian',
  },
  {
    id: 'lit-4',
    category: 'lite',
    sicilian: 'Cu mia stu tonu unn’attacca! Porta rispettu quannu parli!',
    italian: 'Con me questo tono non attacca! Porta rispetto quando parli!',
    register: 'teso',
    emotionHint: 'rabbia',
    origin: 'standard_sicilian',
  },
  {
    id: 'lit-5',
    category: 'lite',
    sicilian: 'Uffà, oggi unn’è jurnata bona... mi fannu pèrdiri la pacenzia!',
    italian: 'Uffa, oggi non è giornata... mi fanno perdere la pazienza!',
    register: 'teso',
    emotionHint: 'frustrazione',
    origin: 'standard_sicilian',
  },
  {
    id: 'lit-6',
    category: 'lite',
    sicilian: 'Mi vieni lu scantu cu tuttu stu baccanu ccà nta strata.',
    italian: 'Mi mette agitazione tutto questo baccano qui in strada.',
    register: 'neutro',
    emotionHint: 'paura',
    origin: 'standard_sicilian',
  },

  // --- SCUSE & MEDIAZIONE ---
  {
    id: 'scu-1',
    category: 'scuse',
    sicilian: 'Càrmati, càrmati... unn’c’è bisognu di sciarriàrisi pi nenti.',
    italian: 'Calma, calma... non c’è bisogno di litigare per niente.',
    register: 'neutro',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'scu-2',
    category: 'scuse',
    sicilian: 'Scusami, cumpà, avìa la testa nta l’aria e parrai troppu forti.',
    italian: 'Scusami, amico, avevo la testa altrove e ho alzato troppo la voce.',
    register: 'neutro',
    emotionHint: 'tristezza',
    origin: 'standard_sicilian',
  },
  {
    id: 'scu-3',
    category: 'scuse',
    sicilian: 'Va beni, facemu paci: ccà ô paisi nni vulimu beni tutti.',
    italian: 'Va bene, facciamo pace: qui in paese ci rispettiamo tutti.',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'scu-4',
    category: 'scuse',
    sicilian: 'Mancu mali ca passau u spaventu, pigghiamuni nu cafè e unn’ci pinzamu cchiù.',
    italian: 'Meno male che è passato lo spavento, prendiamoci un caffè e non pensiamoci più.',
    register: 'neutro',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },

  // --- QUOTIDIANO ---
  {
    id: 'quo-1',
    category: 'quotidiano',
    sicilian: 'Stamatina pigghiai lu pani càudu ô furnu dû Cursu, profumava tutta la strata.',
    italian: 'Stamattina ho preso il pane caldo al panificio sul Corso, profumava tutta la via.',
    register: 'neutro',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'quo-2',
    category: 'quotidiano',
    sicilian: 'Doppu manciari mi riposu menz’ura supra na panchina â Villa.',
    italian: 'Dopo pranzo mi riposo mezz’ora su una panchina alla Villa Comunale.',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'quo-3',
    category: 'quotidiano',
    sicilian: 'Oggi mi sientu tanticchia stancu, fazzu dui passi chianu chianu.',
    italian: 'Oggi mi sento un po’ giù e stanco, faccio due passi piano piano.',
    register: 'neutro',
    emotionHint: 'tristezza',
    origin: 'standard_sicilian',
  },
  {
    id: 'quo-4',
    category: 'quotidiano',
    sicilian: 'Tra na cumissioni e nu cafè ô bar, la jurnata vola senza addunàrisinni.',
    italian: 'Tra una commissione e un caffè al bar, la giornata vola senza accorgersene.',
    register: 'neutro',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },

  // --- PROVERBI & SAGGEZZA ---
  {
    id: 'prv-1',
    category: 'proverbi',
    sicilian: 'Cu va chianu va sanu e arriva luntanu.',
    italian: 'Chi va piano va sano e arriva lontano.',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
  {
    id: 'prv-2',
    category: 'proverbi',
    sicilian: 'A genti di paisi si canusci dû salutu di la matina.',
    italian: 'La gente di paese si riconosce dal saluto del mattino.',
    register: 'anziani',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'prv-3',
    category: 'proverbi',
    sicilian: 'Doppu la timpesta veni sempri lu suli.',
    italian: 'Dopo la tempesta torna sempre il sereno.',
    register: 'anziani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },

  // --- GIOVANI / BILINGUE ---
  {
    id: 'gio-1',
    category: 'giovani',
    sicilian: 'Oh fra, stasira nni videmu ô Cursu doppu li setti, va beni?',
    italian: 'Ehi, stasera ci vediamo sul Corso dopo le sette, va bene?',
    register: 'giovani',
    emotionHint: 'felicita',
    origin: 'standard_sicilian',
  },
  {
    id: 'gio-2',
    category: 'giovani',
    sicilian: 'Mizzica, quantu genti c’è oggi nta chiazza! Pari festa!',
    italian: 'Wow, quanta gente c’è oggi in piazza! Sembra festa!',
    register: 'giovani',
    emotionHint: 'sorpresa',
    origin: 'standard_sicilian',
  },
  {
    id: 'gio-3',
    category: 'giovani',
    sicilian: 'Stamatina fazzu sveltu li cosi, ca poi vogghiu iri ô Belvedere.',
    italian: 'Stamattina sbrigo veloce le faccende, che poi voglio andare al Belvedere.',
    register: 'giovani',
    emotionHint: 'calma',
    origin: 'standard_sicilian',
  },
];

let cachedCustomEntries: SicilianDictionaryEntry[] | null = null;

export function loadCustomDictionaryEntries(): SicilianDictionaryEntry[] {
  if (cachedCustomEntries) return cachedCustomEntries;
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      cachedCustomEntries = [];
      return cachedCustomEntries;
    }
    const raw = window.localStorage.getItem(CUSTOM_DICT_STORAGE_KEY);
    if (!raw) {
      cachedCustomEntries = [];
      return cachedCustomEntries;
    }
    const parsed = JSON.parse(raw) as SicilianDictionaryEntry[];
    cachedCustomEntries = Array.isArray(parsed)
      ? parsed.filter((e) => e && typeof e.id === 'string' && typeof e.sicilian === 'string')
      : [];
    return cachedCustomEntries;
  } catch {
    cachedCustomEntries = [];
    return cachedCustomEntries;
  }
}

export function saveCustomDictionaryEntries(entries: SicilianDictionaryEntry[]): void {
  cachedCustomEntries = entries;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CUSTOM_DICT_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getAllDictionaryEntries(): SicilianDictionaryEntry[] {
  const custom = loadCustomDictionaryEntries();
  const byId = new Map<string, SicilianDictionaryEntry>();
  for (const base of BASE_SICILIAN_DICTIONARY) {
    byId.set(base.id, base);
  }
  for (const item of custom) {
    byId.set(item.id, { ...item, origin: 'custom_riesi' });
  }
  return Array.from(byId.values());
}

export function addOrUpdateDictionaryEntry(
  entry: Omit<SicilianDictionaryEntry, 'origin'>
): SicilianDictionaryEntry[] {
  const custom = loadCustomDictionaryEntries().filter((e) => e.id !== entry.id);
  const next: SicilianDictionaryEntry[] = [
    ...custom,
    { ...entry, origin: 'custom_riesi' },
  ];
  saveCustomDictionaryEntries(next);
  return getAllDictionaryEntries();
}

export function deleteCustomDictionaryEntry(id: string): SicilianDictionaryEntry[] {
  const next = loadCustomDictionaryEntries().filter((e) => e.id !== id);
  saveCustomDictionaryEntries(next);
  return getAllDictionaryEntries();
}

export function getDictionaryCategoryLabel(category: SicilianDictionaryCategory): string {
  switch (category) {
    case 'saluti':
      return 'Saluti';
    case 'meteo':
      return 'Tempo & Clima';
    case 'calcio':
      return 'Calcio';
    case 'piazza':
      return 'Piazza & Paese';
    case 'traffico':
      return 'Traffico & Strada';
    case 'lite':
      return 'Rabbia & Liti';
    case 'scuse':
      return 'Scuse & Pace';
    case 'quotidiano':
      return 'Quotidiano';
    case 'proverbi':
      return 'Proverbi';
    case 'giovani':
      return 'Giovani';
  }
}

/**
 * Determina se il parlante usa siciliano o italiano in base a:
 * - modalità linguistica scelta dall'utente (Siciliano predefinito, Solo Siciliano, Solo Italiano)
 * - età (gli anziani parlano quasi sempre siciliano; i giovani alternano più spesso)
 * - emozione (rabbia/spavento portano più spontaneamente al dialetto siciliano)
 */
export function resolveSpeechLanguage(
  profile: NpcAiProfile,
  languageMode: LanguageMode,
  emotion: NpcEmotion,
  seed: number
): 'scn' | 'it' {
  if (languageMode === 'scn_only') return 'scn';
  if (languageMode === 'it_only') return 'it';

  // Bilingual Sicilian-primary mode:
  // Elders / Piazza Chiesa Madre: ~88% Sicilian
  // Adults: ~74% Sicilian
  // Young: ~50% Sicilian, 50% Italian alternation
  let sicilianProb =
    profile.identity.ageGroup === 'elder' || profile.identity.role === 'piazza_elder'
      ? 0.88
      : profile.identity.ageGroup === 'adult'
      ? 0.74
      : 0.5;

  if (emotion === 'rabbia' || emotion === 'paura' || emotion === 'frustrazione') {
    sicilianProb = Math.min(0.96, sicilianProb + 0.14);
  }
  if (profile.personality.curiosity > 0.75 && profile.identity.ageGroup !== 'elder') {
    sicilianProb = Math.max(0.42, sicilianProb - 0.08);
  }

  const roll = (Math.sin(seed * 41.73 + profile.identity.id * 3.19) + 1) * 0.5;
  return roll <= sicilianProb ? 'scn' : 'it';
}

export function pickLocalizedDictionarySpeech(
  category: SicilianDictionaryCategory,
  profile: NpcAiProfile,
  languageMode: LanguageMode,
  emotion: NpcEmotion,
  seed: number,
  tokens: { name?: string; team?: string } = {}
): {
  id: string;
  text: string;
  language: 'scn' | 'it';
  entry: SicilianDictionaryEntry;
} {
  const all = getAllDictionaryEntries();
  let candidates = all.filter((e) => e.category === category);
  if (candidates.length === 0) candidates = all;

  // Prefer entries matching speaker age register or current emotion
  const scored = candidates.map((entry) => {
    let w = 1;
    if (entry.origin === 'custom_riesi') w += 2.2;
    if (entry.emotionHint === emotion) w += 2.5;
    if (profile.identity.ageGroup === 'elder' && entry.register === 'anziani') w += 1.8;
    if (profile.identity.ageGroup === 'young' && entry.register === 'giovani') w += 1.8;
    if (profile.recentLineIds.includes(`dict:${entry.id}`)) w *= 0.12;
    return { entry, w };
  });

  scored.sort((a, b) => b.w - a.w);
  const top = scored.slice(0, Math.min(3, scored.length));
  const idx = Math.abs(Math.floor(seed * 97)) % top.length;
  const chosen = top[idx].entry;

  profile.recentLineIds.push(`dict:${chosen.id}`);
  if (profile.recentLineIds.length > 18) profile.recentLineIds.shift();

  const lang = resolveSpeechLanguage(profile, languageMode, emotion, seed);
  let text = lang === 'scn' ? chosen.sicilian : chosen.italian;

  const targetName = tokens.name || 'cumpà';
  const team = tokens.team || profile.habits.footballTeam || 'Palermo';
  text = text.replace(/\{name\}/g, targetName).replace(/\{team\}/g, team);

  return { id: chosen.id, text, language: lang, entry: chosen };
}
