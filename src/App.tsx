import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Download,
  Eye,
  Footprints,
  MapPin,
  Search,
  Sun,
  CloudFog,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Users,
  MessageCircle,
  Pause,
  Play,
  Send,
  X,
  Save,
  RefreshCw,
  Navigation,
  Sparkles,
  Car,
  Languages,
  BookOpen,
  Plus,
  Trash2,
  Camera,
  Building2,
  ExternalLink,
} from 'lucide-react';
import { fetchRiesiTerrain, TerrainModel } from './riesi/geo';
import {
  BuildingStyle,
  fetchRiesiOsmData,
  PointOfInterest,
  RiesiOsmData,
  ShopKind,
} from './riesi/osm';
import {
  fetchRiesiRealPhotos,
  RealPhotoPoint,
  sampleDominantFacadeColor,
} from './riesi/realPhotos';
import { buildStandaloneRiesiHtml } from './riesi/standaloneHtml';
import {
  BuildingEditSelection,
  ExploreMode,
  RiesiWorldEngine,
  TelemetrySnapshot,
} from './riesi/worldEngine';
import {
  AmbientSpeechEvent,
  ConversationSessionState,
  ConversationTopic,
  DialogueChatMessage,
  LanguageMode,
  NearbyNpcInfo,
  NpcAiProfile,
  NpcEmotion,
  NpcSnapshotSummary,
  SicilianDictionaryCategory,
  SicilianDictionaryEntry,
  TownAiOverview,
  TrafficStats,
} from './riesi/npcTypes';
import {
  getEmotionLabel,
  getTimeOfDayLabel,
  getTimeOfDayPhase,
  getTopicLabel,
  loadWorldUserPrefs,
  saveWorldUserPrefs,
} from './riesi/npcPersistence';
import {
  addOrUpdateDictionaryEntry,
  deleteCustomDictionaryEntry,
  getAllDictionaryEntries,
  getDictionaryCategoryLabel,
} from './riesi/sicilianDictionary';
import {
  createConversationSession,
  generateBrainDialogueReply,
  generatePlayerProximityGreeting,
  requestHybridNpcDialogue,
} from './riesi/npcDialogue';
import { NpcPortrait } from './riesi/NpcPortrait';

