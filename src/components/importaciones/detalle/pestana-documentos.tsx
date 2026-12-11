import { X } from "lucide-react";
import { toast } from "sonner";
import { EstadoVacioPestana } from "@/components/importaciones/orden-detalle";
import {
  type DatosExtraidosDocumento,
  TIPOS_DOCUMENTO_ORDEN_INTL,
  type OrdenCompraIntl,
} from "@/hooks/use-importaciones";
import { DocumentosCorreoPanel } from "@/components/importaciones/documentos-correo-panel";
import { confirmar } from "@/components/ui/confirmar";

/** Pestaña Documentos: los que llegan por correo y los subidos a mano en el pasado. */
export function PestanaDocumentos({
  orden,
  puedeCrear,
  puedeGestionarTransito,
  puedeVerCorreos,
  onCambio,
  onEliminar,
  onDescargar,
}: {
  orden: OrdenCompraIntl;
  puedeCrear: boolean;
  puedeGestionarTransito: boolean;
  puedeVerCorreos: boolean;
  onCambio: () => void;
  onEliminar: DocumentosInicialesPanelProps["onEliminar"];
  onDescargar: DocumentosInicialesPanelProps["onDescargar"];
}) {
  return (
    <>
      <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
        <div className="border-b border-slate-200 p-4 bg-slate-50/80">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">Documentos</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Se adjuntan automáticamente desde los correos de la importación.
          </p>
        </div>
        <div className="p-4">
          {orden.documentos.length === 0 && !puedeCrear ? (
            <EstadoVacioPestana
              titulo="Sin documentos"
              descripcion="Todavía no ha llegado ningún documento de esta orden por correo."
            />
          ) : (
            <DocumentosInicialesPanel
              ordenId={orden.id}
              documentos={orden.documentos}
              canManage={puedeCrear}
              puedeAsociarEmbarque={puedeGestionarTransito}
              puedeVerCorreos={puedeVerCorreos}
              onAsociado={onCambio}
              onEliminar={onEliminar}
              onDescargar={onDescargar}
            />
          )}
        </div>
      </div>
    </>
  );
}

interface DocumentosInicialesPanelProps {
  ordenId: string;
  documentos: {
    id: string;
    tipo: string;
    nombreOriginal: string;
    mime: string;
    tamano: number;
    subidoPorNombre: string | null;
    createdAt: string;
    origen?: string | null;
    origenFecha?: string | null;
    datosExtraidos?: DatosExtraidosDocumento | null;
  }[];
  canManage: boolean;
  /** Asociar a embarque exige IMPORTACIONES_GESTIONAR_TRANSITO (no el permiso de crear). */
  puedeAsociarEmbarque: boolean;
  puedeVerCorreos: boolean;
  onAsociado: () => void;
  onEliminar: (ordenId: string, documentoId: string) => Promise<void>;
  onDescargar: (ordenId: string, documentoId: string) => Promise<Blob>;
}

function DocumentosInicialesPanel({
  ordenId,
  documentos,
  canManage,
  puedeAsociarEmbarque,
  puedeVerCorreos,
  onAsociado,
  onEliminar,
  onDescargar,
}: DocumentosInicialesPanelProps) {
  const handleVer = async (documentoId: string) => {
    try {
      const blob = await onDescargar(ordenId, documentoId);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el documento.");
    }
  };

  const handleEliminar = async (documentoId: string, nombre: string) => {
    if (
      !(await confirmar({
        titulo: `¿Eliminar el documento "${nombre}"?`,
        accion: "Eliminar documento",
        destructiva: true,
      }))
    )
      return;
    try {
      await onEliminar(ordenId, documentoId);
      toast.success("Documento eliminado.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar el documento.");
    }
  };

  const desdeCorreo = documentos.filter((d) => d.origen === "correo");
  // Subidos antes de que la carga manual se quitara: solo se consultan.
  const manuales = documentos.filter((d) => d.origen !== "correo");

  return (
    <div className="space-y-4">
      <DocumentosCorreoPanel
        ordenId={ordenId}
        documentos={desdeCorreo}
        canManage={canManage}
        puedeAsociarEmbarque={puedeAsociarEmbarque}
        puedeVerCorreos={puedeVerCorreos}
        onAsociado={onAsociado}
        onVer={handleVer}
        onEliminar={handleEliminar}
      />
      {manuales.length > 0 && (
        <section className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Subidos manualmente
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {TIPOS_DOCUMENTO_ORDEN_INTL.map(({ tipo, etiqueta }) => {
              const documentosDeEsteTipo = manuales.filter((d) => d.tipo === etiqueta);
              if (documentosDeEsteTipo.length === 0) return null;
              return (
                <div key={tipo} className="rounded-md border border-slate-200 p-2.5">
                  <p className="text-xs uppercase font-bold text-slate-500">{etiqueta}</p>
                  <ul className="mt-1.5 space-y-1">
                    {documentosDeEsteTipo.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          className="truncate text-left text-xs text-blue-700 hover:underline"
                          onClick={() => handleVer(d.id)}
                          title={d.nombreOriginal}
                        >
                          {d.nombreOriginal}
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            className="shrink-0 text-slate-500 hover:text-red-600"
                            onClick={() => handleEliminar(d.id, d.nombreOriginal)}
                            title="Eliminar"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
