import { cn } from "@/lib/utils";
import { lecturaIaVista, type ExtraccionIaDocumento, type TonoLecturaIa } from "./lectura-ia";

const CLASES_TONO: Record<TonoLecturaIa, string> = {
  ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
  revision: "bg-amber-50 text-amber-800 border-amber-300",
  error: "bg-slate-100 text-slate-600 border-slate-300",
};

/**
 * Lectura del extractor IA de un documento de correo. Solo lectura: la IA propone,
 * nunca cambia datos de la importación. Se despliega con un clic para ver la propuesta.
 */
export function LecturaIa({ extraccion }: { extraccion: ExtraccionIaDocumento | null | undefined }) {
  const vista = lecturaIaVista(extraccion);
  if (!vista) return null;
  const hayDetalle =
    vista.filas.length > 0 || vista.discrepancias.length > 0 || vista.motivoRevision !== null;

  return (
    <details className="text-[10px]" data-testid="lectura-ia">
      <summary
        className={cn(
          "inline-flex cursor-pointer select-none items-center rounded border px-1.5 py-0.5 font-semibold",
          CLASES_TONO[vista.tono],
        )}
        title={vista.detalle}
      >
        {vista.etiqueta}
        {vista.tono === "revision" && " · revisar"}
      </summary>
      {hayDetalle && (
        <div className="mt-1 space-y-1 rounded border border-slate-200 bg-slate-50 p-1.5 text-slate-700">
          <p className="italic text-slate-500">Propuesta de la IA; no modifica los datos de la importación.</p>
          {vista.motivoRevision && <p className="text-amber-800">Revisión: {vista.motivoRevision}</p>}
          {vista.discrepancias.length > 0 && (
            <ul className="list-disc pl-4 text-amber-800">
              {vista.discrepancias.map((d) => (
                <li key={d.campo}>
                  {d.campo}: reglas «{d.reglas}» vs IA «{d.ia}»
                </li>
              ))}
            </ul>
          )}
          {vista.filas.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
              {vista.filas.map((f) => (
                <div key={f.campo} className="contents">
                  <dt className="font-semibold">{f.campo}</dt>
                  <dd className="break-words">{f.valor}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </details>
  );
}
