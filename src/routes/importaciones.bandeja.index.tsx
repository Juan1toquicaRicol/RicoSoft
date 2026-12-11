import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Inbox, Paperclip } from "lucide-react";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type OrdenListaCorreos, useCorreosBandeja } from "@/hooks/use-importaciones-bandeja";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

export const Route = createFileRoute("/importaciones/bandeja/")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER),
  head: () => ({
    meta: [
      { title: "Bandeja de Correos | RicoSoft" },
      {
        name: "description",
        content: "Correos de proveedores de importaciones procesados automáticamente.",
      },
    ],
  }),
  component: BandejaCorreosPage,
});

const ESTADOS_FILTRO = [
  "Todos",
  "PENDIENTE",
  "CLASIFICADO",
  "EXTRAIDO",
  "REQUIERE_REVISION",
  "RESUELTO",
  "ERROR",
] as const;

const LECTURA_FILTRO = [
  { valor: "todos", etiqueta: "Todos", leido: undefined },
  { valor: "leidos", etiqueta: "Leídos en Gmail", leido: true },
  { valor: "no-leidos", etiqueta: "No leídos en Gmail", leido: false },
] as const;

const TAMANOS_PAGINA = [25, 50, 100] as const;
const MINIMO_BUSQUEDA = 2;

const ORDEN_OPCIONES: { valor: OrdenListaCorreos; etiqueta: string }[] = [
  { valor: "fecha", etiqueta: "Fecha" },
  { valor: "remitente", etiqueta: "Remitente" },
  { valor: "estado", etiqueta: "Estado" },
  { valor: "responsable", etiqueta: "Responsable" },
];

