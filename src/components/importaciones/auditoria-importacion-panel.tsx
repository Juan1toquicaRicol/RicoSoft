import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Circle,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  Flag,
  Landmark,
  PackageCheck,
  Ship,
  Truck,
  User,
  XCircle,
} from "lucide-react";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import { cn } from "@/lib/utils";
import {
  construirVistaAuditoria,
  type CategoriaAuditoria,
  type EventoAuditoria,
  type TonoAuditoria,
} from "./auditoria-importacion";

const ICONO_CATEGORIA: Record<CategoriaAuditoria, typeof Circle> = {
  Orden: ClipboardList,
  Documentos: FileText,
  Embarque: Ship,
  Tránsito: Truck,
  Pagos: CreditCard,
  Cierre: Flag,
  Recepción: PackageCheck,
  Otros: Landmark,
};

const ESTILO_TONO: Record<TonoAuditoria, { anillo: string; icono: string; borde: string }> = {
  normal: { anillo: "bg-slate-100", icono: "text-slate-600", borde: "border-slate-200" },
  ok: {
    anillo: "bg-estado-success-bg",
    icono: "text-estado-success-fg",
    borde: "border-estado-success-border",
  },
  alerta: {
    anillo: "bg-estado-warning-bg",
    icono: "text-estado-warning-fg",
    borde: "border-estado-warning-border",
  },
  problema: {
    anillo: "bg-estado-danger-bg",
    icono: "text-estado-danger-fg",
    borde: "border-estado-danger-border",
  },
};

const ICONO_TONO: Partial<Record<TonoAuditoria, typeof Circle>> = {
  ok: CheckCircle2,
  alerta: AlertTriangle,
  problema: XCircle,
};

const CATEGORIAS: CategoriaAuditoria[] = [
  "Orden",
  "Documentos",
  "Embarque",
  "Tránsito",
  "Pagos",
  "Recepción",
  "Cierre",
  "Otros",
];

const diaLegible = (clave: string) => {
  const [a, m, d] = clave.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

const hora = (ms: number) =>
  ms ? new Date(ms).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }) : "";

const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

function TarjetaEvento({ e, ultimo }: { e: EventoAuditoria; ultimo: boolean }) {
  const { evento: h } = e;
  const estilo = ESTILO_TONO[e.tono];
  const Icono =
    h.accion === "Documento descargado"
      ? Download
      : (ICONO_TONO[e.tono] ?? ICONO_CATEGORIA[e.categoria]);
  const quien = h.responsable ?? h.actor;
  const automatico = h.origen === "Sistema";

  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!ultimo && (
        <span
          className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-slate-200"
          aria-hidden="true"
        />
      )}
      <span
        className={cn(
          "z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
          estilo.anillo,
        )}
        title={e.categoria}
      >
        <Icono className={cn("h-4 w-4", estilo.icono)} aria-hidden="true" />
      </span>
      <div className={cn("min-w-0 flex-1 rounded-lg border bg-white p-3 shadow-2xs", estilo.borde)}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-bold text-slate-900">{h.accion}</p>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
            {e.categoria}
          </span>
          <span className="ml-auto text-xs font-medium tabular-nums text-slate-500">
            {hora(e.tiempo)}
          </span>
        </div>
        {h.detalle && <p className="mt-1 break-words text-sm text-slate-600">{h.detalle}</p>}
        {h.evidencia && (
          <p className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600">
            <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{h.evidencia.nombre}</span>
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-white">
              {iniciales(quien)}
            </span>
            {quien}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
              automatico ? "bg-violet-100 text-violet-800" : "bg-blue-100 text-blue-800",
            )}
          >
            {automatico ? (
              <Bot className="h-3 w-3" aria-hidden="true" />
            ) : (
              <User className="h-3 w-3" aria-hidden="true" />
            )}
            {automatico ? "Automático" : "Manual"}
          </span>
          {h.origen === "Manual" && h.responsable && h.responsable !== h.actor && (
            <span>registrado por {h.actor}</span>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Pestaña "Auditoría" de la importación: línea de tiempo por día, con filtros por categoría.
 * Las descargas de documentos siguen registradas pero se ocultan salvo que se pidan.
 */
export function AuditoriaImportacion({ orden }: { orden: OrdenCompraIntl }) {
  const [categoria, setCategoria] = useState<CategoriaAuditoria | "todas">("todas");
  const [mostrarDescargas, setMostrarDescargas] = useState(false);

  const vista = useMemo(
    () => construirVistaAuditoria(orden.historial, { categoria, mostrarDescargas }),
    [orden.historial, categoria, mostrarDescargas],
  );
  // Para los contadores de los chips se ignora el filtro de categoría.
  const conteos = useMemo(
    () => construirVistaAuditoria(orden.historial, { mostrarDescargas }),
    [orden.historial, mostrarDescargas],
  );
  const hayDescargas = orden.historial.some((h) => h.accion === "Documento descargado");

  const tarjetas: Array<[string, number, string]> = [
    ["Eventos", conteos.total, "text-slate-900"],
    ["Manuales", conteos.manuales, "text-blue-700"],
    ["Automáticos", conteos.automaticos, "text-violet-700"],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {tarjetas.map(([titulo, n, color]) => (
          <div key={titulo} className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-xs font-semibold text-slate-500">{titulo}</p>
            <p
              className={cn("text-2xl font-bold tabular-nums", n === 0 ? "text-slate-300" : color)}
            >
              {n}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCategoria("todas")}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-semibold",
            categoria === "todas"
              ? "border-slate-800 bg-slate-800 text-white"
              : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50",
          )}
        >
          Todo ({conteos.total})
        </button>
        {CATEGORIAS.filter((c) => (conteos.porCategoria[c] ?? 0) > 0).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategoria(c)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-semibold",
              categoria === c
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50",
            )}
          >
            {c} ({conteos.porCategoria[c]})
          </button>
        ))}
        {hayDescargas && (
          <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={mostrarDescargas}
              onChange={(e) => setMostrarDescargas(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            Mostrar descargas de documentos
            {!mostrarDescargas && vista.descargasOcultas > 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
                {vista.descargasOcultas} ocultas
              </span>
            )}
          </label>
        )}
      </div>

      {vista.visibles === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {orden.historial.length === 0
            ? "Todavía no hay eventos de auditoría registrados para esta importación."
            : "No hay eventos para este filtro."}
        </p>
      ) : (
        <div className="space-y-5">
          {vista.grupos.map((g) => (
            <section key={g.dia} aria-label={diaLegible(g.dia)}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 first-letter:uppercase">
                {diaLegible(g.dia)}
                <span className="ml-2 font-medium normal-case text-slate-500">
                  {g.eventos.length} evento{g.eventos.length === 1 ? "" : "s"}
                </span>
              </h3>
              <ol>
                {g.eventos.map((e, i) => (
                  <TarjetaEvento
                    key={`${e.evento.fecha}-${i}`}
                    e={e}
                    ultimo={i === g.eventos.length - 1}
                  />
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
