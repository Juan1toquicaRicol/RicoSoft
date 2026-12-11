import { useCallback, useEffect, useState } from "react";
import { fetchAuth } from "@/lib/session";
import type { ResumenSincronizacionVista } from "@/lib/conciliacion-cartera";

/**
 * Copia de trabajo de la cartera de clientes (Créditos > Conciliación bancaria),
 * agrupada por cliente con la misma distribución que Cartera Siesa. Solo lectura
 * sobre SIESA: RicoSoft nunca escribe allá.
 */

/** Comparación del saldo de SIESA con lo marcado como aplicado (la sincronización solo observa). */
export interface ResultadoReflejo {
  observacion: string;
  /** Baja del saldo desde la marca (negativa si subió); null si no aplica. */
  bajaObservada: number | null;
  bajaEsperada: number;
  diferencia: number | null;
}

export interface DocumentoConciliacion {
  id: string;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fecha: string | null;
  vence: string;
  /** El saldo siempre está en COP; este campo dice la moneda del documento. */
  monedaDocumento: string;
  /** Saldo OFICIAL de SIESA. */
  saldo: number;
  /** Saldo oficial menos lo aplicado que aún no se verificó como reflejado. */
  saldoPorConciliar: number;
  descuentoPorReflejar: number;
  descuentoSuperaSaldo: boolean;
  diasMora: number;
  estado: string;
  reflejo: ResultadoReflejo | null;
}

export interface ClienteConciliacion {
  terceroRowId: number;
  cliente: string;
  nit: string | null;
  saldo: number;
  saldoPorConciliar: number;
  descuentoPorReflejar: number;
  vencido: number;
  porVencer: number;
  alDia: number;
  diasMora: number;
  vence: string;
  estado: string;
  aplicacionesPorVerificar: number;
  documentos: DocumentoConciliacion[];
}

/** KPIs de TODA la copia abierta (no de la página ni del filtro). */
export interface ResumenConciliacion {
  porRecaudar: number;
  vencido: number;
  porVencer: number;
  alDia: number;
  clientesEnMora: number;
  clientes: number;
  facturas: number;
  descuentoPorReflejar: number;
  saldoPorConciliar: number;
  aplicacionesPorVerificar: number;
  aplicacionesListas: number;
}

export interface UltimaSincronizacion extends ResumenSincronizacionVista {
  id: string;
  iniciadaEn: string;
  finalizadaEn: string | null;
  ejecutadoPorNombre: string | null;
  saldoTotal: number;
}

export interface FiltrosClientes {
  search?: string;
  estado?: string;
  page?: number;
  pageSize?: number;
}

export interface RespuestaSincronizacion {
  ok: boolean;
  sincronizacionId: string;
  resumen: ResumenSincronizacionVista & {
    saldoTotal: number;
    sinCambios: number;
    /** Pagos enviados que SIESA ya registró y pasaron a Historial. */
    reflejadas: number;
  };
}

/** Factura de la copia tal como la devuelve la búsqueda (para relacionar un abono a mano). */
export interface FacturaConciliacion {
  id: string;
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fechaVencimiento: string;
  monedaDocumento: string;
  saldoSiesa: number;
  saldoPorConciliar: number;
  descuentoPorReflejar: number;
  estadoSiesa: string;
}

const RESUMEN_VACIO: ResumenConciliacion = {
  porRecaudar: 0,
  vencido: 0,
  porVencer: 0,
  alDia: 0,
  clientesEnMora: 0,
  clientes: 0,
  facturas: 0,
  descuentoPorReflejar: 0,
  saldoPorConciliar: 0,
  aplicacionesPorVerificar: 0,
  aplicacionesListas: 0,
};

/** Leer SIESA y escribir la copia puede tardar más que una consulta normal. */
const TIMEOUT_SINCRONIZACION_MS = 180_000;

/**
 * Copia de cartera por cliente, paginada y con búsqueda en el servidor (misma
 * forma que `useCarteraSiesa`). `resumen` refleja SIEMPRE toda la copia abierta.
 */
export function useClientesConciliacion() {
  const [items, setItems] = useState<ClienteConciliacion[]>([]);
  const [resumen, setResumen] = useState<ResumenConciliacion>(RESUMEN_VACIO);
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

  const refresh = useCallback(async (opts?: FiltrosClientes) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (opts?.search) params.set("search", opts.search);
      if (opts?.estado && opts.estado !== "Todos") params.set("estado", opts.estado);
      params.set("page", String(opts?.page ?? 1));
      params.set("pageSize", String(opts?.pageSize ?? 25));
      const data = await fetchAuth(`/conciliacion-cartera/clientes?${params.toString()}`);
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

/** Búsqueda de facturas abiertas para relacionar un abono a mano (cliente, NIT o número). */
export async function buscarFacturasAbiertas(search: string): Promise<FacturaConciliacion[]> {
  const params = new URLSearchParams({ estado: "ABIERTA", pageSize: "15", page: "1" });
  if (search.trim()) params.set("search", search.trim());
  const data = await fetchAuth(`/conciliacion-cartera/facturas?${params.toString()}`);
  return Array.isArray(data.items) ? data.items : [];
}
