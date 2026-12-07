import { useCallback, useEffect, useState } from "react";
import { fetchAuth } from "@/lib/session";

export const CANALES_COBRO = ["Llamada", "WhatsApp", "Correo", "Visita", "Carta", "Otro"] as const;
export type CanalCobro = (typeof CANALES_COBRO)[number];

export const RESULTADOS_COBRO = [
  { valor: "Contactado", etiqueta: "Contactado" },
  { valor: "SinRespuesta", etiqueta: "Sin respuesta" },
  { valor: "PromesaPago", etiqueta: "Promesa de pago" },
  { valor: "Disputa", etiqueta: "En disputa" },
  { valor: "Pagado", etiqueta: "Pagado" },
  { valor: "NoLocalizado", etiqueta: "No localizado" },
] as const;
export type ResultadoCobro = (typeof RESULTADOS_COBRO)[number]["valor"];

export interface GestionCobro {
  id: string;
  clienteRowId: number;
  clienteNombre: string;
  canal: CanalCobro;
  resultado: ResultadoCobro;
  comentario: string | null;
  montoPrometido: number | null;
  fechaPromesa: string | null;
  promesaEstado: "PENDIENTE" | "CUMPLIDA" | "INCUMPLIDA" | null;
  promesaVencida: boolean;
  promesaResueltaEn: string | null;
  promesaResueltaPor: string | null;
  proximaAccionFecha: string | null;
  usuario: string;
  createdAt: string;
}

export interface NuevaGestionCobro {
  clienteNombre: string;
  canal: CanalCobro;
  resultado: ResultadoCobro;
  comentario?: string;
  montoPrometido?: number;
  /** yyyy-mm-dd */
  fechaPromesa?: string;
  proximaAccionFecha?: string;
}

export interface PuntoTendenciaCartera {
  fecha: string;
  saldoTotal: number;
  vencido: number;
  clientes: number;
}

/** Fecha yyyy-mm-dd de un ISO de columna DATE, sin corrimiento por zona horaria. */
export function fechaCorta(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "—";
}

/** % vencido sobre el saldo total (0 si no hay saldo). */
export function porcentajeVencido(saldoTotal: number, vencido: number): number {
  return saldoTotal > 0 ? Math.round((vencido / saldoTotal) * 1000) / 10 : 0;
}

export function useAgendaCobro() {
  const [promesas, setPromesas] = useState<GestionCobro[]>([]);
  const [proximasAcciones, setProximasAcciones] = useState<GestionCobro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAuth("/cobranza/pendientes");
      setPromesas(data.promesas ?? []);
      setProximasAcciones(data.proximasAcciones ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando la agenda de cobro.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const resolverPromesa = useCallback(
    async (id: string, estado: "CUMPLIDA" | "INCUMPLIDA") => {
      await fetchAuth(`/cobranza/gestiones/${id}/promesa`, {
        method: "PATCH",
        body: JSON.stringify({ estado }),
      });
      await refresh();
    },
    [refresh],
  );

  return { promesas, proximasAcciones, loading, error, refresh, resolverPromesa };
}

export function useGestionesCliente(clienteRowId: number | null) {
  const [gestiones, setGestiones] = useState<GestionCobro[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (clienteRowId === null) return;
    setLoading(true);
    setError("");
    try {
      const data = await fetchAuth(`/cobranza/clientes/${clienteRowId}/gestiones`);
      setGestiones(data.gestiones ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando la gestión de cobro.");
    } finally {
      setLoading(false);
    }
  }, [clienteRowId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const registrar = useCallback(
    async (data: NuevaGestionCobro) => {
      if (clienteRowId === null) return;
      await fetchAuth(`/cobranza/clientes/${clienteRowId}/gestiones`, {
        method: "POST",
        body: JSON.stringify(data),
      });
      await refresh();
    },
    [clienteRowId, refresh],
  );

  return { gestiones, loading, error, refresh, registrar };
}

export function useTendenciaCartera(dias = 90) {
  const [puntos, setPuntos] = useState<PuntoTendenciaCartera[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    fetchAuth(`/cobranza/tendencia?dias=${dias}`)
      .then((d) => !cancelado && setPuntos(d.puntos ?? []))
      .catch((e: unknown) => !cancelado && setError(e instanceof Error ? e.message : "Error."))
      .finally(() => !cancelado && setLoading(false));
    return () => {
      cancelado = true;
    };
  }, [dias]);

  return { puntos, loading, error };
}
