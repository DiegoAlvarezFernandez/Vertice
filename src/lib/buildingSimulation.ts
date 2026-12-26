import type {
  AgentInfo,
  FloorSignal,
  FloorWorkState,
  JobSummary,
  ProjectType,
  WorkflowStageId,
} from "../types";

export interface SimulationFloorSnapshot {
  state: FloorWorkState;
  signal: FloorSignal | null;
  note?: string;
}

export interface BuildingSimulationState {
  active: boolean;
  completed: boolean;
  currentFloor: number;
  floors: Record<number, SimulationFloorSnapshot>;
}

export interface SignalTransitionResult {
  nextState: BuildingSimulationState;
  triggerTrip: { fromFloor: number; toFloor: number } | null;
  completedNow: boolean;
}

export interface DirectorStep {
  id: string;
  title: string;
  roleLabel: string;
  message: string;
  highlightFloor: number | null;
  tip?: string;
}

export const PROJECT_TYPE_OPTIONS: {
  id: ProjectType;
  label: string;
  hint: string;
}[] = [
  { id: "software", label: "Software / App", hint: "Web, APIs, componentes o herramientas" },
  { id: "document", label: "Documento", hint: "Informes, guías, propuestas o README" },
  { id: "game", label: "Juego 2D", hint: "Juegos HTML5/Canvas interactivos" },
  { id: "script", label: "Script / CLI", hint: "Automatización, análisis y utilidades" },
];

export const DIRECTOR_STEPS: DirectorStep[] = [
  {
    id: "welcome",
    title: "Bienvenido a Vértice",
    roleLabel: "Mateo Serrano · Director Técnico",
    message:
      "Se llama Vértice porque las 6 plantas convergen en un único punto en la cima: tu proyecto terminado y revisado. Cada especialista trabaja en su escritorio y, al acabar, coge el ascensor central para entregar la carpeta a la planta superior.",
    highlightFloor: null,
    tip: "Esta guía solo se muestra en tu primer inicio; puedes volver a abrirla cuando quieras con el botón «Guía» o la tecla «?».",
  },
  {
    id: "floor-1",
    title: "Planta 1 · Planificación",
    roleLabel: "Arquitecto principal y analista",
    message:
      "Aquí nace todo proyecto. Convertimos tu objetivo en un mapa claro de archivos, secciones o reglas del juego antes de construir nada.",
    highlightFloor: 1,
    tip: "Cuando terminan, suben en el ascensor a la planta 2 con la carpeta del proyecto.",
  },
  {
    id: "floor-2",
    title: "Planta 2 · Diseño de producto",
    roleLabel: "Especialista UX/UI y maquetador",
    message:
      "Definimos la interfaz, los flujos de navegación, la estética visual y la experiencia de lectura o juego para que el resultado sea intuitivo y sólido.",
    highlightFloor: 2,
  },
  {
    id: "floor-3",
    title: "Planta 3 · Taller de desarrollo",
    roleLabel: "Ingenieros de código en paralelo",
    message:
      "Es el corazón del edificio: dividimos el trabajo en bloques inteligentes para redactar, programar o construir mecánicas en paralelo sin pisarse.",
    highlightFloor: 3,
  },
  {
    id: "floor-4",
    title: "Planta 4 · Servicios y lógica",
    roleLabel: "Arquitecto de APIs y datos",
    message:
      "Añadimos la lógica de negocio, endpoints, validaciones, modelos de datos o física del juego para que todo funcione con precisión.",
    highlightFloor: 4,
  },
  {
    id: "floor-5",
    title: "Planta 5 · Integración",
    roleLabel: "Integrador y gestor de dependencias",
    message:
      "Conectamos los módulos entre sí, revisamos referencias cruzadas y dejamos limpias las configuraciones y dependencias del proyecto.",
    highlightFloor: 5,
  },
  {
    id: "floor-6",
    title: "Planta 6 · Calidad y entrega",
    roleLabel: "Auditor de calidad y seguridad",
    message:
      "Ejecutamos la auditoría automática, auto-corregimos fallos críticos y sonará una alerta discreta cuando todo esté listo para previsualizar o descargar en ZIP.",
    highlightFloor: 6,
  },
  {
    id: "controls",
    title: "Control por semáforo en cada planta",
    roleLabel: "Tú tienes el mando en todo momento",
    message:
      "Mientras un proyecto está en curso verás 3 botones en cada planta: rojo para reportar un error, amarillo si necesita revisión y verde para aprobar y subir el trabajo a la planta siguiente.",
    highlightFloor: null,
    tip: "Usa «Nuevo proyecto» arriba a la derecha para empezar tu primera app, documento o juego.",
  },
];

export function createInitialSimulationState(): BuildingSimulationState {
  const floors: Record<number, SimulationFloorSnapshot> = {};
  for (let floor = 1; floor <= 6; floor++) {
    floors[floor] = { state: "idle", signal: null };
  }
  return {
    active: false,
    completed: false,
    currentFloor: 1,
    floors,
  };
}

export function startSimulation(): BuildingSimulationState {
  const state = createInitialSimulationState();
  state.active = true;
  state.currentFloor = 1;
  state.floors[1] = { state: "working", signal: null };
  return state;
}

