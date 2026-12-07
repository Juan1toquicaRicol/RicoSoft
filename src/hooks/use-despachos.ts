import { useCallback, useEffect, useState } from "react";
import { fetchAuth } from "@/lib/session";

export type EstadoDespacho =
  | "RECIBIDO"
  | "PREPARANDO"
  | "PREPARADO"
  | "PENDIENTE_CARGUE"
  | "CARGANDO"
  | "CARGADO"
  | "DESPACHADO"
  | "EN_TRANSITO"
  | "ENTREGADO"
  | "ENTREGA_PARCIAL"
  | "DEVUELTO"
  | "CANCELADO";

export type OrigenDespacho = "FACTURA" | "REMISION";

export interface Despacho {
  id: string;
  origenTipo: OrigenDespacho;
  pedidoComercialId: string | null;
  siesaDocRowId: number;
  siesaDocReferencia: string | null;
  clienteNombre: string;
  clienteNit: string | null;
  direccionEntrega: string | null;
  contactoEntrega: string | null;
  telefonoContacto: string | null;
  bodegaRowId: number | null;
  bodegaNombre: string | null;
  valorPedido: number;
  estado: EstadoDespacho;
  vehiculoPlaca: string | null;
  vehiculoTipo: string | null;
  conductorNombre: string | null;
  conductorTelefono: string | null;
  fechaCargue: string | null;
  fechaDespacho: string | null;
  fechaEntregaEstimada: string | null;
  fechaEntregaReal: string | null;
  recibidoPor: string | null;
  responsable: string;
  createdAt: string;
  _count?: { lineas: number; novedades: number };
}

export interface DespachoLinea {
  id: string;
  itemRowId: number;
  descripcion: string | null;
  referencia: string | null;
  unidadMedida: string | null;
  cantidadSolicitada: number;
  cantidadPreparada: number | null;
  cantidadDespachada: number | null;
  cantidadEntregada: number | null;
  observacion: string | null;
}

export type EstadoNovedad = "ABIERTA" | "RESUELTA";

export interface DespachoNovedad {
  id: string;
  tipo: string;
  descripcion: string;
  estado: EstadoNovedad;
  usuario: string;
  createdAt: string;
  resueltaPor: string | null;
  fechaResolucion: string | null;
  observacionResolucion: string | null;
}

export interface EventoDespacho {
  id: string;
  accion: string;
  detalle: string;
  datosAnteriores: string | null;
  datosNuevos: string | null;
  usuarioAfectado: string | null;
  usuario?: { nombre: string; email: string } | null;
  createdAt: string;
}

export interface PedidoDeDespacho {
  id: string;
  numero: number;
  estado: string;
  clienteRowId: number;
  erpNumero: string | null;
  vendedorNombre: string | null;
}

/** Alerta INFORMATIVA de cartera (nunca bloquea el despacho). */
export interface AlertaCartera {
  bloqueado: boolean;
  carteraVencida: number;
  diasPromedioVencido: number | null;
  actualizadoEn: string;
}

export interface DetalleDespacho {
  despacho: Despacho;
  lineas: DespachoLinea[];
  novedades: DespachoNovedad[];
  eventos: EventoDespacho[];
  pedido: PedidoDeDespacho | null;
  alertaCartera: AlertaCartera | null;
}

const ESTADOS_NO_PENDIENTES = ["ENTREGADO", "ENTREGA_PARCIAL", "DEVUELTO", "CANCELADO"];

/** Fecha estimada vencida y aún sin entregar ni cerrar (misma regla que el servidor). */
export function estaAtrasado(d: Pick<Despacho, "estado" | "fechaEntregaEstimada">): boolean {
  if (!d.fechaEntregaEstimada || ESTADOS_NO_PENDIENTES.includes(d.estado)) return false;
  return new Date(d.fechaEntregaEstimada).getTime() < Date.now();
}

export interface FiltrosDespachos {
  page?: number;
  pageSize?: number;
  estado?: EstadoDespacho;
  clienteSearch?: string;
  bodegaRowId?: number;
  conductorSearch?: string;
  documentoSearch?: string;
  pedidoComercialId?: string;
  atrasados?: boolean;
  desde?: string;
  hasta?: string;
}

function construirQuery(filtros: object): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filtros)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/** Listado paginado de despachos, filtrable por estado/cliente/bodega/conductor/fecha. */
export function useDespachos(filtros: FiltrosDespachos) {
  const [items, setItems] = useState<Despacho[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAuth(`/despachos${construirQuery(filtros)}`);
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando los despachos.");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(filtros)]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const crear = useCallback(
    async (input: CrearDespachoInput) => {
      const data = await fetchAuth("/despachos", { method: "POST", body: JSON.stringify(input) });
      await refresh();
      return data as Despacho;
    },
    [refresh],
  );

  return { items, total, totalPages, loading, error, refresh, crear };
}

