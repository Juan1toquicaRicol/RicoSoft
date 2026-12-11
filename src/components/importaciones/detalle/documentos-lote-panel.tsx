import { X } from "lucide-react";
import { toast } from "sonner";
import {
  type DocumentoLote,
  type LoteImportacion,
  TIPOS_DOCUMENTO_LOTE,
} from "@/hooks/use-importaciones";
import { confirmar } from "@/components/ui/confirmar";

interface DocumentosLotePanelProps {
  lote: LoteImportacion;
  canManage: boolean;
  onEliminar: (loteId: string, documentoId: string) => Promise<void>;
  onDescargar: (loteId: string, documentoId: string) => Promise<Blob>;
}

/** B/L o AWB, certificado de análisis (COA) y otros documentos del lote. Solo
 * almacena archivos: la obligatoriedad de cada uno no está definida. */
export function DocumentosLotePanel({
  lote,
  canManage,
  onEliminar,
  onDescargar,
}: DocumentosLotePanelProps) {
  const documentos: DocumentoLote[] = lote.documentos ?? [];

  const handleVer = async (documentoId: string) => {
    try {
      const blob = await onDescargar(lote.id, documentoId);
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
      await onEliminar(lote.id, documentoId);
      toast.success("Documento eliminado.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar el documento.");
    }
  };

  return (
    <div className="rounded-md border border-slate-200 p-3 space-y-2">
      <div>
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
          Documentos del lote
        </h4>
        <p className="text-xs text-slate-500">
          La factura comercial, la DIM y el certificado de origen quedan en el expediente aduanero.
          Aquí no se valida obligatoriedad.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TIPOS_DOCUMENTO_LOTE.map(({ tipo, etiqueta }) => {
          const deEsteTipo = documentos.filter((d) => d.tipo === etiqueta);
          return (
            <div key={tipo} className="rounded-md border border-slate-200 p-2.5">
              <p className="text-xs uppercase font-bold text-slate-500">{etiqueta}</p>
              {deEsteTipo.length === 0 ? (
                <p className="mt-1.5 text-xs text-slate-500">Sin documentos.</p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {deEsteTipo.map((d) => (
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
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