function BandejaCorreosPage() {
  const [lecturaSel, setLecturaSel] = useState<(typeof LECTURA_FILTRO)[number]["valor"]>("todos");
  const [estadoSel, setEstadoSel] = useState<(typeof ESTADOS_FILTRO)[number]>("Todos");
  const [busqueda, setBusqueda] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof TAMANOS_PAGINA)[number]>(25);
  const [sort, setSort] = useState<OrdenListaCorreos>("fecha");
  const [order, setOrder] = useState<"asc" | "desc">("desc");

  // La búsqueda se envía con una pequeña espera y solo con 2 o más caracteres.
  useEffect(() => {
    const texto = busqueda.trim();
    const espera = setTimeout(() => {
      setQ(texto.length >= MINIMO_BUSQUEDA ? texto : "");
      setPage(1);
    }, 350);
    return () => clearTimeout(espera);
  }, [busqueda]);

  const { correos, total, loading, error } = useCorreosBandeja({
    ...(q ? { q } : {}),
    ...(estadoSel === "Todos" ? {} : { estado: estadoSel }),
    leido: LECTURA_FILTRO.find((l) => l.valor === lecturaSel)?.leido,
    page,
    pageSize,
    sort,
    order,
  });

  const totalPaginas = Math.max(1, Math.ceil(total / pageSize));
  // Si el total bajó (p. ej. se resolvieron correos) y la página quedó fuera de rango.
  useEffect(() => {
    if (!loading && page > totalPaginas) setPage(totalPaginas);
  }, [loading, page, totalPaginas]);

  return (
    <AppShell
      title="Bandeja de Correos"
      description="Correos de proveedores de importaciones ingeridos y procesados automáticamente por la Bandeja Inteligente."
      actions={
        <Link
          to="/importaciones"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Volver a Importaciones
        </Link>
      }
    >
      <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4 bg-white">
          <Input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por asunto, remitente, proveedor, orden, adjunto o responsable..."
            aria-label="Buscar correos"
            maxLength={100}
            className="h-9 w-full max-w-xl bg-white text-xs border-slate-300 shadow-2xs"
          />
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            Ordenar por
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as OrdenListaCorreos);
                setPage(1);
              }}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700"
            >
              {ORDEN_OPCIONES.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.etiqueta}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              setOrder((o) => (o === "desc" ? "asc" : "desc"));
              setPage(1);
            }}
            className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            aria-label={order === "desc" ? "Orden descendente" : "Orden ascendente"}
          >
            {order === "desc" ? "Descendente" : "Ascendente"}
          </button>
          {busqueda.trim().length === 1 && (
            <span className="text-xs text-slate-500">
              Escribe al menos {MINIMO_BUSQUEDA} caracteres para buscar.
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2 border-b border-slate-200 p-4 bg-slate-50/80">
          {ESTADOS_FILTRO.map((e) => (
            <button
              key={e}
              onClick={() => {
                setEstadoSel(e);
                setPage(1);
              }}
              className={`rounded-md border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                estadoSel === e
                  ? "border-blue-700 bg-blue-800 text-white shadow-2xs"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {e === "Todos" ? "Todos" : e.replace(/_/g, " ")}
            </button>
          ))}
          <span className="mx-1 self-stretch border-l border-slate-300" />
          {LECTURA_FILTRO.map((l) => (
            <button
              key={l.valor}
              onClick={() => {
                setLecturaSel(l.valor);
                setPage(1);
              }}
              className={`rounded-md border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                lecturaSel === l.valor
                  ? "border-blue-700 bg-blue-800 text-white shadow-2xs"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {l.etiqueta}
            </button>
          ))}
        </div>

        {loading ? (
          <BloqueCargando className="p-8" etiqueta="Cargando..." />
        ) : error ? (
          <div className="p-8 text-center text-xs text-estado-danger-fg">{error}</div>
        ) : correos.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="No hay correos"
            description={
              q
                ? "Ningún correo coincide con la búsqueda y los filtros elegidos."
                : "Todavía no ha llegado ningún correo a la Bandeja Inteligente con este filtro."
            }
          />
        ) : (
          <Table>
            <TableHeader className="bg-slate-100/80">
              <TableRow className="hover:bg-slate-100/80">
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                  Fecha
                </TableHead>
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                  Remitente / Asunto
                </TableHead>
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                  Proveedor
                </TableHead>
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                  Orden
                </TableHead>
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                  Clasificación
                </TableHead>
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                  Estado
                </TableHead>
                <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                  Adjuntos
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {correos.map((c) => (
                <TableRow key={c.id} className="hover:bg-slate-50">
                  <TableCell className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                    {new Date(c.fechaRecibido).toLocaleDateString("es-CO")}
                  </TableCell>
                  <TableCell className="px-4 py-2.5">
                    <Link
                      to="/importaciones/bandeja/$id"
                      params={{ id: c.id }}
                      className="block max-w-xs"
                    >
                      <p className="text-xs font-bold text-slate-900 truncate">{c.asunto}</p>
                      {c.leidoEnGmail !== null && c.leidoEnGmail !== undefined && (
                        <p className="text-xs font-semibold text-slate-500">
                          {c.leidoEnGmail ? "Leído en Gmail" : "No leído en Gmail"}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 truncate">{c.remitente}</p>
                      <p className="text-xs text-slate-600">
                        {c.origenes?.map((o) => o.buzon.direccion).join(" · ") || "Origen anterior"}
                      </p>
                      <p className="text-xs text-slate-600">
                        {c.responsable?.nombre ?? "Sin responsable"}
                      </p>
                    </Link>
                  </TableCell>
                  <TableCell className="px-4 py-2.5 text-xs text-slate-700">
                    {c.proveedor?.nombre ?? "—"}
                  </TableCell>
                  <TableCell className="px-4 py-2.5 text-xs text-slate-700">
                    {c.ordenCompra?.numeroOrden ?? "—"}
                  </TableCell>
                  <TableCell className="px-4 py-2.5 text-xs text-slate-700">
                    {c.clasificacion?.replace(/_/g, " ") ?? "—"}
                  </TableCell>
                  <TableCell className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={
                          c.estadoProcesamiento === "REQUIERE_REVISION"
                            ? "border-slate-300 bg-slate-900 text-white"
                            : c.estadoProcesamiento === "ERROR"
                              ? "border-estado-danger-border bg-estado-danger-bg text-estado-danger-fg"
                              : "border-slate-300 bg-slate-50 text-slate-700"
                        }
                      >
                        {c.estadoProcesamiento === "REQUIERE_REVISION" && (
                          <AlertTriangle className="h-3 w-3 mr-1 inline" />
                        )}
                        {c.estadoProcesamiento.replace(/_/g, " ")}
                      </Badge>
                      {c._count.excepciones > 0 && (
                        <span className="text-xs font-semibold text-slate-500">
                          {c._count.excepciones} excepción(es)
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-2.5 text-right text-xs text-slate-600">
                    {c._count.adjuntos > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Paperclip className="h-3 w-3" /> {c._count.adjuntos}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {!loading && !error && total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-3 text-xs text-slate-600">
            <span>
              {total} {total === 1 ? "correo" : "correos"} · Página {Math.min(page, totalPaginas)}{" "}
              de {totalPaginas}
            </span>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 font-semibold">
                Por página
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value) as (typeof TAMANOS_PAGINA)[number]);
                    setPage(1);
                  }}
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700"
                >
                  {TAMANOS_PAGINA.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 rounded-md border border-slate-300 bg-white px-3 font-bold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= totalPaginas}
                onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}
                className="h-8 rounded-md border border-slate-300 bg-white px-3 font-bold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
