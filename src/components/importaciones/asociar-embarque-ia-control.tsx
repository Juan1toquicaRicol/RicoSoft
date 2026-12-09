import { useState } from "react";
import { toast } from "sonner";
import { TIPOS_DOCUMENTO_LOTE } from "@/hooks/use-importaciones";
import { fetchAuth } from "@/lib/session";
import {
  mensajeAsociacionEmbarque,
  tipoSugeridoParaAsociar,
  type ResultadoAsociacionEmbarque,
} from "./asociacion-embarque-ia";

interface Props {
  ordenId: string;
  documentoId: string;
  /** Clasificación que dieron las reglas al documento (para preseleccionar el tipo). */
  clasificacion: string | null | undefined;
  onAsociado: () => void;
}

/**
 * Archiva un documento de correo en el embarque que coincide con el BL leído por la IA.
 * La persona elige el tipo de documento; el embarque lo decide el servidor, no se envía.
 */
export function AsociarEmbarqueIa({ ordenId, documentoId, clasificacion, onAsociado }: Props) {
  const [tipo, setTipo] = useState(() =>
    tipoSugeridoParaAsociar(clasificacion, TIPOS_DOCUMENTO_LOTE),
  );
  const [enviando, setEnviando] = useState(false);

  const asociar = async () => {
    setEnviando(true);
    try {
      const resultado = (await fetchAuth(
        `/importaciones/${ordenId}/documentos-correo/${documentoId}/asociar-embarque`,
        { method: "POST", body: JSON.stringify({ tipo }) },
      )) as ResultadoAsociacionEmbarque;
      const vista = mensajeAsociacionEmbarque(resultado);
      if (vista.tono === "ok") toast.success(vista.mensaje);
      else if (vista.tono === "aviso") toast.warning(vista.mensaje);
      else toast.error(vista.mensaje);
      if (resultado.estado === "asociado") onAsociado();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo asociar el documento al embarque.",
      );
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 text-[10px]"
      data-testid="asociar-embarque-ia"
    >
      <span className="text-slate-500">Archivar en el embarque (por BL de la IA) como</span>
      <select
        value={tipo}
        onChange={(e) => setTipo(e.target.value)}
        disabled={enviando}
        className="rounded border border-slate-300 bg-white px-1 py-0.5"
        aria-label="Tipo de documento del embarque"
      >
        {TIPOS_DOCUMENTO_LOTE.map((t) => (
          <option key={t.tipo} value={t.tipo}>
            {t.etiqueta}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={enviando}
        onClick={asociar}
        className="font-semibold text-blue-700 hover:underline disabled:opacity-50"
      >
        {enviando ? "Archivando…" : "Archivar"}
      </button>
    </div>
  );
}
