import { useCallback, useEffect, useState } from "react";
import { fetchAuth } from "@/lib/session";
import type { ResumenSincronizacionVista } from "@/lib/conciliacion-cartera";

/** Una factura de la copia de trabajo de la cartera de clientes (copiada de SIESA, solo lectura). */
export interface FacturaConciliacion {
  id: string;
  siesaRowId: number;
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fechaDocumento: string | null;
  fechaVencimiento: string;
  /** Moneda del documento; el saldo siempre está en COP. */
  monedaDocumento: string;
  saldoSiesa: number;
  estadoSiesa: string;
  canceladaEnSiesa: string | null;
  sincronizadoEn: string;
  /** Vencido / Por vencer / Al día. Solo en filas abiertas; null en las demás. */
  estado: string | null;
  diasMora: number;
}

/** KPIs de TODA la copia abierta (no de la página ni del filtro). */
export interface ResumenCopia {
  facturas: number;
  clientes: number;
  saldoTotal: number;
  vencido: number;
  porVencer: number;
  alDia: number;
}

export interface UltimaSincronizacion extends ResumenSincronizacionVista {
  id: string;
  iniciadaEn: string;
  finalizadaEn: string | null;
  ejecutadoPorNombre: string | null;
  saldoTotal: number;
}

export interface FiltrosCopia {
  search?: string;
  estado?: string;
  page?: number;
  pageSize?: number;
}

export interface RespuestaSincronizacion {
  ok: boolean;
  sincronizacionId: string;
  resumen: ResumenSincronizacionVista & { saldoTotal: number; sinCambios: number };
}

const RESUMEN_VACIO: ResumenCopia = {
  facturas: 0,
  clientes: 0,
  saldoTotal: 0,
  vencido: 0,
  porVencer: 0,
  alDia: 0,
};

/** Leer SIESA y escribir la copia puede tardar más que una consulta normal. */
const TIMEOUT_SINCRONIZACION_MS = 180_000;

/**
 * Copia de trabajo de la cartera de clientes (Créditos > Conciliación bancaria).
 * Paginada y con búsqueda en el servidor. `resumen` refleja SIEMPRE toda la
 * copia abierta. Sincronizar trae de SIESA (solo lectura); nunca escribe allá.
 */
export function useFacturasConciliacion() {
  const [items, setItems] = useState<FacturaConciliacion[]>([]);
  const [resumen, setResumen] = useState<ResumenCopia>(RESUMEN_VACIO);
  const [ultimaSincronizacion, setUltimaSincronizacion] = useState<UltimaSincronizacion | null>(
    null,
  );
  const [sincronizacionEnCurso, setSincronizacionEnCurso] = useState(false);
  const [disponible, setDisponible] = useState(true);
  const [motivo, setMotivo] = useState("");
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async (opts?: FiltrosCopia) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (opts?.search) params.set("search", opts.search);
      if (opts?.estado) params.set("estado", opts.estado);
      params.set("page", String(opts?.page ?? 1));
      params.set("pageSize", String(opts?.pageSize ?? 25));
      const data = await fetchAuth(`/conciliacion-cartera/facturas?${params.toString()}`);
      setDisponible(data.disponible !== false);
      setMotivo(data.motivo || "");
      setItems(Array.isArray(data.items) ? data.items : []);
      setResumen(data.resumen ?? RESUMEN_VACIO);
      setUltimaSincronizacion(data.ultimaSincronizacion ?? null);
      setSincronizacionEnCurso(data.sincronizacionEnCurso === true);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
      setPage(data.page ?? 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando la copia de cartera.");
    } finally {
      setLoading(false);
    }
  }, []);

  /** Trae la cartera de SIESA a la copia. Lanza si falla; el llamador refresca la lista. */
  const sincronizar = useCallback(async (): Promise<RespuestaSincronizacion> => {
    return await fetchAuth(
      "/conciliacion-cartera/sincronizar",
      { method: "POST" },
      TIMEOUT_SINCRONIZACION_MS,
    );
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    items,
    resumen,
    ultimaSincronizacion,
    sincronizacionEnCurso,
    disponible,
    motivo,
    total,
    page,
    totalPages,
    loading,
    error,
    refresh,
    sincronizar,
  };
}
