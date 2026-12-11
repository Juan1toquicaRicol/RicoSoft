import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { fetchAuth } from "@/lib/session";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import { construirHistorialImportacion } from "./historial-importacion";

interface AvisoCorreo {
  tipo: string;
  fecha: string | null;
  frase: string;
  referencia?: string;
  buque?: string;
  valor?: string;
  correoFecha: string;
  asunto: string;
}

const ETIQUETA: Record<string, string> = {
  levante: "Levante otorgado",
  llegada_puerto: "Llegada a puerto",
  cambio_fecha_llegada: "Cambio en la fecha de llegada",
  entrega_programada: "Entrega programada",
  entregado: "Carga entregada",
  plazo_bodegaje: "Plazo de bodegaje o días libres",
  pago_pendiente: "Pago pendiente",
  documento_pendiente: "Documento pendiente",
  problema: "Retraso o problema",
  causa_retraso: "Causa del retraso",
};

const diaMes = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};

/** Avisos de la orden; `null` mientras cargan. Sin permiso no se consulta nada. */
function useAvisosCorreo(ordenId: string, activo: boolean): AvisoCorreo[] | null {
  const [avisos, setAvisos] = useState<AvisoCorreo[] | null>(null);

  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    setAvisos(null);
    fetchAuth(`/importaciones/${ordenId}/avisos-correo`)
      .then((r) => vigente && setAvisos((r.avisos ?? []) as AvisoCorreo[]))
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [ordenId, activo]);

  return activo ? avisos : null;
}

function Cita({ aviso }: { aviso: AvisoCorreo }) {
  const datos = [
    aviso.valor && `Valor: ${aviso.valor}`,
    aviso.referencia && `Contenedor/BL: ${aviso.referencia}`,
    aviso.buque && `Buque: ${aviso.buque}`,
  ].filter(Boolean);
  return (
    <>
      {datos.length > 0 && (
        <p className="text-xs font-medium text-slate-800">{datos.join(" · ")}</p>
      )}
      <p className="text-xs text-slate-700">«{aviso.frase}»</p>
      <p className="truncate text-xs text-slate-500" title={aviso.asunto}>
        Correo del {new Date(aviso.correoFecha).toLocaleDateString("es-CO")}: {aviso.asunto}
      </p>
    </>
  );
}

/**
 * Retrasos registrados (cuánto y a quién corresponden) y, debajo, lo que los correos explican
 * sobre el porqué. Si ningún correo lo explica, se dice; nunca se deduce una causa.
 */
export function PorQueSeRetraso({
  orden,
  puedeVerCorreos,
}: {
  orden: OrdenCompraIntl;
  puedeVerCorreos: boolean;
}) {
  const avisos = useAvisosCorreo(orden.id, puedeVerCorreos);
  const retrasos = construirHistorialImportacion(orden, new Date()).filter(
    (h) => h.categoria === "Retraso" && h.nivel !== "ok",
  );
  if (retrasos.length === 0) return null;
  const causas = (avisos ?? []).filter((a) => a.tipo === "causa_retraso");

  return (
    <section
      aria-label="Por qué se retrasó"
      className="rounded-lg border border-estado-orange-border bg-white p-4"
    >
      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
        Por qué se retrasó
      </h3>
      <ul className="mt-2 space-y-1.5">
        {retrasos.map((r) => (
          <li key={`${r.titulo}-${r.detalle}`}>
            <p className="text-xs font-semibold text-slate-800">{r.titulo}</p>
            <p className="text-xs text-slate-500">
              {r.detalle} Responsable: {r.responsable}
              {r.quien ? ` (${r.quien})` : ""}.
            </p>
          </li>
        ))}
      </ul>
      {puedeVerCorreos && avisos && (
        <div className="mt-3 border-t border-slate-200 pt-2">
          <p className="text-xs font-semibold text-slate-800">Lo que explican los correos</p>
          {causas.length === 0 ? (
            <p className="mt-1 text-xs text-slate-500">
              Ningún correo leído hasta ahora explica la causa.
            </p>
          ) : (
            <ul className="mt-1 max-h-48 space-y-2 overflow-y-auto">
              {causas.map((c) => (
                <li
                  key={`${c.correoFecha}-${c.frase}`}
                  className="border-l-2 border-estado-orange-border pl-2"
                >
                  <Cita aviso={c} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Novedades que la IA leyó en los correos de la orden. Informan; no cambian ningún estado. */
export function AvisosCorreo({ ordenId }: { ordenId: string }) {
  // Las causas de retraso se muestran en su propia tarjeta.
  const avisos = (useAvisosCorreo(ordenId, true) ?? []).filter((a) => a.tipo !== "causa_retraso");

  if (avisos.length === 0) return null;

  return (
    <section
      aria-label="Avisos del correo"
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
        <Mail className="h-4 w-4" aria-hidden="true" /> Avisos del correo
      </h3>
      <p className="mt-0.5 text-xs text-slate-500">
        Leídos por IA en los mensajes de los últimos 14 días. No cambian el estado de la
        importación.
      </p>
      <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
        {avisos.map((a) => (
          <li
            key={`${a.tipo}-${a.correoFecha}-${a.frase}`}
            className="border-l-2 border-slate-300 pl-2"
          >
            <p className="text-xs font-semibold text-slate-800">
              {ETIQUETA[a.tipo] ?? a.tipo}
              {a.fecha ? ` · ${diaMes(a.fecha)}` : ""}
            </p>
            <Cita aviso={a} />
          </li>
        ))}
      </ul>
    </section>
  );
}
