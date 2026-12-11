import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  CheckCheck,
  CheckCircle2,
  Clock,
  Inbox,
  MailOpen,
  PlayCircle,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useBandeja, type CarpetaBandeja, type ItemBandejaApi } from "@/hooks/use-bandeja";
import { cn } from "@/lib/utils";
import { destinoDeEnlace } from "@/lib/enlaces";

export const Route = createFileRoute("/bandeja")({
  head: () => ({
    meta: [
      { title: "Bandeja de entrada | RicoSoft" },
      {
        name: "description",
        content: "Trabajo pendiente asignado a ti o a tus permisos.",
      },
    ],
  }),
  component: Bandeja,
});

const carpetas: { key: CarpetaBandeja; label: string; icon: typeof Inbox }[] = [
  { key: "pendientes", label: "Pendientes", icon: Inbox },
  { key: "en_proceso", label: "En proceso", icon: PlayCircle },
  { key: "resueltas", label: "Resueltas (30 días)", icon: CheckCircle2 },
  { key: "archivadas", label: "Archivadas", icon: Archive },
];

const categorias = [
  { key: "", label: "Todas" },
  { key: "APROBACION", label: "Aprobaciones" },
  { key: "ACCION", label: "Acciones" },
  { key: "REVISION", label: "Revisiones" },
  { key: "INCIDENCIA", label: "Incidencias" },
  { key: "ALERTA", label: "Alertas" },
  { key: "SEGUIMIENTO", label: "Seguimiento" },
];

const estiloPrioridad: Record<ItemBandejaApi["prioridad"], string> = {
  CRITICA: "bg-estado-danger-bg border-estado-danger-border text-estado-danger-fg",
  ALTA: "bg-estado-warning-bg border-estado-warning-border text-estado-warning-fg",
  MEDIA: "bg-blue-50 border-blue-200 text-blue-800",
  BAJA: "bg-slate-50 border-slate-200 text-slate-600",
};

function fechaCorta(iso: string): string {
  return new Date(iso).toLocaleDateString("es-CO", { day: "2-digit", month: "short" });
}

function Accion({
  titulo,
  onClick,
  children,
}: {
  titulo: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={titulo}
      aria-label={titulo}
      onClick={onClick}
      className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-700"
    >
      {children}
    </button>
  );
}

function Bandeja() {
  const navigate = useNavigate();
  const [carpeta, setCarpeta] = useState<CarpetaBandeja>("pendientes");
  const [categoria, setCategoria] = useState("");
  const {
    items,
    conteos,
    loading,
    error,
    tomarItem,
    marcarLeido,
    marcarNoLeido,
    archivar,
    desarchivar,
    eliminar,
  } = useBandeja(carpeta, categoria || undefined);

  const abrir = (item: ItemBandejaApi) => {
    if (!item.leido) marcarLeido(item.id);
    if (item.enlace) navigate(destinoDeEnlace(item.enlace));
  };

  const contadorDe = (k: CarpetaBandeja) =>
    k === "pendientes" ? conteos.pendientes : k === "en_proceso" ? conteos.enProceso : 0;

  return (
    <AppShell
      title="Bandeja de entrada"
      description="Trabajo que requiere tu atención: asignado a ti o a los permisos que tienes."
    >
      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <div className="panel h-max space-y-1 border-slate-200 bg-white p-3 shadow-2xs">
          {carpetas.map((c) => (
            <button
              key={c.key}
              onClick={() => setCarpeta(c.key)}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-semibold transition-colors",
                carpeta === c.key
                  ? "border border-blue-100 bg-blue-50 text-blue-800"
                  : "text-slate-500 hover:bg-slate-100",
              )}
            >
              <c.icon className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-left">{c.label}</span>
              {contadorDe(c.key) > 0 && (
                <span className="rounded-full bg-blue-700 px-1.5 text-xs font-bold text-white">
                  {contadorDe(c.key)}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {categorias.map((c) => (
              <button
                key={c.key}
                onClick={() => setCategoria(c.key)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                  categoria === c.key
                    ? "border-blue-200 bg-blue-50 text-blue-800"
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="panel divide-y divide-slate-100 overflow-hidden border-slate-200 bg-white shadow-2xs">
            {items.map((item) => (
              <div key={item.id} className="flex items-center gap-4 p-4 hover:bg-slate-50">
                <button
                  type="button"
                  onClick={() => abrir(item)}
                  className="min-w-0 flex-1 text-left"
                  disabled={!item.enlace}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {!item.leido && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-700" />
                    )}
                    <p
                      className={cn(
                        "truncate text-sm text-slate-900",
                        item.leido ? "font-semibold" : "font-bold",
                      )}
                    >
                      {item.titulo}
                    </p>
                    <span
                      className={cn(
                        "shrink-0 rounded border px-1.5 py-0.5 text-xs font-bold",
                        estiloPrioridad[item.prioridad],
                      )}
                    >
                      {item.prioridad}
                    </span>
                  </div>
                  {item.descripcion && (
                    <p className="mt-1 truncate text-xs text-slate-500">{item.descripcion}</p>
                  )}
                  <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                    <Clock className="h-3 w-3" />
                    {fechaCorta(item.createdAt)}
                    {item.dueAt && ` · vence ${fechaCorta(item.dueAt)}`}
                  </p>
                </button>
                {item.status === "PENDIENTE" && carpeta !== "archivadas" && (
                  <Button size="sm" variant="outline" onClick={() => tomarItem(item.id)}>
                    Tomar
                  </Button>
                )}
                <div className="flex shrink-0 gap-0.5">
                  {item.leido ? (
                    <Accion titulo="Marcar como no leído" onClick={() => marcarNoLeido(item.id)}>
                      <MailOpen className="h-4 w-4" />
                    </Accion>
                  ) : (
                    <Accion titulo="Marcar como leído" onClick={() => marcarLeido(item.id)}>
                      <CheckCheck className="h-4 w-4" />
                    </Accion>
                  )}
                  {carpeta === "archivadas" ? (
                    <Accion titulo="Desarchivar" onClick={() => desarchivar(item.id)}>
                      <ArchiveRestore className="h-4 w-4" />
                    </Accion>
                  ) : (
                    <Accion titulo="Archivar" onClick={() => archivar(item.id)}>
                      <Archive className="h-4 w-4" />
                    </Accion>
                  )}
                  <Accion titulo="Eliminar de mi bandeja" onClick={() => eliminar(item.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Accion>
                </div>
              </div>
            ))}
            {items.length === 0 && (
              <div className="p-16 text-center text-xs text-slate-500">
                {loading
                  ? "Cargando..."
                  : error
                    ? "No se pudo cargar la bandeja."
                    : "No tienes trabajo en esta carpeta."}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