function formatSunHour(hour: number): string {
  const norm = ((hour % 24) + 24) % 24;
  const h = Math.floor(norm);
  const m = Math.round((norm - h) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function moodLabel(mood: string): string {
  switch (mood) {
    case 'warm':
      return 'Cordiale';
    case 'cheerful':
      return 'Allegro';
    case 'curious':
      return 'Curioso';
    case 'grumpy':
      return 'Scontroso';
    case 'disagreeing':
      return 'Contrariato';
    case 'laughing':
      return 'Ridendo';
    default:
      return 'Tranquillo';
  }
}

function emotionTextClass(emotion: NpcEmotion): string {
  switch (emotion) {
    case 'rabbia':
      return 'text-red-400';
    case 'frustrazione':
      return 'text-orange-400';
    case 'felicita':
      return 'text-amber-300';
    case 'paura':
    case 'sorpresa':
      return 'text-sky-300';
    case 'tristezza':
      return 'text-indigo-300';
    default:
      return 'text-stone-400';
  }
}

const DICTIONARY_CATEGORIES: SicilianDictionaryCategory[] = [
  'saluti',
  'meteo',
  'calcio',
  'piazza',
  'traffico',
  'lite',
  'scuse',
  'quotidiano',
  'proverbi',
  'giovani',
];

const EDITABLE_BUILDING_STYLES: Array<{ value: BuildingStyle; label: string; swatch: string }> = [
  { value: 'plaster-cream', label: 'Crema', swatch: '#ebe2cf' },
  { value: 'plaster-ochre', label: 'Ocra', swatch: '#d8b279' },
  { value: 'plaster-sand', label: 'Sabbia', swatch: '#ceb897' },
  { value: 'plaster-terracotta', label: 'Terracotta', swatch: '#c58d70' },
  { value: 'raw-tufo', label: 'Tufo', swatch: '#b7a17d' },
];

const SHOP_KIND_OPTIONS: Array<{ value: ShopKind; label: string }> = [
  { value: 'bar', label: 'Bar / Caffè' },
  { value: 'negozio', label: 'Negozio / Tabacchi' },
  { value: 'farmacia', label: 'Farmacia' },
  { value: 'panificio', label: 'Panificio / Pasticceria' },
  { value: 'banca', label: 'Banca / Ufficio' },
];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RiesiWorldEngine | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState(
    'Inizializzazione coordinate Piazza Garibaldi / Chiesa Madre (37.2844° N, 14.0828° E)...'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [osmData, setOsmData] = useState<RiesiOsmData | null>(null);
  const [terrainData, setTerrainData] = useState<TerrainModel | null>(null);

  const [mode, setMode] = useState<ExploreMode>('aerial');
  const [sunHour, setSunHour] = useState(10.5);
  const [simDay, setSimDay] = useState(1);
  const [autoTime, setAutoTime] = useState(true);
  const [fogLevel, setFogLevel] = useState(0.28);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedPoi, setSelectedPoi] = useState<PointOfInterest | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    lat: 37.2844,
    lon: 14.0828,
    altitudeMeters: 334,
    cameraHeightAboveGround: 135,
    nearestPlace: 'Piazza Garibaldi',
  });

  // --- Traffic & Language Preferences ---
  const initialPrefs = useMemo(() => loadWorldUserPrefs(), []);
  const [vehicleCount, setVehicleCount] = useState<number>(initialPrefs.vehicleCount);
  const [languageMode, setLanguageMode] = useState<LanguageMode>(initialPrefs.languageMode);
  const [trafficStats, setTrafficStats] = useState<TrafficStats | null>(null);

  // --- NPC AI Life System State ---
  const [nearbyNpc, setNearbyNpc] = useState<NearbyNpcInfo | null>(null);
  const [speechFeed, setSpeechFeed] = useState<Array<AmbientSpeechEvent & { isGreeting?: boolean }>>(
    []
  );
  const [activeChatNpc, setActiveChatNpc] = useState<NpcAiProfile | null>(null);
  const [chatHistory, setChatHistory] = useState<DialogueChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [typingProgress, setTypingProgress] = useState<{ msgId: string; chars: number } | null>(
    null
  );

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'abitanti' | 'dizionario'>('abitanti');
  const [npcOverview, setNpcOverview] = useState<TownAiOverview | null>(null);
  const [npcSnapshots, setNpcSnapshots] = useState<NpcSnapshotSummary[]>([]);
  const [npcFilter, setNpcFilter] = useState<'all' | 'elders' | 'active' | 'social' | 'emotional'>('all');
  const [npcSearch, setNpcSearch] = useState('');
  const [selectedNpcId, setSelectedNpcId] = useState<number | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // --- Sicilian Dictionary Editor State ---
  const [dictEntries, setDictEntries] = useState<SicilianDictionaryEntry[]>(() =>
    getAllDictionaryEntries()
  );
  const [dictCategoryFilter, setDictCategoryFilter] = useState<'all' | SicilianDictionaryCategory>('all');
  const [dictSearch, setDictSearch] = useState('');
  const [dictFormCategory, setDictFormCategory] = useState<SicilianDictionaryCategory>('quotidiano');
  const [dictFormSicilian, setDictFormSicilian] = useState('');
  const [dictFormItalian, setDictFormItalian] = useState('');
  const [dictFormRegister, setDictFormRegister] = useState<'neutro' | 'anziani' | 'giovani' | 'teso'>('neutro');
  const [dictFormEmotion, setDictFormEmotion] = useState<'' | NpcEmotion>('');
  const [editingDictId, setEditingDictId] = useState<string | null>(null);

  // --- Real Photos (Wikimedia Commons + Wikipedia) & Building Editor State ---
  const [realPhotos, setRealPhotos] = useState<RealPhotoPoint[]>([]);
  const [showPhotoMarkers, setShowPhotoMarkers] = useState(true);
  const [activePhoto, setActivePhoto] = useState<RealPhotoPoint | null>(null);
  const [tintedBuildingsCount, setTintedBuildingsCount] = useState(0);

  const [editMode, setEditMode] = useState(false);
  const [selectedBuildingEdit, setSelectedBuildingEdit] = useState<BuildingEditSelection | null>(null);
  const [editHeight, setEditHeight] = useState(8);
  const [editStyle, setEditStyle] = useState<BuildingStyle>('plaster-cream');
  const [editShopName, setEditShopName] = useState('');
  const [editShopKind, setEditShopKind] = useState<ShopKind>('negozio');

  const activeChatNpcIdRef = useRef<number | null>(null);
  activeChatNpcIdRef.current = activeChatNpc?.identity.id ?? null;
  const chatSessionRef = useRef<ConversationSessionState | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const languageModeRef = useRef<LanguageMode>(languageMode);
  languageModeRef.current = languageMode;
  const simDayRef = useRef<number>(simDay);
  simDayRef.current = simDay;

  const pushSpeechEvent = useCallback(
    (ev: AmbientSpeechEvent, isGreeting = false) => {
      setSpeechFeed((prev) => {
        const next = [{ ...ev, isGreeting }, ...prev.filter((p) => p.speakerId !== ev.speakerId)];
        return next.slice(0, 2);
      });
    },
    []
  );

  const startProgressiveTyping = useCallback((msgId: string, fullText: string) => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || fullText.length <= 10) {
      setTypingProgress(null);
      return;
    }
    setTypingProgress({ msgId, chars: 2 });
  }, []);

  const openChatWithNpc = useCallback(
    (npcId: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const profile = engine.startNpcConversation(npcId);
      if (!profile) return;

      const hour = engine.getSunHour();
      const simTotalHours = (simDayRef.current - 1) * 24 + hour;
      const greeting = generatePlayerProximityGreeting(
        profile,
        hour,
        hour * 11 + npcId,
        simTotalHours,
        languageModeRef.current
      );
      chatSessionRef.current = createConversationSession(profile);
      setActiveChatNpc({
        ...profile,
        facets: { ...profile.facets },
        backstory: { ...profile.backstory, hobbies: [...profile.backstory.hobbies] },
        playerRelation: { ...profile.playerRelation },
        playerMemory: {
          ...profile.playerMemory,
          playerInterests: [...profile.playerMemory.playerInterests],
          promises: [...profile.playerMemory.promises],
          factsLearned: [...profile.playerMemory.factsLearned],
          topicsDiscussed: [...profile.playerMemory.topicsDiscussed],
        },
        needs: { ...profile.needs },
        memories: [...profile.memories],
        portrait: profile.portrait ? { ...profile.portrait } : undefined,
      });
      const msgId = `greet-${Date.now()}`;
      setChatHistory([
        {
          id: msgId,
          sender: 'npc',
          text: greeting.text,
          mood: greeting.mood,
          emotion: profile.emotion,
          language: greeting.language,
          source: 'local',
          timestampMs: Date.now(),
        },
      ]);
      startProgressiveTyping(msgId, greeting.text);
      setChatInput('');
    },
    [startProgressiveTyping]
  );

  const closeActiveChat = useCallback(() => {
    engineRef.current?.endNpcConversation();
    chatSessionRef.current = null;
    setActiveChatNpc(null);
    setChatHistory([]);
    setTypingProgress(null);
    setChatBusy(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    async function loadWorld() {
      try {
        const [terrain, osm] = await Promise.all([
          fetchRiesiTerrain((msg) => {
            if (!cancelled) setLoadingStatus(msg);
          }),
          fetchRiesiOsmData((msg) => {
            if (!cancelled) setLoadingStatus(msg);
          }),
        ]);

        if (cancelled) return;
        setTerrainData(terrain);
        setOsmData(osm);

        const mount = canvasMountRef.current;
        if (!mount) return;

        if (engineRef.current) {
          engineRef.current.dispose();
          engineRef.current = null;
        }

        const engine = new RiesiWorldEngine(mount, terrain, osm, {
          onTelemetry: (snap) => {
            if (!cancelled) setTelemetry(snap);
          },
          onSelectPoi: (poi) => {
            if (!cancelled) setSelectedPoi(poi);
          },
          onSelectBuildingForEdit: (sel) => {
            if (cancelled) return;
            setSelectedBuildingEdit(sel);
            if (sel) {
              setEditHeight(Number(sel.effectiveHeight.toFixed(1)));
              setEditStyle(sel.effectiveStyle);
              setEditShopName(sel.activeShop?.name ?? '');
              setEditShopKind(sel.activeShop?.kind ?? 'negozio');
            }
          },
          onSelectRealPhoto: (photo) => {
            if (!cancelled && photo) {
              setActivePhoto(photo);
            }
          },
          onProximityPhoto: (photo) => {
            if (!cancelled) {
              setActivePhoto(photo);
            }
          },
          onNearbyNpcChange: (npc) => {
            if (!cancelled) setNearbyNpc(npc);
          },
          onAmbientSpeech: (ev) => {
            if (!cancelled) pushSpeechEvent(ev, false);
          },
          onPlayerGreeting: (ev) => {
            if (!cancelled) pushSpeechEvent(ev, true);
          },
          onSimTimeChange: (hour, day) => {
            if (!cancelled) {
              setSunHour(hour);
              setSimDay(day);
            }
          },
          onPlayerNpcClicked: (npcId) => {
            if (!cancelled) openChatWithNpc(npcId);
          },
          onPlayerChatAutoEnded: () => {
            if (!cancelled) {
              setActiveChatNpc(null);
              setChatHistory([]);
              setChatBusy(false);
            }
          },
          onTrafficStats: (stats) => {
            if (!cancelled) setTrafficStats(stats);
          },
        });
        engineRef.current = engine;
        setSunHour(engine.getSunHour());
        setTrafficStats(engine.getTrafficStats());
        setLoading(false);

        // Fetch real geotagged photos asynchronously and sample facade plaster colors via hidden <canvas>
        fetchRiesiRealPhotos(osm)
          .then(async (photos) => {
            if (cancelled || engineRef.current !== engine) return;
            setRealPhotos(photos);
            engine.setRealPhotos(photos);

            for (let i = 0; i < photos.length; i += 4) {
              if (cancelled || engineRef.current !== engine) return;
              const batch = photos.slice(i, i + 4);
              const results = await Promise.all(
                batch.map(async (p) => ({
                  photo: p,
                  hex: await sampleDominantFacadeColor(p.thumbUrl),
                }))
              );
              if (cancelled || engineRef.current !== engine) return;
              let updatedAny = false;
              for (const r of results) {
                if (r.hex) {
                  r.photo.sampledColor = r.hex;
                  engine.updatePhotoSampledColor(r.photo.id, r.hex);
                  updatedAny = true;
                }
              }
              if (updatedAny) {
                setRealPhotos([...photos]);
                setTintedBuildingsCount(engine.applyPhotoColorsToBuildings());
                setActivePhoto((prev) => {
                  if (!prev) return null;
                  const match = photos.find((p) => p.id === prev.id);
                  return match ? { ...match } : prev;
                });
              }
            }
          })
          .catch(() => {
            // Non-blocking if Wikimedia/Wikipedia are offline
          });
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Errore nel caricamento dei dati.');
          setLoading(false);
        }
      }
    }

    loadWorld();

    return () => {
      cancelled = true;
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, [reloadNonce, pushSpeechEvent, openChatWithNpc]);

  // Progressive typewriter reveal for active NPC reply
  useEffect(() => {
    if (!typingProgress) return;
    const targetMsg = chatHistory.find((m) => m.id === typingProgress.msgId);
    if (!targetMsg || typingProgress.chars >= targetMsg.text.length) {
      setTypingProgress(null);
      return;
    }
    const timer = window.setInterval(() => {
      setTypingProgress((prev) => {
        if (!prev) return null;
        if (prev.chars + 2 >= targetMsg.text.length) {
          return null;
        }
        return { ...prev, chars: prev.chars + 2 };
      });
    }, 24);
    return () => window.clearInterval(timer);
  }, [typingProgress, chatHistory]);

  // Keep chat scrolled to newest turn
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [chatHistory.length, typingProgress?.chars, chatBusy]);

  // Auto-expire ambient speech bubbles after 6 seconds
  useEffect(() => {
    if (speechFeed.length === 0) return;
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 6000;
      setSpeechFeed((prev) => prev.filter((item) => item.timestampMs > cutoff));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [speechFeed.length]);

  // Refresh NPC Inspector data every 1.2s when open
  useEffect(() => {
    if (!inspectorOpen || !engineRef.current) return;
    const refresh = () => {
      if (!engineRef.current) return;
      setNpcOverview(engineRef.current.getTownAiOverview());
      setNpcSnapshots(engineRef.current.getNpcSnapshots());
    };
    refresh();
    const timer = window.setInterval(refresh, 1200);
    return () => window.clearInterval(timer);
  }, [inspectorOpen]);

  // Keyboard shortcuts: H toggle HUD, F talk to nearby NPC, Esc close chat/inspector
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (activePhoto) {
          engineRef.current?.dismissPhotoProximity(activePhoto.id);
          setActivePhoto(null);
          return;
        }
        if (activeChatNpcIdRef.current !== null) {
          closeActiveChat();
          return;
        }
        if (inspectorOpen) {
          setInspectorOpen(false);
          return;
        }
        if (editMode) {
          setEditMode(false);
          engineRef.current?.setEditMode(false);
          setSelectedBuildingEdit(null);
          return;
        }
      }

      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

      if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyF' && nearbyNpc && activeChatNpcIdRef.current === null) {
        e.preventDefault();
        openChatWithNpc(nearbyNpc.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nearbyNpc, inspectorOpen, activePhoto, editMode, openChatWithNpc, closeActiveChat]);

  const searchResults = useMemo(() => {
    if (!osmData) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return osmData.pois.slice(0, 8);
    return osmData.pois.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 12);
  }, [osmData, searchQuery]);

  const filteredNpcs = useMemo(() => {
    const q = npcSearch.trim().toLowerCase();
    return npcSnapshots.filter((n) => {
      if (npcFilter === 'elders' && n.role !== 'piazza_elder') return false;
      if (
        npcFilter === 'active' &&
        n.activity !== 'sitting_bench' &&
        n.activity !== 'shopping' &&
        n.activity !== 'chatting'
      ) {
        return false;
      }
      if (npcFilter === 'social' && n.friendCount === 0 && n.memories.length === 0) return false;
      if (npcFilter === 'emotional' && n.emotion === 'calma') return false;
      if (!q) return true;
      return (
        n.fullName.toLowerCase().includes(q) ||
        (n.nickname && n.nickname.toLowerCase().includes(q)) ||
        n.occupation.toLowerCase().includes(q) ||
        n.destinationLabel.toLowerCase().includes(q) ||
        n.activityLabel.toLowerCase().includes(q)
      );
    });
  }, [npcSnapshots, npcFilter, npcSearch]);

  const filteredDictionary = useMemo(() => {
    const q = dictSearch.trim().toLowerCase();
    return dictEntries.filter((e) => {
      if (dictCategoryFilter !== 'all' && e.category !== dictCategoryFilter) return false;
      if (!q) return true;
      return (
        e.sicilian.toLowerCase().includes(q) ||
        e.italian.toLowerCase().includes(q) ||
        getDictionaryCategoryLabel(e.category).toLowerCase().includes(q)
      );
    });
  }, [dictEntries, dictCategoryFilter, dictSearch]);

  const selectedNpcDetail = useMemo(() => {
    if (selectedNpcId === null) return filteredNpcs[0] ?? null;
    return npcSnapshots.find((n) => n.id === selectedNpcId) ?? filteredNpcs[0] ?? null;
  }, [npcSnapshots, filteredNpcs, selectedNpcId]);

  const handleModeChange = (next: ExploreMode) => {
    setMode(next);
    engineRef.current?.setMode(next);
  };

  const handleTeleport = (poi: PointOfInterest) => {
    setSelectedPoi(poi);
    if (poi.category === 'panorama') {
      setMode('aerial');
    }
    engineRef.current?.flyTo(poi);
    setSearchFocused(false);
  };

  const handleSunChange = (val: number) => {
    setSunHour(val);
    engineRef.current?.setSunHour(val);
  };

  const handleToggleAutoTime = () => {
    const next = !autoTime;
    setAutoTime(next);
    engineRef.current?.setAutoTimeEnabled(next);
  };

  const handleFogChange = (val: number) => {
    setFogLevel(val);
    engineRef.current?.setFogLevel(val);
  };

  const handleVehicleCountChange = (val: number) => {
    const clamped = Math.max(0, Math.min(120, Math.round(val)));
    setVehicleCount(clamped);
    saveWorldUserPrefs({ languageMode, vehicleCount: clamped });
    engineRef.current?.setVehicleCount(clamped);
  };

  const handleLanguageModeChange = (nextMode: LanguageMode) => {
    setLanguageMode(nextMode);
    saveWorldUserPrefs({ languageMode: nextMode, vehicleCount });
    engineRef.current?.setLanguageMode(nextMode);
  };

  const handleSaveDictEntry = (e: FormEvent) => {
    e.preventDefault();
    const scn = dictFormSicilian.trim();
    const it = dictFormItalian.trim();
    if (!scn || !it) return;
    const id = editingDictId || `custom-${Date.now()}`;
    const updated = addOrUpdateDictionaryEntry({
      id,
      category: dictFormCategory,
      sicilian: scn,
      italian: it,
      register: dictFormRegister,
      emotionHint: dictFormEmotion || undefined,
    });
    setDictEntries(updated);
    setDictFormSicilian('');
    setDictFormItalian('');
    setEditingDictId(null);
  };

  const handleEditCustomEntry = (entry: SicilianDictionaryEntry) => {
    setEditingDictId(entry.id);
    setDictFormCategory(entry.category);
    setDictFormSicilian(entry.sicilian);
    setDictFormItalian(entry.italian);
    setDictFormRegister(entry.register);
    setDictFormEmotion(entry.emotionHint ?? '');
  };

  const handleDeleteCustomEntry = (id: string) => {
    setDictEntries(deleteCustomDictionaryEntry(id));
    if (editingDictId === id) {
      setEditingDictId(null);
      setDictFormSicilian('');
      setDictFormItalian('');
    }
  };

  const handleDownloadStandaloneHtml = () => {
    const html = buildStandaloneRiesiHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'riesi-3d-open-world.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleTogglePhotoMarkers = () => {
    const next = !showPhotoMarkers;
    setShowPhotoMarkers(next);
    engineRef.current?.setPhotoMarkersVisible(next);
    if (!next && activePhoto) {
      engineRef.current?.dismissPhotoProximity(activePhoto.id);
      setActivePhoto(null);
    }
  };

  const handleCloseActivePhoto = () => {
    if (activePhoto) {
      engineRef.current?.dismissPhotoProximity(activePhoto.id);
    }
    setActivePhoto(null);
  };

  const handleToggleEditMode = () => {
    const next = !editMode;
    setEditMode(next);
    engineRef.current?.setEditMode(next);
    if (!next) {
      setSelectedBuildingEdit(null);
    }
  };

  const handleBuildingHeightChange = (nextHeight: number) => {
    setEditHeight(nextHeight);
    if (!selectedBuildingEdit || !engineRef.current) return;
    engineRef.current.applyBuildingStructureEdit(selectedBuildingEdit.building.id, {
      height: nextHeight,
    });
    setSelectedBuildingEdit((prev) => (prev ? { ...prev, effectiveHeight: nextHeight } : null));
  };

  const handleBuildingStyleChange = (nextStyle: BuildingStyle) => {
    setEditStyle(nextStyle);
    if (!selectedBuildingEdit || !engineRef.current) return;
    engineRef.current.applyBuildingStructureEdit(selectedBuildingEdit.building.id, {
      style: nextStyle,
    });
    setSelectedBuildingEdit((prev) => (prev ? { ...prev, effectiveStyle: nextStyle } : null));
  };

  const handleSaveBuildingShop = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBuildingEdit || !engineRef.current) return;
    const trimmed = editShopName.trim();
    if (!trimmed) return;
    engineRef.current.applyBuildingEdit(selectedBuildingEdit.building.id, {
      action: 'shop',
      name: trimmed,
      tipo: editShopKind,
      edgeIdx: selectedBuildingEdit.edgeIdx,
      height: editHeight,
      style: editStyle,
    });
    setSelectedBuildingEdit((prev) =>
      prev
        ? {
            ...prev,
            activeShop: {
              name: trimmed,
              kind: editShopKind,
              source: 'custom',
              edgeIdx: prev.edgeIdx,
            },
          }
        : null
    );
  };

  const handleSetBuildingResidential = () => {
    if (!selectedBuildingEdit || !engineRef.current) return;
    engineRef.current.applyBuildingEdit(selectedBuildingEdit.building.id, {
      action: 'residential',
      height: editHeight,
      style: editStyle,
    });
    setEditShopName('');
    setSelectedBuildingEdit((prev) => (prev ? { ...prev, activeShop: null } : null));
  };

  const handleResetBuildingEdit = () => {
    if (!selectedBuildingEdit || !engineRef.current) return;
    engineRef.current.applyBuildingEdit(selectedBuildingEdit.building.id, null);
    setSelectedBuildingEdit(null);
  };

  const refreshActiveProfileSnapshot = (npcId: number) => {
    const updated = engineRef.current?.getNpcProfile(npcId);
    if (updated) {
      setActiveChatNpc({
        ...updated,
        facets: { ...updated.facets },
        backstory: { ...updated.backstory, hobbies: [...updated.backstory.hobbies] },
        playerRelation: { ...updated.playerRelation },
        playerMemory: {
          ...updated.playerMemory,
          playerInterests: [...updated.playerMemory.playerInterests],
          promises: [...updated.playerMemory.promises],
          factsLearned: [...updated.playerMemory.factsLearned],
          topicsDiscussed: [...updated.playerMemory.topicsDiscussed],
        },
        needs: { ...updated.needs },
        memories: [...updated.memories],
        portrait: updated.portrait ? { ...updated.portrait } : undefined,
      });
    }
  };

  const handleQuickTopic = (
    topic:
      | ConversationTopic
      | 'greeting'
      | 'activity'
      | 'joke'
      | 'provoke'
      | 'apologize'
      | 'farewell',
    displayLabel: string
  ) => {
    const engine = engineRef.current;
    if (!engine || !activeChatNpc || chatBusy) return;

    const npcId = activeChatNpc.identity.id;
    const allProfiles = engine.getAllNpcProfiles();
    const liveProfile = engine.getNpcProfile(npcId) ?? activeChatNpc;
    const session = chatSessionRef.current ?? createConversationSession(liveProfile);
    const npcTr = engine.getNpcTransform(npcId);
    const simTotalHours = (simDayRef.current - 1) * 24 + engine.getSunHour();

    const reply = generateBrainDialogueReply(
      liveProfile,
      displayLabel,
      session,
      engine.getSunHour(),
      allProfiles,
      languageMode,
      {
        requestedQuickTopic: topic,
        osm: osmData,
        worldPlaces: engine.getWorldPlaces(),
        npcPos: npcTr ? { x: npcTr.x, z: npcTr.z, yaw: npcTr.yaw } : undefined,
        simTotalHours,
      }
    );

    chatSessionRef.current = {
      ...session,
      ...reply.sessionUpdate,
      turnCount: session.turnCount + 1,
    };

    const playerMsg: DialogueChatMessage = {
      id: `pl-${Date.now()}`,
      sender: 'player',
      text: displayLabel,
      timestampMs: Date.now(),
    };
    const npcMsgId = `npc-${Date.now() + 1}`;
    const npcMsg: DialogueChatMessage = {
      id: npcMsgId,
      sender: 'npc',
      text: reply.text,
      mood: reply.mood,
      emotion: reply.emotion,
      topic: reply.topic,
      language: reply.language,
      behaviorIntent: reply.behaviorIntent,
      source: 'local',
      timestampMs: Date.now() + 1,
    };

    setChatHistory((prev) => [...prev, playerMsg, npcMsg]);
    startProgressiveTyping(npcMsgId, reply.text);
    engine.notifyNpcReplyApplied(
      npcId,
      reply.affinityDelta,
      reply.familiarityDelta,
      reply.topic,
      reply.mood,
      reply.memorySummary,
      reply.emotion,
      reply.playerMemoryPatch
    );
    refreshActiveProfileSnapshot(npcId);

    if (topic === 'farewell' || reply.behaviorIntent === 'end_chat') {
      window.setTimeout(() => {
        if (activeChatNpcIdRef.current === npcId) {
          closeActiveChat();
        }
      }, 1750);
    }
  };

  const handleSendChatMessage = async (e: FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    const engine = engineRef.current;
    if (!text || !engine || !activeChatNpc || chatBusy) return;

    const npcId = activeChatNpc.identity.id;
    const liveProfile = engine.getNpcProfile(npcId) ?? activeChatNpc;
    const session = chatSessionRef.current ?? createConversationSession(liveProfile);
    const npcTr = engine.getNpcTransform(npcId);
    const simTotalHours = (simDayRef.current - 1) * 24 + engine.getSunHour();

    const playerMsg: DialogueChatMessage = {
      id: `pl-${Date.now()}`,
      sender: 'player',
      text,
      timestampMs: Date.now(),
    };
    const nextHistory = [...chatHistory, playerMsg];
    setChatHistory(nextHistory);
    setChatInput('');
    setChatBusy(true);

    const reply = await requestHybridNpcDialogue(
      liveProfile,
      text,
      nextHistory,
      engine.getSunHour(),
      engine.getAllNpcProfiles(),
      languageMode,
      session,
      {
        osm: osmData,
        worldPlaces: engine.getWorldPlaces(),
        npcPos: npcTr ? { x: npcTr.x, z: npcTr.z, yaw: npcTr.yaw } : undefined,
        simTotalHours,
      }
    );

    if (activeChatNpcIdRef.current !== npcId) return;

    chatSessionRef.current = {
      ...session,
      ...reply.sessionUpdate,
      turnCount: session.turnCount + 1,
    };

    const npcMsgId = `npc-${Date.now() + 1}`;
    const npcMsg: DialogueChatMessage = {
      id: npcMsgId,
      sender: 'npc',
      text: reply.text,
      mood: reply.mood,
      emotion: reply.emotion,
      topic: reply.topic,
      language: reply.language,
      behaviorIntent: reply.behaviorIntent,
      source: reply.source,
      timestampMs: Date.now() + 1,
    };
    setChatHistory((prev) => [...prev, npcMsg]);
    startProgressiveTyping(npcMsgId, reply.text);
    engine.notifyNpcReplyApplied(
      npcId,
      reply.affinityDelta,
      reply.familiarityDelta,
      reply.topic,
      reply.mood,
      `Dialogo su "${getTopicLabel(reply.topic)}"`,
      reply.emotion,
      reply.playerMemoryPatch
    );
    refreshActiveProfileSnapshot(npcId);
    setChatBusy(false);

    if (reply.behaviorIntent === 'end_chat') {
      window.setTimeout(() => {
        if (activeChatNpcIdRef.current === npcId) {
          closeActiveChat();
        }
      }, 2100);
    }
  };

  const handleSaveAiState = () => {
    const ok = engineRef.current?.saveAiStateNow();
    setSaveFeedback(ok ? 'Stato NPC salvato nel browser' : 'Salvataggio non disponibile');
    window.setTimeout(() => setSaveFeedback(null), 2600);
  };

  const handleResetAiState = () => {
    engineRef.current?.resetAiStateNow();
    if (engineRef.current) {
      setNpcOverview(engineRef.current.getTownAiOverview());
      setNpcSnapshots(engineRef.current.getNpcSnapshots());
    }
    setSaveFeedback('Personalità e relazioni rigenerate');
    window.setTimeout(() => setSaveFeedback(null), 2600);
  };

  const currentPhaseLabel = getTimeOfDayLabel(getTimeOfDayPhase(sunHour));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-stone-950 text-stone-100">
      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* Minimal Top Bar */}
      <header className="fixed top-4 left-4 right-4 z-20 flex flex-wrap items-start justify-between gap-4 pointer-events-none">
        {/* Zone 1: Brand & Clean Unboxed Telemetry */}
        <div className="pointer-events-auto bg-stone-950/88 border border-white/12 rounded-xl px-4 py-2.5 shadow-lg">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-lg font-bold tracking-tight text-stone-50 whitespace-nowrap">
              Riesi 3D Open World
            </h1>
            <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/25">
              Giorno {simDay} · {formatSunHour(sunHour)} · {currentPhaseLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-400 font-mono-tabular mt-0.5">
            <span>
              {telemetry.lat.toFixed(4)}° N, {telemetry.lon.toFixed(4)}° E
            </span>
            <span aria-hidden="true">·</span>
            <span>{telemetry.altitudeMeters} m s.l.m.</span>
            <span aria-hidden="true">·</span>
            <span className="text-stone-300 font-sans truncate max-w-[200px]">
              {telemetry.nearestPlace}
            </span>
          </div>
          {osmData && terrainData && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 mt-0.5 font-mono-tabular">
              <span>{osmData.buildings.length} edifici</span>
              <span aria-hidden="true">·</span>
              <span>{osmData.roads.length} strade</span>
              <span aria-hidden="true">·</span>
              <span>200 abitanti AI</span>
              <span aria-hidden="true">·</span>
              <span>{trafficStats?.activeVehicles ?? vehicleCount} auto</span>
              {realPhotos.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300/85">
                    {realPhotos.length} foto reali
                    {tintedBuildingsCount > 0 ? ` (${tintedBuildingsCount} facciate)` : ''}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {terrainData.source === 'tinitaly-1.1'
                  ? 'TINITALY 1.1 · 10m'
                  : terrainData.source !== 'procedural-fallback'
                  ? 'DEM reale'
                  : 'Rilievo locale'}
              </span>
            </div>
          )}
        </div>

        {/* Zone 2 & 3: Search, NPC Life & Sicilian Dictionary, Standalone HTML Export */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2.5">
          <div className="relative w-60 sm:w-72">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Cerca via, piazza o chiesa..."
              className="w-full bg-stone-950/90 border border-white/14 focus:border-amber-500 rounded-xl pl-9 pr-3 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 outline-none transition-colors"
            />
            {searchFocused && searchResults.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1.5 max-h-64 overflow-y-auto bg-stone-950/96 border border-white/14 rounded-xl shadow-2xl divide-y divide-white/6">
                {searchResults.map((poi) => (
                  <button
                    key={poi.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearchQuery(poi.name);
                      handleTeleport(poi);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-amber-500/15 transition-colors cursor-pointer"
                  >
                    <span className="text-sm text-stone-100 truncate">{poi.name}</span>
                    <span className="text-xs text-stone-400 capitalize shrink-0">
                      {poi.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleTogglePhotoMarkers}
            className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg ${
              showPhotoMarkers
                ? 'bg-amber-500 text-stone-950 border-amber-400'
                : 'bg-stone-950/90 hover:bg-stone-900 text-stone-100 border-white/14'
            }`}
            title={`Mostra o nascondi i marker 3D delle foto reali di Wikimedia Commons e Wikipedia (${tintedBuildingsCount} edifici colorati dalle foto)`}
          >
            <Camera className="w-4 h-4" />
            <span>
              Mostra Foto Reali di Riesi{realPhotos.length > 0 ? ` (${realPhotos.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleEditMode}
            className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg ${
              editMode
                ? 'bg-emerald-500 text-stone-950 border-emerald-400'
                : 'bg-stone-950/90 hover:bg-stone-900 text-stone-100 border-white/14'
            }`}
            title="Modifica Edificio con Clic: altezza, stile facciata e negozi al piano terra"
          >
            <Building2 className="w-4 h-4" />
            <span>Modifica Edifici</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerTab('abitanti');
              setInspectorOpen((v) => (drawerTab === 'abitanti' ? !v : true));
            }}
            className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg ${
              inspectorOpen && drawerTab === 'abitanti'
                ? 'bg-amber-500 text-stone-950 border-amber-400'
                : 'bg-stone-950/90 hover:bg-stone-900 text-stone-100 border-white/14'
            }`}
            title="Apri registro AI dei 200 abitanti ed emozioni"
          >
            <Users className="w-4 h-4" />
            <span>Abitanti (200)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerTab('dizionario');
              setInspectorOpen((v) => (drawerTab === 'dizionario' ? !v : true));
            }}
            className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg ${
              inspectorOpen && drawerTab === 'dizionario'
                ? 'bg-amber-500 text-stone-950 border-amber-400'
                : 'bg-stone-950/90 hover:bg-stone-900 text-stone-100 border-white/14'
            }`}
            title="Dizionario Siciliano di Riesi ed espressioni personalizzabili"
          >
            <BookOpen className="w-4 h-4" />
            <span>Siciliano</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadStandaloneHtml}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg"
            title="Scarica file HTML autonomo con Three.js via CDN"
          >
            <Download className="w-4 h-4" />
            <span>Scarica HTML</span>
          </button>
        </div>
      </header>

      {/* Modifica Edificio con Clic — Floating Panel */}
      {editMode && !loading && (
        <div className="fixed left-4 top-28 z-30 w-[min(340px,92vw)] bg-stone-950/95 border border-emerald-500/35 rounded-2xl shadow-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-emerald-400" />
              <h3 className="font-display font-bold text-sm text-stone-50">
                Modifica Edificio con Clic
              </h3>
            </div>
            <button
              type="button"
              onClick={handleToggleEditMode}
              className="p-1 rounded-lg bg-white/8 hover:bg-white/15 text-stone-300 cursor-pointer"
              title="Esci dalla modalità modifica"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!selectedBuildingEdit ? (
            <p className="text-xs text-stone-300 leading-relaxed">
              Clicca su qualsiasi palazzo della scena 3D per regolare in tempo reale{' '}
              <span className="text-emerald-300 font-medium">altezza</span>,{' '}
              <span className="text-emerald-300 font-medium">stile intonaco</span> e{' '}
              <span className="text-emerald-300 font-medium">negozio al piano terra</span> mentre
              confronti le foto reali.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="text-[11px] text-stone-400 bg-white/5 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                <span className="truncate font-medium text-stone-200">
                  {selectedBuildingEdit.building.name ||
                    `Edificio #${selectedBuildingEdit.building.id}`}
                </span>
                <span className="font-mono-tabular shrink-0 text-stone-400">
                  Lato {selectedBuildingEdit.edgeIdx + 1}
                </span>
              </div>

              <label className="flex flex-col gap-1 text-xs text-stone-300">
                <div className="flex items-center justify-between">
                  <span>Altezza edificio</span>
                  <span className="font-mono-tabular text-emerald-300 font-semibold">
                    {editHeight.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={3.2}
                  max={22}
                  step={0.4}
                  value={editHeight}
                  onChange={(e) => handleBuildingHeightChange(parseFloat(e.target.value))}
                  className="riesi-slider w-full"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-stone-300">Stile facciata / intonaco</span>
                <div className="grid grid-cols-5 gap-1.5">
                  {EDITABLE_BUILDING_STYLES.map((st) => {
                    const active = editStyle === st.value;
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => handleBuildingStyleChange(st.value)}
                        className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border text-[10px] cursor-pointer transition-colors ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200 font-semibold'
                            : 'border-white/10 bg-white/5 text-stone-300 hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded border border-black/30"
                          style={{ backgroundColor: st.swatch }}
                        />
                        <span className="truncate w-full text-center">{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form
                onSubmit={handleSaveBuildingShop}
                className="pt-2 border-t border-white/10 flex flex-col gap-2"
              >
                <span className="text-xs text-stone-300 font-medium">
                  Piano terra (negozio o abitazione)
                </span>
                <input
                  type="text"
                  value={editShopName}
                  onChange={(e) => setEditShopName(e.target.value)}
                  placeholder="Nome insegna reale (es. Bar Centrale)"
                  maxLength={60}
                  className="bg-stone-900 border border-white/12 focus:border-emerald-400 rounded-lg px-2.5 py-1.5 text-xs text-stone-100 outline-none"
                />
                <select
                  value={editShopKind}
                  onChange={(e) => setEditShopKind(e.target.value as ShopKind)}
                  className="bg-stone-900 border border-white/12 rounded-lg px-2.5 py-1.5 text-xs text-stone-100 outline-none"
                >
                  {SHOP_KIND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="submit"
                    disabled={!editShopName.trim()}
                    className="px-2 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-stone-950 text-[11px] font-semibold cursor-pointer"
                  >
                    Salva Negozio
                  </button>
                  <button
                    type="button"
                    onClick={handleSetBuildingResidential}
                    className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-stone-200 text-[11px] cursor-pointer"
                  >
                    Abitazione
                  </button>
                  <button
                    type="button"
                    onClick={handleResetBuildingEdit}
                    className="px-2 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-[11px] cursor-pointer"
                  >
                    Ripristina
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Real Photo Comparison Overlay (Wikimedia Commons / Wikipedia IT) */}
      {activePhoto && !loading && (
        <div className="fixed right-4 top-24 z-30 w-[min(370px,92vw)] bg-stone-950/96 border border-amber-400/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
          <div className="relative bg-stone-900">
            <img
              src={activePhoto.thumbUrl}
              alt={activePhoto.title}
              className="w-full h-48 object-cover"
              referrerPolicy="no-referrer"
            />
            <button
              type="button"
              onClick={handleCloseActivePhoto}
              className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-stone-950/80 hover:bg-stone-900 text-stone-100 border border-white/15 cursor-pointer"
              title="Chiudi foto (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-md bg-stone-950/82 border border-white/12 text-[10px] font-medium text-amber-300">
              {activePhoto.source === 'wikipedia-it'
                ? 'Wikipedia Italia'
                : 'Wikimedia Commons'}
              {activePhoto.gpsExact ? ' · GPS Reale' : ' · Landmark Riesi'}
            </div>
          </div>
          <div className="p-3.5 flex flex-col gap-2">
            <h3 className="font-display font-bold text-sm text-stone-50 leading-snug">
              {activePhoto.title}
            </h3>
            <p className="text-xs text-stone-300 leading-relaxed line-clamp-3">
              {activePhoto.description}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[11px] text-stone-400">
              <span className="font-mono-tabular">
                {activePhoto.lat.toFixed(5)}° N, {activePhoto.lon.toFixed(5)}° E
              </span>
              {activePhoto.sampledColor && (
                <span className="flex items-center gap-1.5 text-stone-200">
                  <span
                    className="w-3.5 h-3.5 rounded border border-white/25 inline-block"
                    style={{ backgroundColor: activePhoto.sampledColor }}
                  />
                  <span>Tinta 30m: {activePhoto.sampledColor}</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => engineRef.current?.flyToPhoto(activePhoto)}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Vola alla foto</span>
              </button>
              <a
                href={activePhoto.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-stone-200 text-xs border border-white/10"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Fonte</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Active Landmark Selection Banner */}
      {selectedPoi && !loading && (
        <div className="fixed top-28 left-4 z-10 pointer-events-auto bg-stone-950/88 border border-white/12 rounded-lg px-3 py-1.5 text-xs text-stone-300 flex items-center gap-2">
          <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-medium text-stone-100">{selectedPoi.name}</span>
          {selectedPoi.subtitle && (
            <>
              <span aria-hidden="true" className="text-stone-600">·</span>
              <span className="text-stone-400">{selectedPoi.subtitle}</span>
            </>
          )}
        </div>
      )}

      {/* Ambient Nearby Speech & Greeting Feed */}
      {!loading && speechFeed.length > 0 && !activeChatNpc && (
        <div className="fixed left-4 bottom-44 z-20 flex flex-col gap-2 max-w-sm pointer-events-none">
          {speechFeed.map((ev) => (
            <div
              key={`${ev.speakerId}-${ev.timestampMs}`}
              className="pointer-events-auto bg-stone-950/90 border border-white/14 rounded-xl px-3.5 py-2.5 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                <span className="font-semibold text-amber-300 truncate">
                  {ev.speakerName}
                  {ev.listenerName ? ` → ${ev.listenerName}` : ''}
                </span>
                <span className="text-stone-400 shrink-0">
                  {ev.emotion && ev.emotion !== 'calma' ? (
                    <span className={emotionTextClass(ev.emotion)}>
                      {getEmotionLabel(ev.emotion)} ·{' '}
                    </span>
                  ) : null}
                  {ev.isGreeting ? 'Saluto' : getTopicLabel(ev.topic)}
                  {ev.language ? ` · ${ev.language === 'scn' ? 'Sic.' : 'Ita.'}` : ''}
                </span>
              </div>
              <p className="text-xs text-stone-100 leading-snug">“{ev.line}”</p>
            </div>
          ))}
        </div>
      )}

      {/* Nearby NPC Interaction Prompt ([F]) */}
      {!loading && nearbyNpc && !activeChatNpc && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-20 transition-all duration-200 ${
            dockCollapsed ? 'bottom-16' : 'bottom-40'
          }`}
        >
          <button
            type="button"
            onClick={() => openChatWithNpc(nearbyNpc.id)}
            className="flex items-center gap-3 bg-stone-950/94 hover:bg-stone-900 border border-amber-400/45 rounded-xl px-3.5 py-2 shadow-2xl cursor-pointer transition-colors"
          >
            <NpcPortrait portrait={nearbyNpc.portrait} emotion={nearbyNpc.emotion} size={38} />
            <div className="text-left">
              <div className="text-xs font-semibold text-stone-100">
                Parla con {nearbyNpc.nickname || nearbyNpc.fullName}
              </div>
              <div className="text-[11px] text-stone-400">
                {nearbyNpc.occupation} · {nearbyNpc.activityLabel} ·{' '}
                <span className={emotionTextClass(nearbyNpc.emotion)}>
                  {getEmotionLabel(nearbyNpc.emotion)}
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-amber-500 text-stone-950 font-mono-tabular text-xs font-bold">
              F
            </span>
          </button>
        </div>
      )}

      {/* Player-NPC Interactive Dialogue Panel (Brain 2.0) */}
      {activeChatNpc && (
        <div className="fixed right-4 bottom-40 z-30 w-[min(450px,94vw)] bg-stone-950/96 border border-white/16 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 bg-white/[0.03]">
            <div className="flex items-center gap-3 min-w-0">
              <NpcPortrait
                portrait={activeChatNpc.portrait}
                emotion={activeChatNpc.emotion}
                size={52}
                isSpeaking={Boolean(typingProgress) || chatBusy}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-bold text-sm text-stone-50 truncate">
                    {activeChatNpc.identity.fullName}
                  </h3>
                  {activeChatNpc.identity.nickname && (
                    <span className="text-[11px] text-amber-300 font-medium shrink-0">
                      ({activeChatNpc.identity.nickname})
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-stone-400 mt-0.5 truncate">
                  {activeChatNpc.identity.age} anni · {activeChatNpc.identity.occupation} ·{' '}
                  <span className={emotionTextClass(activeChatNpc.emotion)}>
                    {getEmotionLabel(activeChatNpc.emotion)}
                  </span>
                </div>
                <div className="text-[11px] text-stone-500 truncate mt-0.5">
                  {activeChatNpc.personalityLabels.join(' · ')} · Tifa{' '}
                  {activeChatNpc.habits.footballTeam}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={closeActiveChat}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[11px] text-stone-300 cursor-pointer shrink-0"
              title="Chiudi conversazione (Esc)"
            >
              <span>Chiudi</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Memory & Relationship Strip */}
          <div className="px-4 py-2 border-b border-white/8 bg-stone-900/55 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-400">
              <span className="truncate">
                {activeChatNpc.backstory.neighborhood} · {moodLabel(activeChatNpc.mood)}
              </span>
              <span className="font-mono-tabular shrink-0 text-stone-300">
                Affinità {activeChatNpc.playerRelation.affinity} · Fam.{' '}
                {activeChatNpc.playerRelation.familiarity}
              </span>
            </div>
            {(activeChatNpc.playerMemory.playerName ||
              activeChatNpc.playerMemory.playerInterests.length > 0 ||
              activeChatNpc.playerMemory.lastDisputeReason) && (
              <div className="text-[10px] text-amber-300/90 truncate">
                Ricorda di te:{' '}
                {[
                  activeChatNpc.playerMemory.playerName,
                  ...activeChatNpc.playerMemory.playerInterests,
                  activeChatNpc.playerMemory.lastDisputeReason
                    ? `Tensione: ${activeChatNpc.playerMemory.lastDisputeReason}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>

          {/* Chat Messages with Progressive Typewriter Reveal */}
          <div
            ref={chatScrollRef}
            className="p-3.5 max-h-60 overflow-y-auto flex flex-col gap-3 text-xs"
          >
            {chatHistory.map((m) => {
              const isTypingThis = typingProgress && typingProgress.msgId === m.id;
              const displayedText = isTypingThis
                ? m.text.slice(0, typingProgress.chars)
                : m.text;
              const speakerLabel =
                m.sender === 'player'
                  ? 'Tu'
                  : activeChatNpc.identity.nickname || activeChatNpc.identity.firstName;

              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.sender === 'player' ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[10px] text-stone-500 mb-0.5 px-1">
                    {speakerLabel}
                    {m.sender === 'npc' && m.language
                      ? ` · ${m.language === 'scn' ? 'Siciliano' : m.language === 'it' ? 'Italiano' : 'Bilingue'}`
                      : ''}
                    {m.sender === 'npc' && m.source && m.source !== 'local'
                      ? ` · ${m.source === 'openai' ? 'OpenAI' : 'Gemini'}`
                      : ''}
                  </span>
                  <div
                    onClick={() => {
                      if (isTypingThis) setTypingProgress(null);
                    }}
                    className={`max-w-[90%] rounded-xl px-3 py-2 leading-relaxed ${
                      m.sender === 'player'
                        ? 'bg-amber-500 text-stone-950 font-medium'
                        : 'bg-white/9 text-stone-100 border border-white/10'
                    } ${isTypingThis ? 'cursor-pointer' : ''}`}
                    title={isTypingThis ? 'Clicca per mostrare subito tutto il testo' : undefined}
                  >
                    {displayedText}
                  </div>
                </div>
              );
            })}
            {chatBusy && (
              <div className="text-[11px] text-amber-300/85 flex items-center gap-1.5 px-1">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Sta riflettendo...</span>
              </div>
            )}
          </div>

          {/* Quick Contextual Starters */}
          <div className="px-3.5 pb-2 flex flex-wrap gap-1.5">
            {(
              [
                ['greeting', 'Saluta'],
                ['activity', 'Che fai?'],
                ['paese', 'Riesi'],
                ['calcio', 'Calcio'],
                ['esperienze', 'Ricordi'],
                ['joke', 'Battuta'],
                ['apologize', 'Scusati'],
                ['farewell', 'Ciao'],
              ] as const
            ).map(([topicKey, label]) => (
              <button
                key={topicKey}
                type="button"
                disabled={chatBusy}
                onClick={() => handleQuickTopic(topicKey, label)}
                className="px-2.5 py-1 rounded-lg bg-white/7 hover:bg-amber-500/20 border border-white/10 text-[11px] text-stone-200 transition-colors cursor-pointer disabled:opacity-40"
              >
                {label}
              </button>
            ))}
          </div>

          {/* Free Text Input (Brain 2.0 + Hybrid AI) */}
          <form
            onSubmit={handleSendChatMessage}
            className="p-3 pt-1.5 border-t border-white/8 flex items-center gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Fai una domanda, presentati o chiedi indicazioni..."
              maxLength={280}
              className="flex-1 bg-stone-900 border border-white/12 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-stone-100 placeholder:text-stone-500 outline-none"
            />
            <button
              type="submit"
              disabled={chatBusy || !chatInput.trim()}
              className="p-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 transition-colors cursor-pointer"
              title="Invia messaggio"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* 200 NPC AI Life & Sicilian Dictionary Drawer */}
      {inspectorOpen && (
        <aside className="fixed top-20 right-4 bottom-40 z-30 w-[min(480px,94vw)] bg-stone-950/95 border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.03]">
            <div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDrawerTab('abitanti')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    drawerTab === 'abitanti'
                      ? 'bg-amber-500 text-stone-950'
                      : 'bg-white/6 text-stone-300 hover:bg-white/12'
                  }`}
                >
                  Abitanti (200)
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('dizionario')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    drawerTab === 'dizionario'
                      ? 'bg-amber-500 text-stone-950'
                      : 'bg-white/6 text-stone-300 hover:bg-white/12'
                  }`}
                >
                  Dizionario Siciliano ({dictEntries.length})
                </button>
              </div>
              {drawerTab === 'abitanti' && npcOverview && (
                <p className="text-[11px] text-stone-400 font-mono-tabular mt-1">
                  Giorno {npcOverview.simDay} · {formatSunHour(npcOverview.simHour)} (
                  {getTimeOfDayLabel(npcOverview.phase)}) · {npcOverview.eldersInPiazza} anziani ·{' '}
                  {npcOverview.emotionCounts.rabbia + npcOverview.emotionCounts.frustrazione} agitati
                </p>
              )}
              {drawerTab === 'dizionario' && (
                <p className="text-[11px] text-stone-400 mt-1">
                  Siciliano principale + Italiano secondario · Aggiungi varianti locali di Riesi
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-stone-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {drawerTab === 'abitanti' ? (
            <>
              {npcOverview && (
                <div className="px-4 py-2.5 border-b border-white/8 grid grid-cols-4 gap-2 text-[10px] font-mono-tabular bg-stone-900/50">
                  <div className="bg-white/5 rounded-lg px-2 py-1">
                    <div className="text-stone-400">In giro</div>
                    <div className="text-stone-100 font-semibold text-xs">
                      {npcOverview.countsByActivity.walking}
                    </div>
                  </div>
                  <div className="bg-white/5 rounded-lg px-2 py-1">
                    <div className="text-stone-400">Parlano</div>
                    <div className="text-amber-300 font-semibold text-xs">
                      {npcOverview.countsByActivity.chatting}
                    </div>
                  </div>
                  <div className="bg-white/5 rounded-lg px-2 py-1">
                    <div className="text-stone-400">Felici / Calmi</div>
                    <div className="text-emerald-300 font-semibold text-xs">
                      {npcOverview.emotionCounts.felicita} / {npcOverview.emotionCounts.calma}
                    </div>
                  </div>
                  <div className="bg-white/5 rounded-lg px-2 py-1">
                    <div className="text-stone-400">Rabbia / Frustr.</div>
                    <div className="text-red-400 font-semibold text-xs">
                      {npcOverview.emotionCounts.rabbia} / {npcOverview.emotionCounts.frustrazione}
                    </div>
                  </div>
                </div>
              )}

              {/* Persistence & Search Controls */}
              <div className="px-4 py-2.5 border-b border-white/8 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={npcSearch}
                      onChange={(e) => setNpcSearch(e.target.value)}
                      placeholder="Filtra per nome, mestiere o meta..."
                      className="w-full bg-stone-900 border border-white/12 focus:border-amber-500 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-stone-100 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveAiState}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-300 text-[11px] font-medium cursor-pointer"
                    title="Salva personalità, relazioni e routine in localStorage"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Salva</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAiState}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/7 hover:bg-white/14 border border-white/10 text-stone-300 text-[11px] cursor-pointer"
                    title="Ripristina i dati salvati degli NPC"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>

                {saveFeedback && (
                  <div className="text-[11px] text-emerald-300 font-medium">{saveFeedback}</div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', `Tutti (${npcSnapshots.length})`],
                      ['elders', '15 Anziani'],
                      ['active', 'Panchine / Negozi'],
                      ['emotional', 'Emozioni attive'],
                      ['social', 'Con Amici'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setNpcFilter(key)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                        npcFilter === key
                          ? 'bg-amber-500 text-stone-950'
                          : 'bg-white/6 text-stone-300 hover:bg-white/12'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Selected NPC Detail + Roster */}
              <div className="flex-1 overflow-y-auto divide-y divide-white/8">
                {selectedNpcDetail && (
                  <div className="p-3.5 bg-amber-500/[0.06] flex flex-col gap-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <NpcPortrait
                          portrait={selectedNpcDetail.portrait}
                          emotion={selectedNpcDetail.emotion}
                          size={44}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-stone-50 truncate">
                            {selectedNpcDetail.fullName}{' '}
                            {selectedNpcDetail.nickname ? `(${selectedNpcDetail.nickname})` : ''}
                          </div>
                          <div className="text-[11px] text-stone-400">
                            {selectedNpcDetail.age} anni · {selectedNpcDetail.occupation} ·{' '}
                            <span className={emotionTextClass(selectedNpcDetail.emotion)}>
                              {getEmotionLabel(selectedNpcDetail.emotion)}
                            </span>{' '}
                            · {selectedNpcDetail.activityLabel} → {selectedNpcDetail.destinationLabel}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => engineRef.current?.focusNpc(selectedNpcDetail.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[11px] text-stone-100 cursor-pointer"
                        >
                          <Navigation className="w-3 h-3 text-amber-400" />
                          <span>Vai</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openChatWithNpc(selectedNpcDetail.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-[11px] font-semibold cursor-pointer"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>Parla</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-[11px] text-stone-300">
                      <span>{selectedNpcDetail.personalityLabels.join(' · ')}</span>
                      <span className="text-stone-500"> · </span>
                      <span className="text-amber-300">
                        Meta: {selectedNpcDetail.habits.favoritePlaceName}
                      </span>
                    </div>
                    {selectedNpcDetail.backstory && (
                      <div className="text-[11px] text-stone-400 leading-snug">
                        {selectedNpcDetail.backstory.lifeStory}
                      </div>
                    )}

                    <div className="grid grid-cols-5 gap-1.5 text-[10px] font-mono-tabular text-stone-300">
                      <div>Soc: {Math.round(selectedNpcDetail.needs.social)}%</div>
                      <div>Rip: {Math.round(selectedNpcDetail.needs.rest)}%</div>
                      <div>Fame: {Math.round(selectedNpcDetail.needs.hunger)}%</div>
                      <div>Svago: {Math.round(selectedNpcDetail.needs.fun)}%</div>
                      <div>Casa: {Math.round(selectedNpcDetail.needs.homeDuty)}%</div>
                    </div>

                    <div className="text-[11px] text-stone-300">
                      <span className="text-stone-400">Relazioni:</span>{' '}
                      {selectedNpcDetail.friendCount} amici · {selectedNpcDetail.acquaintanceCount}{' '}
                      conoscenti · {selectedNpcDetail.avoidingCount} evitati
                      {selectedNpcDetail.topFriends.length > 0 && (
                        <span className="text-stone-400">
                          {' '}
                          (Vicini:{' '}
                          {selectedNpcDetail.topFriends
                            .slice(0, 3)
                            .map((f) => f.name)
                            .join(', ')}
                          )
                        </span>
                      )}
                    </div>

                    {selectedNpcDetail.memories.length > 0 && (
                      <div className="text-[10px] text-stone-400 flex flex-col gap-0.5">
                        <span className="text-stone-300 font-medium">Memorie recenti:</span>
                        {selectedNpcDetail.memories.slice(0, 3).map((mem) => (
                          <div key={mem.id} className="truncate">
                            • {mem.summary}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {filteredNpcs.map((n) => {
                  const isSelected = selectedNpcDetail?.id === n.id;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => setSelectedNpcId(n.id)}
                      className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected ? 'bg-amber-500/12' : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium text-stone-100 truncate">
                            {n.nickname || n.fullName}
                          </span>
                          {n.role === 'piazza_elder' && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/18 text-amber-300">
                              Gr.{n.elderGroupId + 1}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-400 truncate">
                          {n.occupation} · {n.activityLabel}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-[10px] font-medium ${emotionTextClass(n.emotion)}`}>
                          {getEmotionLabel(n.emotion)}
                        </div>
                        <div className="text-[10px] text-stone-500 truncate max-w-[130px]">
                          {n.destinationLabel}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            /* Sicilian Dictionary Editor Tab */
            <div className="flex-1 flex flex-col overflow-hidden">
              <form
                onSubmit={handleSaveDictEntry}
                className="p-3.5 border-b border-white/10 bg-stone-900/60 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between text-[11px] text-stone-300 font-medium">
                  <span>
                    {editingDictId
                      ? 'Modifica espressione locale di Riesi'
                      : 'Aggiungi frase o espressione locale (Riesi)'}
                  </span>
                  {editingDictId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDictId(null);
                        setDictFormSicilian('');
                        setDictFormItalian('');
                      }}
                      className="text-stone-400 hover:text-stone-200 cursor-pointer"
                    >
                      Annulla
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={dictFormCategory}
                    onChange={(e) =>
                      setDictFormCategory(e.target.value as SicilianDictionaryCategory)
                    }
                    className="bg-stone-950 border border-white/12 rounded-lg px-2 py-1.5 text-[11px] text-stone-100 outline-none"
                  >
                    {DICTIONARY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {getDictionaryCategoryLabel(cat)}
                      </option>
                    ))}
                  </select>
                  <select
                    value={dictFormRegister}
                    onChange={(e) =>
                      setDictFormRegister(
                        e.target.value as 'neutro' | 'anziani' | 'giovani' | 'teso'
                      )
                    }
                    className="bg-stone-950 border border-white/12 rounded-lg px-2 py-1.5 text-[11px] text-stone-100 outline-none"
                  >
                    <option value="neutro">Registro neutro</option>
                    <option value="anziani">Anziani</option>
                    <option value="giovani">Giovani</option>
                    <option value="teso">Teso / Lite</option>
                  </select>
                  <select
                    value={dictFormEmotion}
                    onChange={(e) => setDictFormEmotion(e.target.value as '' | NpcEmotion)}
                    className="bg-stone-950 border border-white/12 rounded-lg px-2 py-1.5 text-[11px] text-stone-100 outline-none"
                  >
                    <option value="">Qualsiasi emozione</option>
                    <option value="calma">Calma</option>
                    <option value="felicita">Felicità</option>
                    <option value="rabbia">Rabbia</option>
                    <option value="frustrazione">Frustrazione</option>
                    <option value="paura">Paura</option>
                    <option value="sorpresa">Sorpresa</option>
                    <option value="tristezza">Tristezza</option>
                  </select>
                </div>

                <input
                  type="text"
                  value={dictFormSicilian}
                  onChange={(e) => setDictFormSicilian(e.target.value)}
                  placeholder="Testo in siciliano (es. Comu va, cumpà?)"
                  className="bg-stone-950 border border-white/12 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-stone-100 outline-none"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={dictFormItalian}
                    onChange={(e) => setDictFormItalian(e.target.value)}
                    placeholder="Traduzione in italiano"
                    className="flex-1 bg-stone-950 border border-white/12 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-stone-100 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!dictFormSicilian.trim() || !dictFormItalian.trim()}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingDictId ? 'Aggiorna' : 'Aggiungi'}</span>
                  </button>
                </div>
              </form>

              <div className="px-3.5 py-2 border-b border-white/8 flex items-center gap-2">
                <input
                  type="text"
                  value={dictSearch}
                  onChange={(e) => setDictSearch(e.target.value)}
                  placeholder="Cerca nel dizionario..."
                  className="flex-1 bg-stone-900 border border-white/12 rounded-lg px-2.5 py-1 text-xs text-stone-100 outline-none"
                />
                <select
                  value={dictCategoryFilter}
                  onChange={(e) =>
                    setDictCategoryFilter(e.target.value as 'all' | SicilianDictionaryCategory)
                  }
                  className="bg-stone-900 border border-white/12 rounded-lg px-2 py-1 text-[11px] text-stone-200 outline-none"
                >
                  <option value="all">Tutte ({dictEntries.length})</option>
                  {DICTIONARY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {getDictionaryCategoryLabel(cat)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-white/8">
                {filteredDictionary.map((entry) => (
                  <div key={entry.id} className="px-3.5 py-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-amber-200 font-medium leading-snug">
                        “{entry.sicilian}”
                      </div>
                      <div className="text-[11px] text-stone-300 mt-0.5 leading-snug">
                        {entry.italian}
                      </div>
                      <div className="text-[10px] text-stone-500 mt-0.5">
                        {getDictionaryCategoryLabel(entry.category)} ·{' '}
                        {entry.origin === 'custom_riesi' ? 'Locale Riesi (Tuo)' : 'Siciliano base'}
                        {entry.emotionHint ? ` · ${getEmotionLabel(entry.emotionHint)}` : ''}
                      </div>
                    </div>
                    {entry.origin === 'custom_riesi' && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditCustomEntry(entry)}
                          className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[10px] text-stone-200 cursor-pointer"
                        >
                          Modifica
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomEntry(entry.id)}
                          className="p-1 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 cursor-pointer"
                          title="Elimina voce personalizzata"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`fixed bottom-5 left-1/2 z-20 w-[min(1080px,96vw)] flex flex-col items-center transition-transform duration-200 ease-out ${
          dockCollapsed
            ? '-translate-x-1/2 translate-y-[calc(100%-34px)]'
            : '-translate-x-1/2 translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-stone-950/92 border border-white/12 border-b-0 rounded-t-xl text-xs font-medium text-stone-300 hover:text-stone-100 transition-colors cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Mostra Controlli</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Nascondi Controlli</span>
            </>
          )}
        </button>

        <div className="w-full bg-stone-950/92 border border-white/12 rounded-2xl p-4 shadow-2xl flex flex-col gap-3.5">
          {/* Row 1: Teleports & Exploration Mode */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(osmData?.teleports || []).map((tp) => {
                const isActive = selectedPoi?.id === tp.id;
                return (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => handleTeleport(tp)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-amber-500 text-stone-950 font-semibold'
                        : 'bg-white/7 text-stone-200 hover:bg-white/14 border border-white/10'
                    }`}
                  >
                    {tp.category === 'panorama' ? (
                      <Compass className="w-3.5 h-3.5" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5" />
                    )}
                    <span>{tp.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 p-1 bg-white/6 border border-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => handleModeChange('aerial')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'aerial'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Vista Aerea</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('street')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'street'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Footprints className="w-3.5 h-3.5" />
                <span>Vista Strada</span>
              </button>
            </div>
          </div>

          {/* Row 2: 24h Clock, Atmosphere, Traffic Density & Sicilian Language Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/8">
            <div className="flex flex-wrap items-center gap-3.5">
              <div className="flex items-center gap-2 text-xs text-stone-300 whitespace-nowrap">
                <button
                  type="button"
                  onClick={handleToggleAutoTime}
                  className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-amber-400 cursor-pointer"
                  title={autoTime ? 'Metti in pausa scorrimento orario' : 'Riprendi scorrimento orario'}
                >
                  {autoTime ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-mono-tabular text-stone-100 w-11">
                  {formatSunHour(sunHour)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={23.75}
                  step={0.25}
                  value={sunHour}
                  onChange={(e) => handleSunChange(parseFloat(e.target.value))}
                  className="riesi-slider w-24"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-stone-300 whitespace-nowrap">
                <CloudFog className="w-4 h-4 text-stone-400 shrink-0" />
                <span>Nebbia</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={fogLevel}
                  onChange={(e) => handleFogChange(parseFloat(e.target.value))}
                  className="riesi-slider w-20"
                />
              </label>

              <label
                className="flex items-center gap-2 text-xs text-stone-300 whitespace-nowrap"
                title={`Veicoli attivi: ${trafficStats?.activeVehicles ?? vehicleCount} · Semafori: ${trafficStats?.trafficLightsCount ?? 0}`}
              >
                <Car className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Traffico</span>
                <span className="font-mono-tabular text-stone-100 w-7 text-right">
                  {vehicleCount}
                </span>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={5}
                  value={vehicleCount}
                  onChange={(e) => handleVehicleCountChange(parseInt(e.target.value, 10))}
                  className="riesi-slider w-24"
                />
              </label>

              <div className="flex items-center gap-1.5 text-xs text-stone-300 whitespace-nowrap">
                <Languages className="w-4 h-4 text-amber-400 shrink-0" />
                <select
                  value={languageMode}
                  onChange={(e) => handleLanguageModeChange(e.target.value as LanguageMode)}
                  className="bg-stone-900 border border-white/12 rounded-lg px-2 py-1 text-xs text-stone-100 outline-none cursor-pointer"
                  title="Lingua dei dialoghi"
                >
                  <option value="bilingual_scn">Siciliano (principale)</option>
                  <option value="scn_only">Solo Siciliano</option>
                  <option value="it_only">Solo Italiano</option>
                </select>
              </div>
            </div>

            <div className="text-[11px] text-stone-400 font-mono-tabular">
              WASD / Frecce: muovi · F / Clic: parla · Esc: chiudi · H: HUD
            </div>
          </div>
        </div>
      </div>

      {/* Loading / Error Overlay */}
      {(loading || errorMsg) && (
        <div className="fixed inset-0 z-50 bg-stone-950 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md w-full flex flex-col items-center gap-4">
            {!errorMsg ? (
              <div className="w-10 h-10 rounded-full border-2 border-amber-500/25 border-t-amber-500 animate-spin" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 font-bold">
                !
              </div>
            )}
            <h2 className="font-display text-2xl font-bold text-stone-50">
              {errorMsg ? 'Connessione OpenStreetMap non riuscita' : 'Costruzione di Riesi in 3D'}
            </h2>
            <p className="text-sm text-stone-400 leading-relaxed">
              {errorMsg ? errorMsg : loadingStatus}
            </p>
            {errorMsg && (
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="mt-2 flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 text-sm font-semibold rounded-xl transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Riprova caricamento</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
