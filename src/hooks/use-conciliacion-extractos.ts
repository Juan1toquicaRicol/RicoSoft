import { useCallback, useEffect, useState } from "react";
import { fetchAuth, fetchAuthBlob, fetchAuthUpload } from "@/lib/session";
import type {
  ClasificacionMovimiento,
  ConfianzaCruce,
  CruceMovimiento,
  RevisionAbono,
} from "@/lib/conciliacion-cartera";
import type { FacturaConciliacion, ResultadoReflejo } from "@/hooks/use-conciliacion-cartera";

/**
 * Extractos bancarios (PDF con texto), movimientos y aplicaciones de la
 * conciliación. SOLO se procesan abonos; un abono nunca se convierte en
 * aplicación sin confirmación humana.
 */
const BASE = "/conciliacion-cartera";

export interface TotalCategoria {
  cantidad: number;
  valor: number;
}

export interface CuadreExtracto {
  total: TotalCategoria;
  abonos: TotalCategoria;
  debitos: TotalCategoria;
  noClasificables: TotalCategoria;
  lineasNoInterpretadas: number;
  identidadOk: boolean;
  estado: "SIN_PENDIENTES" | "CON_PENDIENTES";
}

export interface ExtractoConciliacion {
  id: string;
  banco: string;
  cuenta: string | null;
  archivoNombre: string;
  archivoTamano: number;
  paginas: number;
  periodoDesde: string | null;
  periodoHasta: string | null;
  lineasNoInterpretadas: number;
  cargadoPorNombre: string | null;
  createdAt: string;
  cuadre: CuadreExtracto;
}

export interface MovimientoExtracto {
  id: string;
  extractoId: string;
  orden: number;
  paginaPdf: number;
  fecha: string;
  descripcion: string;
  valorAbs: number;
  clasificacion: ClasificacionMovimiento;
  clasificacionOriginal: string;
  motivoClasificacion: string;
  verificadoPorNombre: string | null;
  verificadoEn: string | null;
  posibleDuplicado: boolean;
  valorAplicado: number;
  valorPendiente: number;
  /** Solo para abonos ciertos; null en los demás. */
  revision: RevisionAbono | null;
  cruce: CruceMovimiento | null;
}

