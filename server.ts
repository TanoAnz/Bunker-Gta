import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

interface RateBucket {
  count: number;
  resetAt: number;
}

const ipRateLimits = new Map<string, RateBucket>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const existing = ipRateLimits.get(ip);
  if (!existing || now > existing.resetAt) {
    ipRateLimits.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  if (existing.count >= 25) {
    return true;
  }
  existing.count += 1;
  return false;
}

const VALID_EMOTIONS = new Set([
  'calma',
  'felicita',
  'tristezza',
  'rabbia',
  'paura',
  'sorpresa',
  'frustrazione',
]);

const VALID_MOODS = new Set([
  'warm',
  'cheerful',
  'neutral',
  'curious',
  'grumpy',
  'disagreeing',
  'laughing',
]);

const VALID_INTENTS = new Set(['continue', 'ask_question', 'end_chat']);

const VALID_TOPICS = new Set([
  'meteo',
  'calcio',
  'quotidiano',
  'paese',
  'persone',
  'esperienze',
]);

interface DialogueRequestBody {
  playerMessage?: unknown;
  simHour?: unknown;
  phase?: unknown;
  languageMode?: unknown;
  npc?: {
    name?: string;
    nickname?: string;
    age?: number;
    gender?: string;
    ageGroup?: string;
    occupation?: string;
    role?: string;
    emotion?: string;
    personalityLabels?: string[];
    backstory?: {
      yearsInOccupation?: number;
      previousOccupation?: string;
      enjoyedOccupation?: boolean;
      workMemoir?: string;
      neighborhood?: string;
      lifeStory?: string;
      townOpinion?: string;
      footballStance?: string;
      hobbies?: string[];
    };
    activityLabel?: string;
    destinationLabel?: string;
    favoriteTopics?: string[];
    footballTeam?: string;
    affinityWithPlayer?: number;
    familiarityWithPlayer?: number;
    playerMemory?: {
      playerName?: string;
      playerOccupation?: string;
      playerInterests?: string[];
      playerOrigin?: string;
      promises?: string[];
      factsLearned?: string[];
      pastDisputes?: number;
      lastDisputeReason?: string;
    };
    recentMemories?: string[];
  };
  sessionContext?: {
    activeTopic?: string;
    activeSubTopic?: string;
    lastEntityDiscussed?: string;
    turnCount?: number;
    insistenceCount?: number;
  };
  verifiedWorldContext?: string;
  history?: Array<{ sender?: string; text?: string }>;
}

interface StructuredNpcJson {
  reply: string;
  emotion: string;
  mood: string;
  behaviorIntent: string;
  topic: string;
  affinityDelta: number;
  memoryFact?: string;
  playerName?: string;
  playerInterest?: string;
}

function validateStructuredReply(
  rawText: string,
  fallbackEmotion: string,
  fallbackTopic: string
): StructuredNpcJson | null {
  try {
    const clean = rawText
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(clean) as Record<string, unknown>;
    const reply = typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 420) : '';
    if (!reply) return null;

    const emotion =
      typeof parsed.emotion === 'string' && VALID_EMOTIONS.has(parsed.emotion)
        ? parsed.emotion
        : VALID_EMOTIONS.has(fallbackEmotion)
        ? fallbackEmotion
        : 'calma';

    const mood =
      typeof parsed.mood === 'string' && VALID_MOODS.has(parsed.mood) ? parsed.mood : 'neutral';

    const behaviorIntent =
      typeof parsed.behaviorIntent === 'string' && VALID_INTENTS.has(parsed.behaviorIntent)
        ? parsed.behaviorIntent
        : 'continue';

    const topic =
      typeof parsed.topic === 'string' && VALID_TOPICS.has(parsed.topic)
        ? parsed.topic
        : VALID_TOPICS.has(fallbackTopic)
        ? fallbackTopic
        : 'paese';

    const rawDelta = typeof parsed.affinityDelta === 'number' ? parsed.affinityDelta : 2;
    const affinityDelta = Math.max(-15, Math.min(10, Math.round(rawDelta)));

    const memoryFact =
      typeof parsed.memoryFact === 'string' && parsed.memoryFact.trim()
        ? parsed.memoryFact.trim().slice(0, 80)
        : undefined;
    const playerName =
      typeof parsed.playerName === 'string' && /^[A-Za-zÀ-Üà-ü]{2,20}$/.test(parsed.playerName.trim())
        ? parsed.playerName.trim()
        : undefined;
    const playerInterest =
      typeof parsed.playerInterest === 'string' && parsed.playerInterest.trim()
        ? parsed.playerInterest.trim().slice(0, 32)
        : undefined;

    return {
      reply,
      emotion,
      mood,
      behaviorIntent,
      topic,
      affinityDelta,
      memoryFact,
      playerName,
      playerInterest,
    };
  } catch {
    return null;
  }
}

