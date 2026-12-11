import { ChevronDown, FileText, Mail, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AsociarEmbarqueIa } from "./asociar-embarque-ia-control";
import {
  agruparDocumentosCorreo,
  resumenDocumentosCorreo,
  soporteSugeridoPorIa,
  type DocumentoCorreoEntrada,
  type VistaDocumentoCorreo,
} from "./documentos-correo";
import { CLASES_TONO, lecturaIaVista } from "./lectura-ia";
import { LecturaIa } from "./lectura-ia-panel";
import { CorreoDocumentoDialog } from "./correo-documento-dialog";
import { ConfirmarSoporteIa } from "./confirmar-soporte-ia";

interface Props {
  ordenId: string;
  documentos: DocumentoCorreoEntrada[];
  canManage: boolean;
  /** Asociar a embarque exige IMPORTACIONES_GESTIONAR_TRANSITO. */
  puedeAsociarEmbarque: boolean;
  /** Abrir el correo completo exige IMPORTACIONES_CORREOS_VER. */
  puedeVerCorreos?: boolean;
  onAsociado: () => void;
  onVer: (documentoId: string) => void;
  onEliminar: (documentoId: string, nombre: string) => void;
}

function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-semibold",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{titulo}</p>
      {children}
    </div>
  );
}

function FilaDocumento({
  v,
  ordenId,
  canManage,
  puedeAsociarEmbarque,
  puedeVerCorreos = false,
  onAsociado,
  onVer,
  onEliminar,
}: { v: VistaDocumentoCorreo } & Omit<Props, "documentos">) {
  const [abierto, setAbierto] = useState(false);
  const [correoAbierto, setCorreoAbierto] = useState(false);
  const ia = lecturaIaVista(v.extraccionIa);
  const sugerido = puedeAsociarEmbarque ? soporteSugeridoPorIa(v) : null;
  const fecha = new Date(v.fecha).toLocaleDateString("es-CO");

  return (
    <li className="px-3 py-2.5">
      <div className="flex items-start gap-3">
        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="block max-w-full truncate text-left text-xs font-semibold text-blue-700 hover:underline"
            onClick={() => onVer(v.id)}
            title={v.nombre}
          >
            {v.nombre}
          </button>
          <p className="mt-0.5 text-xs text-slate-500">
            {v.etiqueta} · correo del {fecha}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {v.escaneado && (
            <Chip className="border-estado-warning-border bg-estado-warning-bg text-estado-warning-fg">
              Escaneado
            </Chip>
          )}
          {ia && (
            <Chip className={CLASES_TONO[ia.tono]}>
              {ia.etiqueta}
              {ia.tono === "revision" && " · revisar"}
            </Chip>
          )}
          {v.archivado ? (
            <Chip className="border-estado-success-border bg-estado-success-bg text-estado-success-fg">
              Archivado
            </Chip>
          ) : (
            <Chip className="border-slate-300 bg-slate-100 text-slate-600">Sin archivar</Chip>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {puedeVerCorreos && (
            <button
              type="button"
              className="rounded p-1 text-slate-500 hover:bg-slate-100"
              aria-label="Ver correo"
              title="Ver correo de origen"
              onClick={() => setCorreoAbierto(true)}
            >
              <Mail className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            className="rounded p-1 text-slate-500 hover:bg-slate-100"
            aria-expanded={abierto}
            aria-label={abierto ? "Ocultar detalle" : "Ver detalle"}
            title={abierto ? "Ocultar detalle" : "Ver detalle"}
            onClick={() => setAbierto((a) => !a)}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", abierto && "rotate-180")} />
          </button>
          {canManage && (
            <button
              type="button"
              className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
              onClick={() => onEliminar(v.id, v.nombre)}
              title="Eliminar"
              aria-label="Eliminar documento"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {sugerido && (
        <ConfirmarSoporteIa
          ordenId={ordenId}
          documentoId={v.id}
          tipoSugerido={sugerido}
          onArchivado={onAsociado}
        />
      )}

      {abierto && (
        <div className="ml-7 mt-2.5 grid gap-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs md:grid-cols-3">
          <Seccion titulo="Datos leídos">
            {v.datos.length === 0 ? (
              <p className="text-slate-500">No se leyeron datos con las reglas.</p>
            ) : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                {v.datos.map((d) => (
                  <div key={d.campo} className="contents">
                    <dt className="font-semibold text-slate-600">{d.campo}</dt>
                    <dd className="break-words text-slate-800">{d.valor}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Seccion>

          <Seccion titulo="Dónde quedó">
            {v.archivadoEn.length === 0 ? (
              <p className="text-slate-500">No se archivó en ningún lugar.</p>
            ) : (
              <ul className="list-disc space-y-0.5 pl-4 font-medium text-estado-success-fg">
                {v.archivadoEn.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            {v.novedades.map((n) => (
              <p key={n} className="text-slate-500">
                {n}
              </p>
            ))}
          </Seccion>

          <Seccion titulo="Lectura de IA">
            {ia ? (
              <LecturaIa extraccion={v.extraccionIa} />
            ) : (
              <p className="text-slate-500">Sin lectura de IA.</p>
            )}
            {puedeAsociarEmbarque && v.extraccionIa?.estado === "ok" && (
              <AsociarEmbarqueIa
                ordenId={ordenId}
                documentoId={v.id}
                clasificacion={v.clasificacion}
                onAsociado={onAsociado}
              />
            )}
          </Seccion>
        </div>
      )}
      {puedeVerCorreos && (
        <CorreoDocumentoDialog
          ordenId={ordenId}
          documentoId={v.id}
          nombreDocumento={v.nombre}
          abierto={correoAbierto}
          onCerrar={() => setCorreoAbierto(false)}
        />
      )}
    </li>
  );
}

/** Documentos que llegaron por correo, agrupados por tipo; el detalle de cada uno se despliega. */
export function DocumentosCorreoPanel({ documentos, ...resto }: Props) {
  const grupos = agruparDocumentosCorreo(documentos);
  const resumen = resumenDocumentosCorreo(documentos);
  if (resumen.total === 0) return null;

  return (
    <section className="space-y-3" data-testid="documentos-correo">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
          Recibidos por correo
        </h4>
        <Chip className="border-slate-200 bg-white text-slate-600">{resumen.total} en total</Chip>
        <Chip className="border-estado-success-border bg-estado-success-bg text-estado-success-fg">
          {resumen.archivados} archivados
        </Chip>
        {resumen.sinArchivar > 0 && (
          <Chip className="border-slate-300 bg-slate-100 text-slate-600">
            {resumen.sinArchivar} sin archivar
          </Chip>
        )}
      </div>

      {grupos.map((g) => (
        <div key={g.id} className="overflow-hidden rounded-md border border-slate-200 bg-white">
          <div className="flex flex-wrap items-baseline gap-x-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
              {g.titulo} ({g.documentos.length})
            </p>
            <p className="text-xs text-slate-500">{g.descripcion}</p>
          </div>
          <ul className="divide-y divide-slate-100">
            {g.documentos.map((v) => (
              <FilaDocumento key={v.id} v={v} {...resto} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
