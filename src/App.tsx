/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import type {
  AgentInfo,
  ElevatorTrip,
  FloorSignal,
  GenerationProgressEvent,
  JobSummary,
  ProjectType,
  StudioSnapshot,
  TokenUsage,
  UploadFilePayload,
  ViewId,
  WorkflowStageId,
} from "./types";
import { AGENT_ROLES, FLOOR_DEFINITIONS } from "./lib/projectRules";
import { createEmptyTokenUsage, mergeTokenUsage } from "./lib/tokenMetrics";
import {
  resolveSkyStateFromDate,
  shouldOpenGuideOnFirstLaunch,
  type LiveSkyState,
} from "./lib/buildingPhysics";
import { buildExecutiveDossierMarkdown } from "./lib/readinessScore";
import {
  DIRECTOR_STEPS,
  activateFloorAfterTrip,
  applySimulationSignal,
  createInitialSimulationState,
  startSimulation,
  type BuildingSimulationState,
} from "./lib/buildingSimulation";
import {
  playCompletionChime,
  playElevatorDing,
  playSignalTone,
} from "./lib/sound";
import {
  apiFetch,
  authorizedDownload,
  getApiToken,
  registerUnauthorizedHandler,
  setApiToken,
} from "./lib/apiClient";
import { DEMO_BACKEND_REQUIRED_MESSAGE, IS_DEMO_ONLY } from "./lib/demoMode";
import { ApiTokenModal } from "./components/ApiTokenModal";
import { TopBar } from "./components/TopBar";
import { IntroSplash } from "./components/IntroSplash";
import { DirectorGuide } from "./components/DirectorGuide";
import { TowerView } from "./components/TowerView";
import { FloorDetailDrawer } from "./components/FloorDetailDrawer";
import { CommandPalette } from "./components/CommandPalette";

const AgentsView = lazy(() =>
  import("./components/AgentsView").then((m) => ({ default: m.AgentsView }))
);
const FilesView = lazy(() =>
  import("./components/FilesView").then((m) => ({ default: m.FilesView }))
);
const HistoryView = lazy(() =>
  import("./components/HistoryView").then((m) => ({ default: m.HistoryView }))
);
const NewProjectModal = lazy(() =>
  import("./components/NewProjectModal").then((m) => ({ default: m.NewProjectModal }))
);

function LazyViewFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[320px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-6 py-16 text-sm text-[#64748B]"
    >
      <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-[#1D4ED8]" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

const LAST_JOB_KEY = "vertice_active_job_id";
const LEGACY_LAST_JOB_KEY = "torremente_active_job_id";
const GUIDE_SEEN_KEY = "vertice_director_seen";
const SPLASH_SEEN_KEY = "vertice_splash_seen";
const JACKET_COLORS = [
  "#1E3A5F",
  "#475569",
  "#334155",
  "#1D4ED8",
  "#0F766E",
  "#3F4F65",
];

const INITIAL_AGENTS: AgentInfo[] = AGENT_ROLES.map((def) => ({
  ...def,
  state: "Idle",
  jobId: null,
  file: null,
  part: null,
  activity: "Disponible",
  tasksCompleted: 0,
}));

function shouldAutostart(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("autostart") === "1";
  } catch {
    return false;
  }
}

function hasSeenSplashThisSession(): boolean {
  try {
    return sessionStorage.getItem(SPLASH_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export default function App() {
  const autostart = shouldAutostart();
  const [showSplash, setShowSplash] = useState(
    () => !autostart && !hasSeenSplashThisSession()
  );
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState(0);

  const [view, setView] = useState<ViewId>("studio");
  const [agents, setAgents] = useState<AgentInfo[]>(INITIAL_AGENTS);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(() => {
    try {
      const current = localStorage.getItem(LAST_JOB_KEY);
      if (current) return current;
      const legacy = localStorage.getItem(LEGACY_LAST_JOB_KEY);
      if (legacy) {
        localStorage.setItem(LAST_JOB_KEY, legacy);
        return legacy;
      }
      return null;
    } catch {
      return null;
    }
  });
  const [selectedStage, setSelectedStage] = useState<WorkflowStageId>("architecture");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [providerReady, setProviderReady] = useState(true);
  const [streamError, setStreamError] = useState("");
  const [connectionState, setConnectionState] = useState<"connected" | "reconnecting" | "offline">(
    IS_DEMO_ONLY ? "connected" : "reconnecting"
  );
  const [realTokenUsage, setRealTokenUsage] = useState<TokenUsage>(() =>
    createEmptyTokenUsage()
  );
  const [simTokens, setSimTokens] = useState<TokenUsage>(() =>
    createEmptyTokenUsage()
  );
  const [autoTourRunning, setAutoTourRunning] = useState(false);
  const [buildingDisplayMode, setBuildingDisplayMode] = useState<"building" | "list">("building");
  const [skyState, setSkyState] = useState<LiveSkyState>(() =>
    resolveSkyStateFromDate(new Date())
  );
  const [requestedFile, setRequestedFile] = useState<{ path: string; nonce: number } | null>(null);
  const [paletteHighlightFloor, setPaletteHighlightFloor] = useState<number | null>(null);

  const [simulation, setSimulation] = useState<BuildingSimulationState>(() =>
    createInitialSimulationState()
  );
  const [elevatorTrip, setElevatorTrip] = useState<ElevatorTrip | null>(null);
  const [completionAlert, setCompletionAlert] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [liveProgressByJob, setLiveProgressByJob] = useState<
    Record<string, GenerationProgressEvent[]>
  >({});
  const [tokenModalOpen, setTokenModalOpen] = useState(false);

  const tokenPromptResolverRef = useRef<((token: string | null) => void) | null>(null);
  const reconnectAfterAuthRef = useRef<(() => void) | null>(null);
  const tripTimersRef = useRef<number[]>([]);
  const lastHandoffIdRef = useRef<string | null>(null);
  const prevJobStatusRef = useRef<string | null>(null);

  useEffect(() => {
    return registerUnauthorizedHandler(
      () =>
        new Promise<string | null>((resolve) => {
          tokenPromptResolverRef.current = resolve;
          setTokenModalOpen(true);
        })
    );
  }, []);

  const handleTokenCancel = useCallback(() => {
    setTokenModalOpen(false);
    const resolve = tokenPromptResolverRef.current;
    tokenPromptResolverRef.current = null;
    resolve?.(null);
  }, []);

  const handleTokenSubmit = useCallback((token: string, persistInSession: boolean) => {
    setApiToken(token, persistInSession);
    setTokenModalOpen(false);
    const resolve = tokenPromptResolverRef.current;
    tokenPromptResolverRef.current = null;
    resolve?.(token);
    if (token.trim()) {
      reconnectAfterAuthRef.current?.();
    }
  }, []);

  const clearTripTimers = () => {
    for (const id of tripTimersRef.current) {
      window.clearTimeout(id);
    }
    tripTimersRef.current = [];
  };

  useEffect(() => {
    return () => clearTripTimers();
  }, []);

  // Automatically evolve the scenic sky backdrop throughout the real day
  useEffect(() => {
    const syncSky = () => {
      setSkyState(resolveSkyStateFromDate(new Date()));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncSky();
      }
    };
    syncSky();
    const interval = window.setInterval(syncSky, 30_000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  /**
   * Triggers a visible elevator courier trip:
   * 1) worker boards elevator at fromFloor with folder
   * 2) cabin glides UP to toFloor
   * 3) worker delivers folder at toFloor (+ subtle ding)
   * 4) cabin glides BACK DOWN to fromFloor
   * 5) onComplete callback activates the upper floor work animation
   */
  const runElevatorTrip = useCallback(
    (fromFloor: number, toFloor: number, onDelivered?: () => void) => {
      if (fromFloor === toFloor) {
        onDelivered?.();
        return;
      }
      clearTripTimers();
      const tripId = `${fromFloor}-${toFloor}-${Date.now()}`;
      const jacketColor = JACKET_COLORS[(fromFloor * 2) % JACKET_COLORS.length];

      setElevatorTrip({
        id: tripId,
        fromFloor,
        toFloor,
        agentName: `Equipo P${fromFloor}`,
        jacketColor,
        phase: "boarding",
      });

      const t1 = window.setTimeout(() => {
        setElevatorTrip((prev) =>
          prev && prev.id === tripId ? { ...prev, phase: "riding_up" } : prev
        );
      }, 280);

      const t2 = window.setTimeout(() => {
        playElevatorDing();
        setElevatorTrip((prev) =>
          prev && prev.id === tripId ? { ...prev, phase: "delivering" } : prev
        );
        onDelivered?.();
      }, 1150);

      const t3 = window.setTimeout(() => {
        setElevatorTrip((prev) =>
          prev && prev.id === tripId ? { ...prev, phase: "returning_down" } : prev
        );
      }, 2150);

      const t4 = window.setTimeout(() => {
        setElevatorTrip((prev) => (prev && prev.id === tripId ? null : prev));
      }, 3050);

      tripTimersRef.current = [t1, t2, t3, t4];
    },
    []
  );

  const triggerCompletionNotice = useCallback((message: string) => {
    playCompletionChime();
    setCompletionAlert(message);
  }, []);

  const applySnapshot = useCallback((snapshot: StudioSnapshot) => {
    setAgents(snapshot.agents);
    setJobs(snapshot.jobs);
    setProviderReady(snapshot.providerReady);
    if (snapshot.tokenUsage) {
      setRealTokenUsage(snapshot.tokenUsage);
    }
    setStreamError("");

    setLiveProgressByJob((prev) => {
      let changed = false;
      const next: Record<string, GenerationProgressEvent[]> = {};
      for (const [jobId, entries] of Object.entries(prev)) {
        const job = snapshot.jobs.find((j) => j.id === jobId);
        if (job && (job.status === "running" || job.status === "queued")) {
          next[jobId] = entries;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    setActiveJobId((prev) => {
      if (prev && snapshot.jobs.some((j) => j.id === prev)) return prev;
      const latest = snapshot.jobs[0]?.id ?? null;
      try {
        if (latest) localStorage.setItem(LAST_JOB_KEY, latest);
      } catch {
        // Ignore storage errors
      }
      return latest;
    });
  }, []);

  useEffect(() => {
    if (IS_DEMO_ONLY) {
      setConnectionState("connected");
      setStreamError("");
      return;
    }
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let disposed = false;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    let authRequiredForReads = false;
    let bootstrapInFlight = false;

    const loadInitial = async (allowPrompt = true): Promise<boolean> => {
      try {
        let res = await apiFetch("/api/snapshot", undefined, {
          promptOnUnauthorized: false,
        });
        if (res.status === 401) {
          authRequiredForReads = true;
          if (!allowPrompt) {
            return false;
          }
          res = await apiFetch("/api/snapshot", undefined, {
            promptOnUnauthorized: true,
          });
        }
        if (!res.ok) {
          if (!disposed && res.status === 401) {
            setConnectionState("offline");
            setStreamError("Introduce el token de acceso para conectar con Vértice.");
          }
          return false;
        }
        const data = (await res.json()) as StudioSnapshot;
        if (!disposed) {
          applySnapshot(data);
          setConnectionState("connected");
          setStreamError("");
        }
        return true;
      } catch (err) {
        if (!disposed) {
          console.warn("No se pudo obtener snapshot inicial:", err);
          setConnectionState(navigator.onLine ? "reconnecting" : "offline");
          setStreamError("No se pudo conectar con el servidor de Vértice.");
        }
        return false;
      }
    };

    const resolveSseUrl = async (allowPrompt = authRequiredForReads): Promise<string | null> => {
      if (!authRequiredForReads && !getApiToken()) {
        return "/api/events";
      }
      try {
        const res = await apiFetch(
          "/api/auth/sse-ticket",
          { method: "POST" },
          { promptOnUnauthorized: allowPrompt }
        );
        if (res.status === 401) {
          authRequiredForReads = true;
          if (!disposed) {
            setConnectionState("offline");
            setStreamError("Autenticación requerida para el flujo en tiempo real.");
          }
          return null;
        }
        if (!res.ok) {
          return "/api/events";
        }
        const data = (await res.json()) as { ticket?: unknown };
        if (typeof data.ticket === "string" && data.ticket.trim()) {
          return `/api/events?ticket=${encodeURIComponent(data.ticket.trim())}`;
        }
      } catch {
        // Fall through to default URL; EventSource error handler will retry cleanly
      }
      return "/api/events";
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      if (!navigator.onLine) {
        setConnectionState("offline");
        setStreamError("Sin conexión de red. Se reanudará al volver en línea.");
        return;
      }
      const delay = Math.min(15_000, 1_500 * Math.pow(2, attempt));
      attempt = Math.min(attempt + 1, 5);
      setConnectionState("reconnecting");
      setStreamError("Reconectando flujo en tiempo real...");
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, delay);
    };

    const connect = async (allowPrompt = authRequiredForReads) => {
      if (disposed) return;
      source?.close();
      source = null;
      const sseUrl = await resolveSseUrl(allowPrompt);
      if (disposed || !sseUrl) return;
      try {
        source = new EventSource(sseUrl);
        source.onopen = () => {
          if (disposed) return;
          attempt = 0;
          setConnectionState("connected");
          setStreamError("");
        };
        source.addEventListener("snapshot", (event) => {
          if (disposed) return;
          try {
            const snapshot = JSON.parse((event as MessageEvent).data) as StudioSnapshot;
            applySnapshot(snapshot);
            attempt = 0;
            setConnectionState("connected");
          } catch (err) {
            console.warn("Evento snapshot SSE malformado:", err);
          }
        });
        source.addEventListener("tokens", (event) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((event as MessageEvent).data) as {
              jobId?: string;
              jobTokenUsage?: TokenUsage;
              totalTokenUsage?: TokenUsage;
            };
            if (payload.totalTokenUsage) {
              setRealTokenUsage(payload.totalTokenUsage);
            }
            if (payload.jobId && payload.jobTokenUsage) {
              setJobs((prev) =>
                prev.map((j) =>
                  j.id === payload.jobId ? { ...j, tokenUsage: payload.jobTokenUsage } : j
                )
              );
            }
          } catch (err) {
            console.warn("Evento tokens SSE malformado:", err);
          }
        });
        source.addEventListener("progress", (event) => {
          if (disposed) return;
          try {
            const payload = JSON.parse((event as MessageEvent).data) as GenerationProgressEvent;
            if (!payload || !payload.jobId || !payload.file) return;
            setLiveProgressByJob((prev) => {
              const existing = prev[payload.jobId] ?? [];
              const filtered = existing.filter(
                (entry) => !(entry.floor === payload.floor && entry.file === payload.file)
              );
              const nextEntries = [payload, ...filtered].slice(0, 6);
              return { ...prev, [payload.jobId]: nextEntries };
            });
          } catch (err) {
            console.warn("Evento progress SSE malformado:", err);
          }
        });
        source.onerror = () => {
          if (disposed) return;
          source?.close();
          source = null;
          scheduleReconnect();
        };
      } catch (err) {
        console.warn("EventSource no disponible:", err);
        setConnectionState("offline");
        setStreamError("Tu navegador no admite actualizaciones en tiempo real.");
      }
    };

    const bootstrap = async () => {
      if (bootstrapInFlight || disposed) return;
      bootstrapInFlight = true;
      try {
        const loaded = await loadInitial();
        if (disposed) return;
        if (loaded || !authRequiredForReads) {
          await connect();
        }
      } finally {
        bootstrapInFlight = false;
      }
    };

    reconnectAfterAuthRef.current = () => {
      if (disposed || !authRequiredForReads || source || bootstrapInFlight) return;
      attempt = 0;
      clearReconnectTimer();
      void (async () => {
        const loaded = await loadInitial(false);
        if (disposed || !loaded || source) return;
        await connect(false);
      })();
    };

    const handleOnline = () => {
      if (disposed) return;
      attempt = 0;
      clearReconnectTimer();
      void bootstrap();
    };
    const handleOffline = () => {
      if (disposed) return;
      clearReconnectTimer();
      source?.close();
      source = null;
      setConnectionState("offline");
      setStreamError("Sin conexión de red. Se reanudará al volver en línea.");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    void bootstrap();

    return () => {
      disposed = true;
      reconnectAfterAuthRef.current = null;
      clearReconnectTimer();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      source?.close();
    };
  }, [applySnapshot]);

  const activeJob = jobs.find((j) => j.id === activeJobId) ?? null;

  // Watch real backend job handoffs & completion to trigger elevator trips and chime
  useEffect(() => {
    if (!activeJob || simulation.active) return;

    const latestHandoff = [...activeJob.activity]
      .reverse()
      .find(
        (ev) =>
          ev.type === "agent_handoff" &&
          typeof ev.fromFloor === "number" &&
          typeof ev.toFloor === "number" &&
          ev.fromFloor !== ev.toFloor
      );

    if (latestHandoff && latestHandoff.id !== lastHandoffIdRef.current) {
      lastHandoffIdRef.current = latestHandoff.id;
      runElevatorTrip(latestHandoff.fromFloor!, latestHandoff.toFloor!);
    }

    if (
      prevJobStatusRef.current &&
      prevJobStatusRef.current !== "completed" &&
      activeJob.status === "completed"
    ) {
      triggerCompletionNotice(
        "Trabajo completado en la planta 6. Tus archivos están listos para ver o descargar en ZIP."
      );
    }
    prevJobStatusRef.current = activeJob.status;
  }, [activeJob, simulation.active, runElevatorTrip, triggerCompletionNotice]);

  useEffect(() => {
    if (activeJob?.pendingStage) {
      setSelectedStage(activeJob.pendingStage);
    }
  }, [activeJob?.id, activeJob?.pendingStage]);

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
    try {
      sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    let seen: string | null;
    try {
      seen = localStorage.getItem(GUIDE_SEEN_KEY);
    } catch {
      seen = null;
    }
    if (shouldOpenGuideOnFirstLaunch(seen, autostart)) {
      setGuideStep(0);
      setGuideOpen(true);
    }
  }, [autostart]);

  const handleCloseGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      localStorage.setItem(GUIDE_SEEN_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleExportActiveDossier = useCallback(() => {
    if (!activeJob) return;
    const markdown = buildExecutiveDossierMarkdown(activeJob);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `informe-ejecucion-vertice-${activeJob.id}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [activeJob]);

  const handleStartSimulation = () => {
    clearTripTimers();
    setElevatorTrip(null);
    setCompletionAlert(null);
    setAutoTourRunning(false);
    setSimTokens({
      inputTokens: 185,
      outputTokens: 64,
      totalTokens: 249,
      requests: 1,
      estimated: true,
    });
    setSimulation(startSimulation());
    setView("studio");
    playSignalTone("green");
  };

  const handleResetSimulation = () => {
    clearTripTimers();
    setElevatorTrip(null);
    setCompletionAlert(null);
    setAutoTourRunning(false);
    setSimTokens(createEmptyTokenUsage());
    setSimulation(createInitialSimulationState());
  };

  const handleFloorSignal = useCallback(
    (floor: number, signal: FloorSignal, note?: string) => {
      if (simulation.active) {
        playSignalTone(signal);
        const result = applySimulationSignal(simulation, floor, signal, note);
        setSimulation(result.nextState);
        if (signal === "green") {
          setSimTokens((prev) =>
            mergeTokenUsage(prev, {
              inputTokens: 160 + floor * 38,
              outputTokens: 290 + floor * 72,
              totalTokens: 450 + floor * 110,
              requests: 1,
              estimated: true,
            })
          );
        }
        if (result.triggerTrip) {
          const { fromFloor, toFloor } = result.triggerTrip;
          runElevatorTrip(fromFloor, toFloor, () => {
            setSimulation((curr) => activateFloorAfterTrip(curr, toFloor));
          });
        } else if (result.completedNow) {
          setAutoTourRunning(false);
          triggerCompletionNotice(
            "Recorrido completado de la planta 1 a la 6. ¡Así entrega resultados Vértice!"
          );
        }
        return;
      }

      if (!activeJob) return;
      if (IS_DEMO_ONLY) {
        setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
        return;
      }

      void (async () => {
        try {
          const res = await apiFetch(
            `/api/jobs/${encodeURIComponent(activeJob.id)}/floors/${floor}/signal`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ signal, note }),
            }
          );
          let data: { error?: string } | null = null;
          try {
            data = (await res.json()) as { error?: string };
          } catch {
            data = null;
          }
          if (!res.ok) {
            throw new Error(
              data?.error || `No se pudo actualizar la señal de la planta ${floor}.`
            );
          }
          setActionError(null);
          playSignalTone(signal);
          if (signal === "green" && floor < 6) {
            runElevatorTrip(floor, floor + 1);
          } else if (signal === "green" && floor === 6) {
            triggerCompletionNotice(
              "Planta 6 aprobada. Tu proyecto está listo para previsualizar o descargar en ZIP."
            );
          }
        } catch (err) {
          setActionError(
            err instanceof Error
              ? err.message
              : `Error de red al actualizar la planta ${floor}.`
          );
        }
      })();
    },
    [activeJob, runElevatorTrip, simulation, triggerCompletionNotice]
  );

  // Subtle live simulated token accrual while a demo floor actively works
  useEffect(() => {
    if (!simulation.active || simulation.completed || elevatorTrip !== null) return;
    const interval = window.setInterval(() => {
      setSimTokens((prev) =>
        mergeTokenUsage(prev, {
          inputTokens: 14,
          outputTokens: 32,
          totalTokens: 46,
          requests: 0,
          estimated: true,
        })
      );
    }, 1100);
    return () => window.clearInterval(interval);
  }, [simulation.active, simulation.completed, elevatorTrip]);

  // Auto-recorrido sequencer: advances floor 1 -> 6 automatically with elevator trips
  useEffect(() => {
    if (!autoTourRunning || !simulation.active || simulation.completed || elevatorTrip !== null) {
      return;
    }
    const timer = window.setTimeout(() => {
      handleFloorSignal(simulation.currentFloor, "green");
    }, 1450);
    return () => window.clearTimeout(timer);
  }, [autoTourRunning, simulation.active, simulation.completed, simulation.currentFloor, elevatorTrip, handleFloorSignal]);

  // Handy global keyboard shortcuts (Ctrl/Cmd+K, ?, B, L) when not typing inside inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!showSplash) setPaletteOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (showSplash || modalOpen || paletteOpen) return;

      if (e.key === "?") {
        e.preventDefault();
        setGuideStep(0);
        setGuideOpen((prev) => !prev);
      } else if ((e.key === "b" || e.key === "B") && view === "studio") {
        setBuildingDisplayMode("building");
      } else if ((e.key === "l" || e.key === "L") && view === "studio") {
        setBuildingDisplayMode("list");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, paletteOpen, showSplash, view]);

  const handleInspectFloor = (floor: number, stageId?: WorkflowStageId) => {
    setView("studio");
    if (!activeJob) {
      setPaletteHighlightFloor(floor);
      window.setTimeout(() => {
        setPaletteHighlightFloor((prev) => (prev === floor ? null : prev));
      }, 2200);
      return;
    }
    if (stageId) setSelectedStage(stageId);
    setDrawerOpen(true);
  };

  const handleOpenFileFromPalette = (filePath: string) => {
    setRequestedFile({ path: filePath, nonce: Date.now() });
    setView("files");
  };

  const handleCreateProject = async (
    goal: string,
    files: UploadFilePayload[],
    projectType: ProjectType,
    maxTokensBudget?: number
  ) => {
    if (IS_DEMO_ONLY) {
      setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
      throw new Error(DEMO_BACKEND_REQUIRED_MESSAGE);
    }
    const payload: {
      goal: string;
      files: UploadFilePayload[];
      projectType: ProjectType;
      maxTokensBudget?: number;
    } = { goal, files, projectType };
    if (
      typeof maxTokensBudget === "number" &&
      Number.isFinite(maxTokensBudget) &&
      maxTokensBudget > 0
    ) {
      payload.maxTokensBudget = Math.round(maxTokensBudget);
    }
    const res = await apiFetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "No se pudo iniciar el proyecto.");
    }
    const created = data as JobSummary;
    setSimulation(createInitialSimulationState());
    setActiveJobId(created.id);
    setSelectedStage(created.mode === "modify" ? "development" : "architecture");
    setView("studio");
    try {
      localStorage.setItem(LAST_JOB_KEY, created.id);
    } catch {
      // Ignore storage errors
    }
  };

  const handleReviewSubmit = async (
    jobId: string,
    stage: WorkflowStageId,
    action: "approve" | "revise",
    feedback: string
  ) => {
    if (IS_DEMO_ONLY) {
      setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
      throw new Error(DEMO_BACKEND_REQUIRED_MESSAGE);
    }
    const res = await apiFetch(
      `/api/jobs/${encodeURIComponent(jobId)}/review/${encodeURIComponent(stage)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, feedback }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "No se pudo registrar tu decisión.");
    }
    if (action === "approve") {
      const originFloor = stage === "architecture" ? 1 : stage === "development" ? 3 : 6;
      if (originFloor < 6) runElevatorTrip(originFloor, originFloor + 1);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    if (IS_DEMO_ONLY) {
      setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
      throw new Error(DEMO_BACKEND_REQUIRED_MESSAGE);
    }
    const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "No se pudo detener el proyecto.");
    }
  };

  const handleRetryFile = async (jobId: string, filePath: string) => {
    if (IS_DEMO_ONLY) {
      setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
      throw new Error(DEMO_BACKEND_REQUIRED_MESSAGE);
    }
    const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/files/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: filePath }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "No se pudo reintentar el archivo.");
    }
  };

  const handleResumeBudget = async (jobId: string, newBudget?: number) => {
    if (IS_DEMO_ONLY) {
      setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
      throw new Error(DEMO_BACKEND_REQUIRED_MESSAGE);
    }
    const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newBudget !== undefined ? { newBudget } : {}),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "No se pudo reanudar el proyecto.");
    }
  };

  const handleOpenJob = (jobId: string) => {
    setSimulation(createInitialSimulationState());
    setActiveJobId(jobId);
    const target = jobs.find((j) => j.id === jobId);
    if (target?.pendingStage) {
      setSelectedStage(target.pendingStage);
    } else if (target?.quality) {
      setSelectedStage("quality");
    } else if (target?.files.length) {
      setSelectedStage("development");
    } else {
      setSelectedStage("architecture");
    }
    setView("studio");
    try {
      localStorage.setItem(LAST_JOB_KEY, jobId);
    } catch {
      // Ignore storage errors
    }
  };

  const handleOpenJobFiles = (jobId: string) => {
    setSimulation(createInitialSimulationState());
    setActiveJobId(jobId);
    setView("files");
    try {
      localStorage.setItem(LAST_JOB_KEY, jobId);
    } catch {
      // Ignore storage errors
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    if (IS_DEMO_ONLY) {
      setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    try {
      const res = await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        let message = "No se pudo eliminar el proyecto.";
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) message = data.error;
        } catch {
          // Keep default error message
        }
        setActionError(message);
        return;
      }
      setActionError(null);
      if (activeJobId === jobId) {
        setActiveJobId(null);
        setDrawerOpen(false);
        try {
          localStorage.removeItem(LAST_JOB_KEY);
          localStorage.removeItem(LEGACY_LAST_JOB_KEY);
        } catch {
          // Ignore storage errors
        }
      }
    } catch {
      setActionError("No se pudo conectar con el servidor para eliminar el proyecto.");
    }
  };

  const highlightFloor = guideOpen
    ? (DIRECTOR_STEPS[guideStep]?.highlightFloor ?? null)
    : paletteHighlightFloor;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {showSplash && <IntroSplash onFinish={handleSplashFinish} />}

      <TopBar
        activeView={view}
        onNavigate={setView}
        onNewProject={() => setModalOpen(true)}
        onOpenSearch={() => setPaletteOpen(true)}
      />

      {IS_DEMO_ONLY && (
        <div
          role="note"
          className="border-b border-[#CBD5E1] bg-[#F1F5F9] px-4 py-1 text-center text-[11px] font-medium text-[#334155]"
        >
          Demo estática en navegador · Sin conexión a Gemini ni backend. Usa «Probar recorrido» para explorar las 6 plantas.
        </div>
      )}

      <main
        className={`mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 ${
          view === "studio" ? "py-2 sm:py-2.5" : "py-4 sm:py-6"
        }`}
      >
        {!IS_DEMO_ONLY && !providerReady && view !== "studio" && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <p>
              No se detectó <span className="font-mono font-medium">GEMINI_API_KEY</span>{" "}
              en el servidor. Añádela en Secrets para ejecutar proyectos reales (puedes usar
              «Probar recorrido» en el edificio sin clave).
            </p>
          </div>
        )}

        {!IS_DEMO_ONLY && (connectionState !== "connected" || streamError) && view !== "studio" && (
          <div
            role="status"
            className={`mb-5 rounded-lg border px-4 py-2.5 text-xs ${
              connectionState === "offline"
                ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
            }`}
          >
            {streamError ||
              (connectionState === "offline"
                ? "Sin conexión con el servidor."
                : "Reconectando flujo en tiempo real...")}
          </div>
        )}

        {/* Dedicated pure building view: ONLY the building (Edificio & Lista modes) */}
        {view === "studio" && (
          <TowerView
            agents={agents}
            activeJob={activeJob}
            simulation={simulation}
            elevatorTrip={elevatorTrip}
            highlightFloor={highlightFloor}
            skyState={skyState}
            tokenUsage={simulation.active ? simTokens : realTokenUsage}
            tokenSource={simulation.active ? "demo" : "real"}
            autoTourRunning={autoTourRunning}
            displayMode={buildingDisplayMode}
            providerReady={providerReady}
            connectionState={connectionState}
            onDisplayModeChange={setBuildingDisplayMode}
            onReplayGuide={() => {
              setGuideStep(0);
              setGuideOpen(true);
            }}
            onStartSimulation={handleStartSimulation}
            onResetSimulation={handleResetSimulation}
            onToggleAutoTour={() => setAutoTourRunning((prev) => !prev)}
            onFloorSignal={handleFloorSignal}
            onInspectFloor={handleInspectFloor}
          />
        )}

        {view === "agents" && (
          <Suspense fallback={<LazyViewFallback label="Cargando especialistas..." />}>
            <AgentsView agents={agents} />
          </Suspense>
        )}
        {view === "files" && (
          <Suspense fallback={<LazyViewFallback label="Cargando archivos..." />}>
            <FilesView
              activeJob={activeJob}
              requestedFile={requestedFile}
              onNewProject={() => setModalOpen(true)}
              onRetryFile={handleRetryFile}
            />
          </Suspense>
        )}
        {view === "history" && (
          <Suspense fallback={<LazyViewFallback label="Cargando historial..." />}>
            <HistoryView
              jobs={jobs}
              activeJobId={activeJobId}
              totalTokenUsage={realTokenUsage}
              onOpenJob={handleOpenJob}
              onOpenJobFiles={handleOpenJobFiles}
              onDeleteJob={handleDeleteJob}
              onNewProject={() => setModalOpen(true)}
              onTryDemo={() => {
                setView("studio");
                handleStartSimulation();
              }}
            />
          </Suspense>
        )}
      </main>

      {/* Stacked notifications container so completion and error toasts never overlap */}
      {(completionAlert || actionError) && (
        <div className="pointer-events-none fixed bottom-4 left-4 right-4 z-50 flex flex-col gap-2.5 sm:left-auto sm:right-6 sm:bottom-6 sm:w-96">
          {/* Completion alert toast with sound notification */}
          {completionAlert && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[#86EFAC] bg-[#FFFFFF] p-4 shadow-xl vt-drawer-in"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 text-[#16A34A] mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0F172A]">
                  Trabajo completado
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#475569]">
                  {completionAlert}
                </p>
                {activeJob && (
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCompletionAlert(null);
                        setView("files");
                      }}
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                    >
                      {activeJob.primaryDeliverable
                        ? "Abrir entregable principal"
                        : "Ver archivos y vista previa"}
                    </button>
                    {activeJob.primaryDeliverable?.mdPath && (
                      <button
                        type="button"
                        onClick={() => {
                          if (IS_DEMO_ONLY) {
                            setActionError(DEMO_BACKEND_REQUIRED_MESSAGE);
                            return;
                          }
                          authorizedDownload(
                            `/api/jobs/${encodeURIComponent(activeJob.id)}/deliverable/docx`,
                            `documento-${activeJob.id}.docx`
                          ).catch((err) => {
                            setActionError(
                              err instanceof Error
                                ? err.message
                                : "No se pudo descargar el archivo .docx."
                            );
                          });
                        }}
                        disabled={IS_DEMO_ONLY}
                        title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                        className="text-xs font-semibold text-[#0F172A] hover:underline disabled:opacity-50"
                      >
                        Descargar .docx
                      </button>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCompletionAlert(null)}
                aria-label="Cerrar aviso"
                className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Dismissible action error alert for signal/delete failures */}
          {actionError && (
            <div
              role="alert"
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 shadow-xl vt-drawer-in"
            >
              <AlertCircle className="w-5 h-5 shrink-0 text-[#DC2626] mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#991B1B]">
                  No se pudo completar la acción
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#7F1D1D]">
                  {actionError}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Cerrar alerta de error"
                className="rounded p-1 text-[#991B1B] hover:bg-[#FEE2E2]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Technical Director step-by-step interactive walkthrough */}
      <DirectorGuide
        open={guideOpen && !showSplash}
        stepIndex={guideStep}
        onStepChange={setGuideStep}
        onClose={handleCloseGuide}
        onStartProject={() => setModalOpen(true)}
        onTryDemo={handleStartSimulation}
      />

      {/* Slide-over drawer for stage review / file inspection when clicking a floor */}
      <FloorDetailDrawer
        open={drawerOpen}
        job={activeJob}
        selectedStage={selectedStage}
        liveProgress={activeJob ? liveProgressByJob[activeJob.id] : undefined}
        onSelectStage={setSelectedStage}
        onClose={() => setDrawerOpen(false)}
        onReviewSubmit={handleReviewSubmit}
        onCancelJob={handleCancelJob}
        onRetryFile={handleRetryFile}
        onResumeBudget={handleResumeBudget}
        onOpenFiles={() => setView("files")}
      />

      <ApiTokenModal
        open={tokenModalOpen}
        onCancel={handleTokenCancel}
        onSubmit={handleTokenSubmit}
      />

      {modalOpen && (
        <Suspense fallback={null}>
          <NewProjectModal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            onSubmit={handleCreateProject}
          />
        </Suspense>
      )}

      <CommandPalette
        open={paletteOpen}
        hasActiveJob={Boolean(activeJob)}
        jobs={jobs}
        activeJob={activeJob}
        floors={FLOOR_DEFINITIONS}
        onClose={() => setPaletteOpen(false)}
        onNewProject={() => setModalOpen(true)}
        onStartDemo={handleStartSimulation}
        onOpenGuide={() => {
          setGuideStep(0);
          setGuideOpen(true);
        }}
        onNavigate={setView}
        onDisplayMode={setBuildingDisplayMode}
        onExportDossier={handleExportActiveDossier}
        onInspectFloor={handleInspectFloor}
        onOpenJob={handleOpenJob}
        onOpenFile={handleOpenFileFromPalette}
      />
    </div>
  );
}