/** Conteo de despachos por estado — indicadores clicables del listado. */
export function useResumenDespachos() {
  const [porEstado, setPorEstado] = useState<Record<string, number>>({});
  const [atrasados, setAtrasados] = useState(0);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAuth("/despachos/resumen");
      setPorEstado(data.porEstado ?? {});
      setAtrasados(data.atrasados ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { porEstado, atrasados, loading, refresh };
}

export interface DocumentoVenta {
  id: number;
  fecha: string;
  referencia: string | null;
  neto: number;
  clienteNombre: string | null;
  clienteNit: string | null;
}

export interface DocumentosVentaParaDespacho {
  disponible: boolean;
  motivo?: string;
  items?: DocumentoVenta[];
  total?: number;
}

/** Documentos de venta reales de Siesa (últimos 90 días) para originar un despacho. */
export function useDocumentosVentaParaDespacho() {
  const [loading, setLoading] = useState(false);

  const buscar = useCallback(async (search: string): Promise<DocumentosVentaParaDespacho> => {
    setLoading(true);
    try {
      return await fetchAuth(
        `/despachos/documentos-venta${construirQuery({ search, pageSize: 10 })}`,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  return { buscar, loading };
}

export interface CrearDespachoInput {
  siesaDocRowId: number;
  direccionEntrega?: string | null;
  contactoEntrega?: string | null;
  telefonoContacto?: string | null;
  bodegaRowId?: number | null;
  bodegaNombre?: string | null;
  fechaEntregaEstimada?: string | null;
}

export interface ActualizarEncabezadoInput {
  direccionEntrega?: string | null;
  contactoEntrega?: string | null;
  telefonoContacto?: string | null;
  fechaEntregaEstimada?: string | null;
  vehiculoPlaca?: string | null;
  vehiculoTipo?: string | null;
  conductorNombre?: string | null;
  conductorTelefono?: string | null;
  /** Obligatorio al corregir un despacho ya entregado. */
  motivo?: string;
}

export interface CrearDespachoDesdeRemisionInput {
  pedidoId: string;
  remisionRowId: number;
  direccionEntrega?: string | null;
  contactoEntrega?: string | null;
  telefonoContacto?: string | null;
  fechaEntregaEstimada?: string | null;
}

/** Crea un despacho desde una remisión de un pedido vinculado a Siesa. */
export async function crearDespachoDesdeRemision(
  input: CrearDespachoDesdeRemisionInput,
): Promise<Despacho> {
  return (await fetchAuth("/despachos/desde-remision", {
    method: "POST",
    body: JSON.stringify(input),
  })) as Despacho;
}

/** Sincroniza al instante los despachos del pedido con las remisiones de Siesa (idempotente). */
export async function sincronizarDespachosPedido(
  pedidoId: string,
): Promise<{ creados: number; cancelados: number; novedades: number }> {
  return await fetchAuth(`/despachos/pedido/${pedidoId}/sincronizar`, { method: "POST" });
}

/** Despachos logísticos de un pedido comercial (mismo tenant; filtra por pedidoComercialId). */
export function useDespachosDePedido(pedidoId: string | undefined, habilitado: boolean) {
  const [items, setItems] = useState<Despacho[]>([]);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    if (!pedidoId || !habilitado) return;
    setLoading(true);
    try {
      // Antes de listar, se refleja lo que Siesa ya remisionó (no bloquea si Siesa falla).
      await sincronizarDespachosPedido(pedidoId).catch(() => undefined);
      const data = await fetchAuth(
        `/despachos${construirQuery({ pedidoComercialId: pedidoId, pageSize: 50 })}`,
      );
      setItems(data.items ?? []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [pedidoId, habilitado]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { items, loading, refresh };
}

export interface ActualizarEstadoDespachoInput {
  estado: EstadoDespacho;
  observacion?: string | null;
  vehiculoPlaca?: string | null;
  vehiculoTipo?: string | null;
  conductorNombre?: string | null;
  conductorTelefono?: string | null;
  recibidoPor?: string | null;
}

/** Detalle de un despacho: cabecera + líneas + novedades + línea de tiempo (reutiliza Auditoria). */
export function useDespacho(id: string | undefined) {
  const [detalle, setDetalle] = useState<DetalleDespacho | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError("");
    try {
      const data = await fetchAuth(`/despachos/${id}`);
      setDetalle(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando el despacho.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  const actualizarEstado = useCallback(
    async (input: ActualizarEstadoDespachoInput) => {
      await fetchAuth(`/despachos/${id}/estado`, { method: "PATCH", body: JSON.stringify(input) });
      await refresh();
    },
    [id, refresh],
  );

  const actualizarLinea = useCallback(
    async (
      lineaId: string,
      input: {
        cantidadPreparada?: number | null;
        cantidadDespachada?: number | null;
        cantidadEntregada?: number | null;
        observacion?: string | null;
        /** Obligatorio al corregir un despacho ya entregado. */
        motivo?: string;
      },
    ) => {
      await fetchAuth(`/despachos/${id}/lineas/${lineaId}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
      await refresh();
    },
    [id, refresh],
  );

  const actualizarEncabezado = useCallback(
    async (input: ActualizarEncabezadoInput) => {
      await fetchAuth(`/despachos/${id}`, { method: "PATCH", body: JSON.stringify(input) });
      await refresh();
    },
    [id, refresh],
  );

  const eliminar = useCallback(
    async (motivo: string) => {
      await fetchAuth(`/despachos/${id}`, { method: "DELETE", body: JSON.stringify({ motivo }) });
    },
    [id],
  );

  const crearNovedad = useCallback(
    async (tipo: string, descripcion: string) => {
      await fetchAuth(`/despachos/${id}/novedades`, {
        method: "POST",
        body: JSON.stringify({ tipo, descripcion }),
      });
      await refresh();
    },
    [id, refresh],
  );

  const resolverNovedad = useCallback(
    async (novedadId: string, observacionResolucion?: string) => {
      await fetchAuth(`/despachos/${id}/novedades/${novedadId}/resolver`, {
        method: "PATCH",
        body: JSON.stringify({ observacionResolucion }),
      });
      await refresh();
    },
    [id, refresh],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    detalle,
    loading,
    error,
    refresh,
    actualizarEstado,
    actualizarLinea,
    actualizarEncabezado,
    eliminar,
    crearNovedad,
    resolverNovedad,
  };
}