function buildNpcSystemPrompt(body: DialogueRequestBody): string {
  const npc = body.npc || {};
  const traits = Array.isArray(npc.personalityLabels) ? npc.personalityLabels.join(', ') : 'varia';
  const memories =
    Array.isArray(npc.recentMemories) && npc.recentMemories.length > 0
      ? npc.recentMemories.join(' | ')
      : 'nessun ricordo recente particolare';
  const simHour = typeof body.simHour === 'number' ? body.simHour : 10.5;
  const h = Math.floor(((simHour % 24) + 24) % 24);
  const m = Math.round((simHour - Math.floor(simHour)) * 60);
  const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const langMode = String(body.languageMode || 'bilingual_scn');
  const langDirective =
    langMode === 'it_only'
      ? `Lingua: rispondi in italiano naturale.`
      : langMode === 'scn_only'
      ? `Lingua: rispondi esclusivamente in siciliano centrale/nisseno autentico e comprensibile (zona Riesi/Caltanissetta).`
      : npc.ageGroup === 'young'
      ? `Lingua: siciliano di Riesi/nisseno come lingua principale alternato naturalmente con italiano giovanile.`
      : `Lingua: principalmente siciliano autentico di Riesi/Caltanissetta (espressioni naturali senza inventare parole inesistenti), con italiano secondario solo dove utile.`;

  const bs = npc.backstory || {};
  const pm = npc.playerMemory || {};
  const sess = body.sessionContext || {};

  const playerFacts = [
    pm.playerName ? `Nome visitatore: ${pm.playerName}` : null,
    pm.playerOccupation ? `Lavoro visitatore: ${pm.playerOccupation}` : null,
    Array.isArray(pm.playerInterests) && pm.playerInterests.length > 0
      ? `Interessi visitatore: ${pm.playerInterests.join(', ')}`
      : null,
    pm.pastDisputes && pm.pastDisputes > 0
      ? `Litigi passati: ${pm.pastDisputes} (${pm.lastDisputeReason || 'tensione'})`
      : null,
    Array.isArray(pm.factsLearned) && pm.factsLearned.length > 0
      ? `Fatti memorizzati: ${pm.factsLearned.join('; ')}`
      : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return [
    `Sei ${npc.name || 'un abitante'}${npc.nickname ? ` (detto "${npc.nickname}")` : ''}, ${npc.age || 45} anni, ${npc.occupation || 'cittadino'} di Riesi (Caltanissetta, Sicilia).`,
    `Tratti caratteriali vincolanti: ${traits}. Emozione attuale: ${npc.emotion || 'calma'}. Squadra: ${npc.footballTeam || 'Palermo'}.`,
    `Storia personale reale (non contraddirla mai): ${bs.yearsInOccupation ? `anni nel ruolo attuale: ${bs.yearsInOccupation}; ` : ''}${bs.previousOccupation ? `lavoro precedente: ${bs.previousOccupation}; ` : ''}${bs.workMemoir || ''} Quartiere: ${bs.neighborhood || 'centro'}. Opinione sul paese: ${bs.townOpinion || ''}`,
    `Orario: ${timeStr} (${String(body.phase || 'mattina')}). Attività: ${npc.activityLabel || 'in giro'} verso ${npc.destinationLabel || 'il centro'}.`,
    `Relazione col visitatore: familiarità ${npc.familiarityWithPlayer ?? 0}/100, affinità ${npc.affinityWithPlayer ?? 0}/100. ${playerFacts || 'Prima conoscenza.'}`,
    `Ricordi recenti: ${memories}.`,
    `Contesto conversazione in corso: argomento "${sess.activeTopic || 'paese'}", sotto-tema "${sess.lastEntityDiscussed || 'nessuno'}", turno ${sess.turnCount ?? 0}, insistenza visitatore ${sess.insistenceCount ?? 0}.`,
    body.verifiedWorldContext
      ? `Luoghi reali verificati vicino a te (usa SOLO questi per indicazioni, non inventare strade o negozi):\n${body.verifiedWorldContext}`
      : '',
    `REGOLE RIGIDE:`,
    `1) Comprendi esattamente la domanda e rispondi in modo coerente al filo del discorso (se chiede "da quanto tempo?", "ti piaceva?", "perché?", resta sullo stesso tema!).`,
    `2) Se il giocatore chiede qualcosa che non sai o un luogo/fatto inventato o privato che non puoi sapere, dì chiaramente che non lo sai ("Unn'u sacciu / Non lo so") senza inventare.`,
    `3) Se sei scontroso/nervoso e il visitatore insiste o provoca, innervosisciti coerentemente e usa behaviorIntent="end_chat" per chiudere la conversazione.`,
    `4) Rispondi in massimo 2-3 frasi brevi e naturali. ${langDirective}`,
    `5) Restituisci SOLO JSON valido con campi: reply, emotion (calma|felicita|tristezza|rabbia|paura|sorpresa|frustrazione), mood (warm|cheerful|neutral|curious|grumpy|disagreeing|laughing), behaviorIntent (continue|ask_question|end_chat), topic (meteo|calcio|quotidiano|paese|persone|esperienze), affinityDelta (-15..10), e opzionalmente memoryFact, playerName, playerInterest.`,
  ]
    .filter(Boolean)
    .join('\n');
}

const RIESI_OSM_BBOX = '37.2695,14.0641,37.2993,14.1015';
const RIESI_OSM_QUERY = `
[out:json][timeout:40][bbox:${RIESI_OSM_BBOX}];
(
  way["building"];
  relation["building"];
  way["highway"];
  way["place"="square"];
  way["leisure"~"^(park|garden)$"];
  way["landuse"="grass"];
  node["amenity"];
  node["shop"];
  node["historic"];
  node["tourism"];
  node["place"];
  way["amenity"];
  way["shop"];
  way["historic"];
);
out body;
>;
out skel qt;
`.trim();

const SERVER_OVERPASS_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OSM_CACHE_FILE = '/tmp/riesi-osm-cache.json';
const OSM_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let osmMemoryCache: { rawJson: string; fetchedAt: number } | null = null;
let osmInFlight: Promise<string> | null = null;

async function fetchRiesiOsmFromMirrors(): Promise<string> {
  const errors: string[] = [];

  for (const endpoint of SERVER_OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json, */*',
          'User-Agent': 'Riesi3DOpenWorld/1.0 (https://openstreetmap.org)',
        },
        body: `data=${encodeURIComponent(RIESI_OSM_QUERY)}`,
        signal: AbortSignal.timeout(28000),
      });

      if (!response.ok) {
        errors.push(`${endpoint}: HTTP ${response.status}`);
        continue;
      }

      const rawText = await response.text();
      if (!rawText.trim().startsWith('{')) {
        errors.push(`${endpoint}: non-JSON response`);
        continue;
      }

      const parsed = JSON.parse(rawText) as { elements?: unknown[] };
      if (!parsed || !Array.isArray(parsed.elements) || parsed.elements.length < 50) {
        errors.push(`${endpoint}: empty elements`);
        continue;
      }

      osmMemoryCache = { rawJson: rawText, fetchedAt: Date.now() };
      try {
        await fs.promises.writeFile(OSM_CACHE_FILE, rawText, 'utf8');
      } catch {
        // Disk cache is best-effort
      }
      return rawText;
    } catch (err) {
      errors.push(`${endpoint}: ${err instanceof Error ? err.message : 'fetch failed'}`);
    }
  }

  try {
    if (fs.existsSync(OSM_CACHE_FILE)) {
      const cached = await fs.promises.readFile(OSM_CACHE_FILE, 'utf8');
      const parsed = JSON.parse(cached) as { elements?: unknown[] };
      if (parsed && Array.isArray(parsed.elements) && parsed.elements.length >= 50) {
        osmMemoryCache = { rawJson: cached, fetchedAt: Date.now() };
        return cached;
      }
    }
  } catch {
    // Ignore stale disk cache read error
  }

  throw new Error(errors.join(' | ') || 'Overpass mirrors unavailable');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '48kb' }));

  app.get('/api/osm-riesi', async (_req, res) => {
    try {
      const now = Date.now();
      if (osmMemoryCache && now - osmMemoryCache.fetchedAt < OSM_CACHE_TTL_MS) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=1800');
        res.send(osmMemoryCache.rawJson);
        return;
      }

      if (!osmInFlight) {
        osmInFlight = fetchRiesiOsmFromMirrors().finally(() => {
          osmInFlight = null;
        });
      }

      const rawJson = await osmInFlight;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(rawJson);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Impossibile contattare OpenStreetMap',
      });
    }
  });

  app.post('/api/npc-dialogue', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'local';
    if (isRateLimited(clientIp)) {
      res.status(429).json({ fallback: true, reason: 'rate_limited' });
      return;
    }

    const body = (req.body || {}) as DialogueRequestBody;
    const playerMessage =
      typeof body.playerMessage === 'string' ? body.playerMessage.trim().slice(0, 320) : '';
    if (!playerMessage) {
      res.status(400).json({ fallback: true, reason: 'empty_message' });
      return;
    }

    const openAiKey = process.env.OPENAI_API_KEY?.trim();
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    if (!openAiKey && !geminiKey) {
      res.json({ fallback: true, reason: 'no_api_key' });
      return;
    }

    const systemPrompt = buildNpcSystemPrompt(body);
    const fallbackEmotion = String(body.npc?.emotion || 'calma');
    const fallbackTopic = String(body.sessionContext?.activeTopic || 'paese');
    const historyMsgs = Array.isArray(body.history)
      ? body.history.slice(-8).map((h) => ({
          role: h.sender === 'player' ? ('user' as const) : ('assistant' as const),
          content: String(h.text || '').slice(0, 220),
        }))
      : [];

    if (openAiKey) {
      try {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openAiKey}`,
          },
          signal: AbortSignal.timeout(4500),
          body: JSON.stringify({
            model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
            temperature: 0.7,
            max_tokens: 240,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              ...historyMsgs,
              { role: 'user', content: playerMessage },
            ],
          }),
        });

        if (response.ok) {
          const data = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const rawReply = data.choices?.[0]?.message?.content?.trim();
          const validated = rawReply
            ? validateStructuredReply(rawReply, fallbackEmotion, fallbackTopic)
            : null;
          if (validated) {
            res.json({
              fallback: false,
              ...validated,
              source: 'openai',
            });
            return;
          }
        }
      } catch {
        // Fall through cleanly to Gemini or local Brain 2.0
      }
    }

    if (geminiKey) {
      try {
        const ai = new GoogleGenAI({
          apiKey: geminiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const prompt = `${systemPrompt}\n\nConversazione recente:\n${historyMsgs
          .map((m) => `${m.role === 'user' ? 'Visitatore' : 'Abitante'}: ${m.content}`)
          .join('\n')}\nVisitatore: ${playerMessage}`;

        const result = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  reply: { type: Type.STRING },
                  emotion: { type: Type.STRING },
                  mood: { type: Type.STRING },
                  behaviorIntent: { type: Type.STRING },
                  topic: { type: Type.STRING },
                  affinityDelta: { type: Type.INTEGER },
                  memoryFact: { type: Type.STRING },
                  playerName: { type: Type.STRING },
                  playerInterest: { type: Type.STRING },
                },
                required: ['reply', 'emotion', 'mood', 'behaviorIntent', 'topic', 'affinityDelta'],
              },
            },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), 4500)
          ),
        ]);

        const rawReply = result.text?.trim();
        const validated = rawReply
          ? validateStructuredReply(rawReply, fallbackEmotion, fallbackTopic)
          : null;
        if (validated) {
          res.json({
            fallback: false,
            ...validated,
            source: 'gemini',
          });
          return;
        }
      } catch {
        // Fall back cleanly
      }
    }

    res.json({ fallback: true, reason: 'upstream_unavailable' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`Riesi 3D Open World server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