export interface FiltrosMovimientos {
  clasificacion?: string;
  revision?: string;
  cruce?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface SenalCruce {
  tipo: string;
  detalle: string;
}

export interface SugerenciaCruce {
  tipo: "FACTURA" | "TOTAL_CLIENTE" | "FACTURA_ANTIGUA";
  facturaIds: string[];
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  total: number;
  /** Cuánto propone aplicar a cada factura. */
  reparto: { facturaId: string; valor: number }[];
  /** Parte del pago que la propuesta deja sin asignar. */
  sinAsignar: number;
  confianza: ConfianzaCruce;
  senales: SenalCruce[];
  conIdentidad: boolean;
}

export interface RespuestaSugerencias {
  valorAbs: number;
  valorAplicado: number;
  valorPendiente: number;
  resultado: "UNICO" | "AMBIGUO" | "NINGUNO";
  sugerencias: SugerenciaCruce[];
  /** Datos de las facturas sugeridas (para armar el reparto). */
  facturas: FacturaConciliacion[];
}

export interface AplicacionConciliacion {
  id: string;
  movimientoId: string;
  facturaId: string;
  valorAplicado: number;
  origen: "SUGERIDA" | "MANUAL";
  estado: string;
  confirmadaPorNombre: string | null;
  creadaEn: string;
  primeraMarcaEn: string | null;
  marcadaPorNombre: string | null;
  marcadaEn: string | null;
  saldoSiesaAlMarcar: number | null;
  reflejoVerificadoPorNombre: string | null;
  reflejoVerificadoEn: string | null;
  notaReflejo: string | null;
  anuladaPorNombre: string | null;
  anuladaEn: string | null;
  motivoAnulacion: string | null;
  /** Se puede ELIMINAR (definitivo, con auditoría) solo si nunca se marcó. */
  puedeEliminar: boolean;
  /** Si alguna vez se marcó y se devolvió, solo se puede ANULAR (conserva la fila). */
  puedeAnular: boolean;
  movimiento: { fecha: string; descripcion: string; valorAbs: number; banco: string };
  factura: {
    terceroNombre: string | null;
    terceroNit: string | null;
    tipoDocto: string | null;
    prefijo: string | null;
    consecutivo: number | null;
    saldoSiesa: number;
    estadoSiesa: string;
    fechaVencimiento: string;
  };
  reflejo: ResultadoReflejo | null;
}

export interface LineaConfirmacion {
  facturaId: string;
  valor: number;
  /** Saldo de SIESA que la persona vio; si cambió, el servidor rechaza (409). */
  saldoVisto: number;
}

/** Acciones. Todas exigen creditos.ver + creditos.conciliar en el servidor. */
export interface ArchivoSiesa {
  nombreArchivo: string;
  /** Vacío si ningún pago pudo ir en el archivo. */
  contenido: string;
  total: number;
  /** Aplicaciones incluidas en el archivo: se marcan como enviadas al descargarlo. */
  aplicacionIds: string[];
  recibos: {
    movimientoId: string;
    fecha: string;
    cliente: string;
    valor: number;
    facturas: { numero: string; valor: number }[];
  }[];
  omitidas: {
    movimientoId: string;
    fecha: string;
    descripcion: string;
    valor: number;
    motivo: string;
  }[];
}

export const conciliacionApi = {
  /** Arma el archivo de recibos de caja; no cambia el estado de ninguna aplicación. */
  generarArchivoSiesa: () =>
    fetchAuth(`${BASE}/aplicaciones/archivo-siesa`, { method: "POST" }) as Promise<ArchivoSiesa>,
  marcarEnviadas: (aplicacionIds: string[]) =>
    fetchAuth(`${BASE}/aplicaciones/marcar-enviadas`, {
      method: "POST",
      body: JSON.stringify({ aplicacionIds }),
    }),
  subirExtracto: (formData: FormData) =>
    fetchAuthUpload(`${BASE}/extractos`, formData, 120_000) as Promise<{
      extracto: Omit<ExtractoConciliacion, "cuadre">;
      cuadre: CuadreExtracto;
      movimientosDuplicados: number;
    }>,
  verificarAbono: (movimientoId: string) =>
    fetchAuth(`${BASE}/movimientos/${movimientoId}/verificar-abono`, { method: "POST" }),
  clasificarDebito: (movimientoId: string) =>
    fetchAuth(`${BASE}/movimientos/${movimientoId}/clasificar-debito`, { method: "POST" }),
  sugerencias: (movimientoId: string) =>
    fetchAuth(`${BASE}/movimientos/${movimientoId}/sugerencias`) as Promise<RespuestaSugerencias>,
  confirmar: (
    movimientoId: string,
    origen: "SUGERIDA" | "MANUAL",
    aplicaciones: LineaConfirmacion[],
  ) =>
    fetchAuth(`${BASE}/movimientos/${movimientoId}/confirmar`, {
      method: "POST",
      body: JSON.stringify({ origen, aplicaciones }),
    }) as Promise<{ valorPendiente: number }>,
  marcarAplicada: (id: string) =>
    fetchAuth(`${BASE}/aplicaciones/${id}/marcar-aplicada-siesa`, { method: "POST" }),
  devolverALista: (id: string) =>
    fetchAuth(`${BASE}/aplicaciones/${id}/devolver-a-lista`, { method: "POST" }),
  verificarReflejo: (id: string, nota?: string) =>
    fetchAuth(`${BASE}/aplicaciones/${id}/verificar-reflejo`, {
      method: "POST",
      body: JSON.stringify(nota ? { nota } : {}),
    }),
  anular: (id: string, motivo: string) =>
    fetchAuth(`${BASE}/aplicaciones/${id}/anular`, {
      method: "POST",
      body: JSON.stringify({ motivo }),
    }),
  /** Eliminación DEFINITIVA (solo si nunca se marcó); el servidor deja auditoría. */
  eliminar: (id: string, motivo: string) =>
    fetchAuth(`${BASE}/aplicaciones/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ motivo }),
    }),
  /** Elimina el extracto y sus movimientos (definitivo, con auditoría); el servidor lo bloquea si hay aplicaciones. */
  eliminarExtracto: (extractoId: string, motivo: string) =>
    fetchAuth(`${BASE}/extractos/${extractoId}`, {
      method: "DELETE",
      body: JSON.stringify({ motivo }),
    }),
  /** Abre el PDF original en una pestaña nueva para contrastar los movimientos. */
  abrirPdf: async (extractoId: string) => {
    const blob = await fetchAuthBlob(`${BASE}/extractos/${extractoId}/archivo`);
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};

export function useExtractos() {
  const [items, setItems] = useState<ExtractoConciliacion[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAuth(`${BASE}/extractos?pageSize=50`);
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotal(data.total ?? 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando los extractos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { items, total, loading, error, refresh };
}

export function useMovimientosExtracto(extractoId: string | null) {
  const [items, setItems] = useState<MovimientoExtracto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [truncado, setTruncado] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(
    async (filtros?: FiltrosMovimientos) => {
      if (!extractoId) return;
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (filtros?.clasificacion) params.set("clasificacion", filtros.clasificacion);
        if (filtros?.revision) params.set("revision", filtros.revision);
        if (filtros?.cruce) params.set("cruce", filtros.cruce);
        if (filtros?.search) params.set("search", filtros.search);
        params.set("page", String(filtros?.page ?? 1));
        params.set("pageSize", String(filtros?.pageSize ?? 25));
        const data = await fetchAuth(`${BASE}/extractos/${extractoId}/movimientos?${params}`);
        setItems(Array.isArray(data.items) ? data.items : []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 1);
        setTruncado(data.truncado === true);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Error cargando los movimientos.");
      } finally {
        setLoading(false);
      }
    },
    [extractoId],
  );

  return { items, total, page, totalPages, truncado, loading, error, refresh };
}

export function useAplicaciones(estado: string) {
  const [items, setItems] = useState<AplicacionConciliacion[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(
    async (pagina = 1) => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ estado, page: String(pagina), pageSize: "25" });
        const data = await fetchAuth(`${BASE}/aplicaciones?${params}`);
        setItems(Array.isArray(data.items) ? data.items : []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 1);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Error cargando las aplicaciones.");
      } finally {
        setLoading(false);
      }
    },
    [estado],
  );

  useEffect(() => {
    refresh(1);
  }, [refresh]);

  return { items, total, page, totalPages, loading, error, refresh };
}
