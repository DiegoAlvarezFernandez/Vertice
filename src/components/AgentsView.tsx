import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import type { AgentInfo } from "../types";
import { FLOOR_DEFINITIONS } from "../lib/projectRules";
import { getWorkerStyle } from "./OfficeIllustrations";
import { AGENT_STATE_LABELS, getSpecialistInitials } from "./StatusText";

interface AgentsViewProps {
  agents: AgentInfo[];
}

type Filter = "all" | "active" | "idle";

export function AgentsView({ agents }: AgentsViewProps) {
  const [filter, setFilter] = useState<Filter>("all");

  const stableSlotById = useMemo(() => {
    const counters = new Map<number, number>();
    const map = new Map<string, number>();
    for (const agent of agents) {
      const slot = counters.get(agent.floor) ?? 0;
      map.set(agent.id, slot);
      counters.set(agent.floor, slot + 1);
    }
    return map;
  }, [agents]);

  const filtered = useMemo(() => {
    if (filter === "active") {
      return agents.filter((a) => a.state === "Working" || a.state === "Handoff");
    }
    if (filter === "idle") {
      return agents.filter((a) => a.state === "Idle");
    }
    return agents;
  }, [agents, filter]);

  const activeCount = agents.filter(
    (a) => a.state === "Working" || a.state === "Handoff"
  ).length;
  const totalCompleted = agents.reduce((sum, a) => sum + a.tasksCompleted, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Equipo de agentes
          </h1>
          <p className="mt-1 text-sm text-[#475569] tabular-nums">
            12 especialistas · {activeCount} activos · {totalCompleted} tareas completadas en esta sesión
          </p>
        </div>

        <div
          role="group"
          aria-label="Filtrar agentes"
          className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1"
        >
          {(
            [
              { id: "all", label: "Todos" },
              { id: "active", label: "Activos" },
              { id: "idle", label: "Disponibles" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                filter === item.id
                  ? "bg-[#FFFFFF] text-[#0F172A] shadow-xs"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-6 py-14 text-center">
          <p className="text-sm font-medium text-[#0F172A]">
            No hay agentes en esta categoría ahora mismo.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Cambia el filtro o inicia un nuevo proyecto para asignar tareas.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="px-5 py-3">Especialista</th>
                  <th className="px-5 py-3">Planta</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3">Tarea actual</th>
                  <th className="px-5 py-3 text-right">Completadas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filtered.map((agent) => {
                  const floor = FLOOR_DEFINITIONS.find((f) => f.id === agent.floor);
                  const stableSlot = stableSlotById.get(agent.id) ?? 0;
                  const st = getWorkerStyle(agent.floor * 2 + (stableSlot % 2));
                  const initials = getSpecialistInitials(agent.role, agent.name);
                  const busy = agent.state === "Working";
                  const handoff = agent.state === "Handoff";
                  const errored = agent.state === "Error";
                  const statusDotColor = busy
                    ? "bg-[#1D4ED8]"
                    : handoff
                      ? "bg-[#D97706]"
                      : errored
                        ? "bg-[#DC2626]"
                        : "bg-[#94A3B8]";
                  return (
                    <tr key={agent.id} className="hover:bg-[#F8FAFC] transition-colors duration-150">
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <span className="relative inline-flex h-9 w-9 shrink-0">
                            <span
                              aria-hidden="true"
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-white font-display text-[11px] font-bold tracking-tight text-white shadow-xs"
                              style={{ backgroundColor: st.jacket }}
                            >
                              {initials}
                            </span>
                            <span
                              aria-hidden="true"
                              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#FFFFFF] ${statusDotColor}`}
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F172A] leading-tight">
                              {agent.name}
                            </p>
                            <p className="mt-0.5 text-xs text-[#475569] leading-tight">
                              {agent.role}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-[#1E40AF]">
                            P{agent.floor}
                          </span>
                          <span className="text-xs font-medium text-[#334155]">
                            {floor?.name ?? ""}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            busy
                              ? "text-[#1D4ED8]"
                              : handoff
                                ? "text-[#B45309]"
                                : errored
                                  ? "text-[#B91C1C]"
                                  : "text-[#475569]"
                          }`}
                        >
                          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                          {AGENT_STATE_LABELS[agent.state]}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#475569] max-w-xs truncate">
                        {busy || handoff
                          ? `${agent.activity}${agent.file ? ` · ${agent.file}` : ""}`
                          : "—"}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                        {agent.tasksCompleted}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
