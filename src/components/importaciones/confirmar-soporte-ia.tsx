import { useState } from "react";
import { toast } from "sonner";
import { fetchAuth } from "@/lib/session";

interface Props {
  ordenId: string;
  documentoId: string;
  /** Nombre del tipo que propone la IA. */
  tipoSugerido: string;
  onArchivado: () => void;
}

/** La IA propone qué es el documento; solo se archiva cuando una persona lo confirma. */
export function ConfirmarSoporteIa({ ordenId, documentoId, tipoSugerido, onArchivado }: Props) {
  const [enviando, setEnviando] = useState(false);

  const confirmar = async () => {
    setEnviando(true);
    try {
      await fetchAuth(
        `/importaciones/${ordenId}/documentos-correo/${documentoId}/confirmar-soporte`,
        {
          method: "POST",
        },
      );
      toast.success(`Archivado como ${tipoSugerido}.`);
      onArchivado();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No se pudo archivar el documento.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className="ml-7 mt-2 flex flex-wrap items-center gap-2 rounded-md border border-estado-warning-border bg-estado-warning-bg px-3 py-2 text-xs text-estado-warning-fg"
      data-testid="confirmar-soporte-ia"
    >
      <span>
        La IA cree que es: <strong>{tipoSugerido}</strong>. Ábrelo para verificar.
      </span>
      <button
        type="button"
        disabled={enviando}
        onClick={confirmar}
        className="rounded bg-blue-600 px-2 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {enviando ? "Archivando…" : "Confirmar y archivar"}
      </button>
    </div>
  );
}