export function getStageForFloor(floor: number): WorkflowStageId | null {
  if (floor === 1) return "architecture";
  if (floor === 3) return "development";
  if (floor === 6) return "quality";
  return null;
}

export function getNextFloor(floor: number): number | null {
  if (floor < 1 || floor >= 6) return null;
  return floor + 1;
}

/**
 * Pure transition rule for the 3 traffic-light floor buttons during a run.
 * - red: marks floor error and pauses upward advance until resolved
 * - yellow: marks floor as needing review
 * - green: approves floor, schedules elevator courier trip to floor+1 (or completes on floor 6)
 */
export function applySimulationSignal(
  prev: BuildingSimulationState,
  floor: number,
  signal: FloorSignal,
  note?: string
): SignalTransitionResult {
  const floors: Record<number, SimulationFloorSnapshot> = { ...prev.floors };

  if (signal === "red") {
    floors[floor] = {
      state: "error",
      signal: "red",
      note: note?.trim() || "Error señalado en la tarea de esta planta.",
    };
    return {
      nextState: {
        ...prev,
        active: true,
        completed: false,
        currentFloor: floor,
        floors,
      },
      triggerTrip: null,
      completedNow: false,
    };
  }

  if (signal === "yellow") {
    floors[floor] = {
      state: "review",
      signal: "yellow",
      note: note?.trim() || "Marcada para revisión antes de continuar.",
    };
    return {
      nextState: {
        ...prev,
        active: true,
        completed: false,
        currentFloor: floor,
        floors,
      },
      triggerTrip: null,
      completedNow: false,
    };
  }

  // Green: approve current floor and either hand off upward or finish at Floor 6
  floors[floor] = {
    state: "approved",
    signal: "green",
    note: note?.trim() || "Aprobada para pasar a la siguiente planta.",
  };

  const nextFloor = getNextFloor(floor);
  if (nextFloor !== null) {
    // Keep next floor idle briefly until elevator courier finishes delivering
    if (floors[nextFloor]?.state === "idle") {
      floors[nextFloor] = { state: "waiting", signal: null };
    }
    return {
      nextState: {
        ...prev,
        active: true,
        completed: false,
        currentFloor: nextFloor,
        floors,
      },
      triggerTrip: { fromFloor: floor, toFloor: nextFloor },
      completedNow: false,
    };
  }

  return {
    nextState: {
      ...prev,
      active: true,
      completed: true,
      currentFloor: 6,
      floors,
    },
    triggerTrip: null,
    completedNow: true,
  };
}

export function activateFloorAfterTrip(
  prev: BuildingSimulationState,
  targetFloor: number
): BuildingSimulationState {
  if (!prev.active || targetFloor < 1 || targetFloor > 6) return prev;
  const current = prev.floors[targetFloor];
  if (current?.state === "approved") return prev;
  return {
    ...prev,
    currentFloor: targetFloor,
    floors: {
      ...prev.floors,
      [targetFloor]: {
        state: "working",
        signal: null,
      },
    },
  };
}

export interface ResolvedFloorStatus {
  workState: FloorWorkState;
  signal: FloorSignal | null;
  note?: string;
}

export function resolveFloorStatus(
  floor: number,
  simulation: BuildingSimulationState,
  activeJob: JobSummary | null,
  agents: AgentInfo[]
): ResolvedFloorStatus {
  if (simulation.active) {
    const snap = simulation.floors[floor] ?? { state: "idle" as const, signal: null };
    return {
      workState: snap.state,
      signal: snap.signal,
      note: snap.note,
    };
  }

  if (!activeJob) {
    return { workState: "idle", signal: null };
  }

  const persisted = activeJob.floorSignals?.[floor];
  if (persisted?.state === "red") {
    return { workState: "error", signal: "red", note: persisted.note };
  }
  if (persisted?.state === "yellow") {
    return { workState: "review", signal: "yellow", note: persisted.note };
  }
  if (persisted?.state === "green") {
    return { workState: "approved", signal: "green", note: persisted.note };
  }

  const stageId = getStageForFloor(floor);
  if (stageId) {
    const stageState = activeJob.workflow[stageId];
    if (stageState.status === "error") {
      return { workState: "error", signal: "red", note: stageState.detail };
    }
    if (stageState.status === "waiting_confirmation") {
      return { workState: "review", signal: "yellow", note: stageState.detail };
    }
    if (stageState.status === "completed") {
      return { workState: "approved", signal: "green" };
    }
    if (stageState.status === "working") {
      return { workState: "working", signal: null };
    }
  }

  const busyOnFloor = agents.some(
    (a) => a.floor === floor && (a.state === "Working" || a.state === "Handoff")
  );
  if (busyOnFloor) {
    return { workState: "working", signal: null };
  }

  if (activeJob.status === "completed") {
    return { workState: "approved", signal: "green" };
  }

  return { workState: "idle", signal: null };
}

export function getCompletedFloorCount(
  simulation: BuildingSimulationState,
  activeJob: JobSummary | null,
  agents: AgentInfo[]
): number {
  let count = 0;
  for (let floor = 1; floor <= 6; floor++) {
    if (resolveFloorStatus(floor, simulation, activeJob, agents).workState === "approved") {
      count++;
    }
  }
  return count;
}
