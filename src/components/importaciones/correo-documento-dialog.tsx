import { Mail } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchAuth } from "@/lib/session";
import { fechaHoraCorreo, formatoTamano, type CorreoDocumento } from "./correo-documento";

/** Cuerpo del correo. Todo se pinta como TEXTO (React lo escapa): nunca se interpreta HTML. */
export function CorreoContenido({ correo }: { correo: CorreoDocumento }) {
  return (
    <div className="space-y-3 text-xs" data-testid="correo-contenido">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="font-semibold text-slate-600">Asunto</dt>
        <dd className="break-words text-slate-900">{correo.asunto || "(sin asunto)"}</dd>
        <dt className="font-semibold text-slate-600">De</dt>
        <dd className="break-words text-slate-900">{correo.de}</dd>
        <dt className="font-semibold text-slate-600">Para</dt>
        <dd className="break-words text-slate-900">{correo.para.join(", ") || "—"}</dd>
        <dt className="font-semibold text-slate-600">Fecha</dt>
        <dd className="text-slate-900">{fechaHoraCorreo(correo.fecha)}</dd>
      </dl>
      {correo.adjuntos.length > 0 && (
        <div>
          <p className="mb-1 font-semibold text-slate-600">Adjuntos del correo</p>
          <ul className="list-disc space-y-0.5 pl-4 text-slate-800">
            {correo.adjuntos.map((a, i) => (
              <li key={`${a.nombre}-${i}`} className="break-words">
                {a.nombre} <span className="text-slate-500">· {formatoTamano(a.tamano)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <p className="mb-1 font-semibold text-slate-600">Mensaje</p>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded border border-slate-200 bg-slate-50 p-3 font-sans text-xs text-slate-800">
          {correo.texto || "(el correo no trae texto)"}
        </pre>
        {correo.truncado && (
          <p className="mt-1 text-xs text-estado-warning-fg">
            El mensaje es muy largo: se muestra solo el comienzo.
          </p>
        )}
      </div>
    </div>
  );
}

interface Props {
  ordenId: string;
  documentoId: string;
  nombreDocumento: string;
  abierto: boolean;
  onCerrar: () => void;
}

/**
 * Abre el correo completo del que llegó un documento. Se pide al servidor solo al abrir (el servidor
 * lo consulta en Gmail en ese momento y deja constancia del acceso); no se guarda en el navegador.
 */
export function CorreoDocumentoDialog({
  ordenId,
  documentoId,
  nombreDocumento,
  abierto,
  onCerrar,
}: Props) {
  const [correo, setCorreo] = useState<CorreoDocumento | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    let cancelado = false;
    setCorreo(null);
    setError(null);
    setCargando(true);
    fetchAuth(`/importaciones/${ordenId}/documentos-correo/${documentoId}/correo`)
      .then((r) => {
        if (!cancelado) setCorreo(r as CorreoDocumento);
      })
      .catch((e: unknown) => {
        if (!cancelado) setError(e instanceof Error ? e.message : "No se pudo abrir el correo.");
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [abierto, ordenId, documentoId]);

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4" aria-hidden /> Correo de origen
          </DialogTitle>
          <DialogDescription className="break-words text-xs">
            Correo en el que llegó «{nombreDocumento}». Se consulta en el buzón al abrir y queda
            registrado quién lo vio.
          </DialogDescription>
        </DialogHeader>
        {cargando && <p className="text-xs text-slate-500">Consultando el buzón…</p>}
        {error && (
          <p
            role="alert"
            className="rounded border border-estado-danger-border bg-estado-danger-bg p-2 text-xs text-estado-danger-fg"
          >
            {error}
          </p>
        )}
        {correo && <CorreoContenido correo={correo} />}
      </DialogContent>
    </Dialog>
  );
}
