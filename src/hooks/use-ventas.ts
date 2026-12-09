import { useCallback, useEffect, useState } from "react";
import { fetchAuth } from "@/lib/session";
import type { DetalleFacturaSiesa } from "@/hooks/use-creditos";

export type EstadoDisponibilidadComercial =
  "disponible" | "requiere_produccion" | "requiere_produccion_y_compra" | "requiere_compra_directa";

export interface NecesidadCompraDisponibilidad {
  componenteRowId: number;
  descripcion: string | null;
  referencia: string | null;
  cantidadNecesaria: number;
  cantidadDisponible: number;
  deficit: number;
}

export interface DisponibilidadComercial {
  itemRowId: number;
  descripcion: string | null;
  referencia: string | null;
  unidadMedida: string | null;
  cantidadSolicitada: number;
  cantidadExistente: number;
  cantidadComprometida: number;
  disponibleLibre: number;
  deficit: number;
  estado: EstadoDisponibilidadComercial;
  capacidadProductiva: number | null;
  materialLimitante: string | null;
  deficitProductivo: number;
  necesidadesCompra: NecesidadCompraDisponibilidad[];
  /** Desglose del total por bodega (null si Siesa no lo devolvió). */
  bodegas?: Array<{
    bodegaRowId: number;
    codigo: string;
    nombre: string;
    cantidadExistente: number;
    cantidadComprometida: number;
    cantidadPendienteEntrar: number;
    disponibleLibre: number;
  }> | null;
  ingresosImportacion?: Array<{
    loteId: string;
    itemId: string;
    orden: string;
    embarque: string;
    fechaDisponibilidad: string | null;
    evidenciaFecha: string | null;
    etaPuerto: string | null;
    fuenteEta: string | null;
    actualizadoEn: string;
    cantidadPendiente: number;
    porRecibir: number;
    recibidaSinConciliar: number;
    siesa?: {
      documento: string;
      estado: "ELABORACION" | "APROBADO" | "COSTOS_PROCESADOS" | "CUMPLIDO" | "ANULADO";
      fechaArribo: string | null;
      importada: number;
      nacionalizada: number;
      entrada: number;
    } | null;
  }>;
}

export interface RespuestaDisponibilidad {
  disponible: boolean;
  motivo?: string;
  resultado?: DisponibilidadComercial;
}

/** "¿Puedo vender esto?" — consulta bajo demanda, no autocarga como los demás hooks del sistema. */
export function useDisponibilidadComercial() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const consultar = useCallback(
    async (itemRowId: number, cantidad: number): Promise<RespuestaDisponibilidad> => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchAuth(
          `/ventas/disponibilidad?itemRowId=${encodeURIComponent(itemRowId)}&cantidad=${encodeURIComponent(cantidad)}`,
        );
        return data;
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : "Error consultando la disponibilidad comercial.",
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { consultar, loading, error };
}

/** Cliente recurrente (compró en ≥2 de los últimos 3 meses completos) inactivo hace más de 45 días. */
export interface ClienteEnRiesgo {
  clienteRowId: number;
  clienteNombre: string | null;
  diasInactivo: number;
  /** Promedio mensual (venta/kilos) durante los meses en que sí compró, de los últimos 3 completos. */
  promedioMensualNeto: number;
  promedioMensualKilos: number;
  /** promedio mensual × (diasInactivo / 30) — estimado, no una cifra contable exacta. */
  ventaEstimadaPerdida: number;
  kilosEstimadosPerdidos: number;
  severidad: "alta" | "media";
}

export interface CaidaClienteTop {
  clienteRowId: number | null;
  clienteNombre: string | null;
  netoUltimoMes: number;
  netoMesAnterior: number;
  caidaPct: number;
}

export interface CentroComercial {
  disponible: boolean;
  motivo?: string;
  productosEnRiesgoQuiebre?: {
    itemRowId: number;
    titulo: string;
    referencia: string | null;
    cantidad: number | null;
    unidadMedida: string | null;
    motivo: string;
    detalle: {
      diasCobertura?: number | null;
      ventaPromedioMensual?: number;
      cantidadExistente?: number;
    };
    accion: { tipo: string; itemRowId: number; descripcion: string | null; cantidad?: number };
  }[];
  clientesInactivos?: ClienteEnRiesgo[];
  caidasClientesTop?: CaidaClienteTop[];
  totalVentaEnRiesgo?: number;
  totalKilosEnRiesgo?: number;
}

/** Centro Comercial: qué debe atender hoy el área de ventas — riesgo de quiebre + clientes en riesgo. */
export function useCentroComercial() {
  const [centro, setCentro] = useState<CentroComercial>({ disponible: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAuth("/ventas/centro");
      setCentro(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error cargando el Centro Comercial.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { centro, loading, error, refresh };
}

export interface ProductoHistoricoCliente {
  itemRowId: number;
  descripcion: string | null;
  referencia: string | null;
  unidadMedida: string | null;
  cantidadHistorica: number;
  netoHistorico: number;
  numCompras: number;
  /** ISO string. */
  ultimaCompra: string;
}

export interface RespuestaHistoricoCliente {
  disponible: boolean;
  motivo?: string;
  productos?: ProductoHistoricoCliente[];
}

/** "¿Qué dejó de comprar este cliente?" — consulta bajo demanda (drill-down de Clientes en riesgo). */
export function useHistoricoComprasCliente() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const consultar = useCallback(
    async (clienteRowId: number): Promise<RespuestaHistoricoCliente> => {
      setLoading(true);
      setError("");
      try {
        return await fetchAuth(`/ventas/clientes/${clienteRowId}/historico`);
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : "Error cargando el histórico de compras del cliente.",
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { consultar, loading, error };
}

export interface ItemBusqueda {
  itemRowId: number;
  descripcion: string | null;
  referencia: string | null;
  unidadMedida: string | null;
}

export interface RespuestaBusquedaProductos {
  disponible: boolean;
  motivo?: string;
  items?: ItemBusqueda[];
}

/** Autocompletado de producto por descripción/referencia — consulta bajo demanda (debounce lo maneja quien la use). */
export function useBusquedaProductos() {
  const [loading, setLoading] = useState(false);

  const buscar = useCallback(async (search: string): Promise<RespuestaBusquedaProductos> => {
    if (search.trim().length < 2) return { disponible: true, items: [] };
    setLoading(true);
    try {
      return await fetchAuth(`/ventas/productos/buscar?search=${encodeURIComponent(search)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  return { buscar, loading };
}

export interface ClientePorProducto {
  clienteRowId: number | null;
  clienteNombre: string | null;
  cantidadHistorica: number;
  netoHistorico: number;
}

export interface ContextoProducto {
  disponible: boolean;
  motivo?: string;
  itemRowId?: number;
  descripcion?: string | null;
  referencia?: string | null;
  unidadMedida?: string | null;
  costoUnitario?: number | null;
  precioPromedioVenta?: number | null;
  margenPromedioPct?: number | null;
  ventanaPrecioDias?: number;
  lineasVentaRecientes?: number;
  clientes?: ClientePorProducto[];
}

/** "¿Cuánto cuesta?" y "¿a quién se le vende?" — contexto comercial de un producto elegido en el autocompletado. */
export function useContextoProducto() {
  const [loading, setLoading] = useState(false);

  const consultar = useCallback(async (itemRowId: number): Promise<ContextoProducto> => {
    setLoading(true);
    try {
      return await fetchAuth(`/ventas/productos/${itemRowId}/contexto`);
    } finally {
      setLoading(false);
    }
  }, []);

  return { consultar, loading };
}

/** Lote facturado de un producto en un rango (líneas de factura de venta). */
export interface LoteProducto {
  /** null = la línea no trae lote en Siesa. */
  lote: string | null;
  cantidad: number;
  documentos: number;
  clientes: number;
  primeraFecha: string | null;
  ultimaFecha: string | null;
}

export interface RespuestaLotesProducto {
  disponible: boolean;
  motivo?: string;
  itemRowId?: number;
  facturado?: LoteProducto[];
}

export interface DocumentoLoteProducto {
  docRowId: number;
  /** "FVE FV-32413"; null si Siesa no trae el consecutivo. */
  numero: string | null;
  fecha: string;
  clienteNombre: string | null;
  clienteNit: string | null;
  cantidad: number;
}

export interface RespuestaDocumentosLote {
  disponible: boolean;
  motivo?: string;
  documentos?: DocumentoLoteProducto[];
}

/** Lotes de un producto en un rango de fechas (ambas fechas inclusivas, YYYY-MM-DD). */
export function useLotesProducto() {
  const [loading, setLoading] = useState(false);

  const consultar = useCallback(
    async (itemRowId: number, desde: string, hasta: string): Promise<RespuestaLotesProducto> => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ desde, hasta });
        return await fetchAuth(`/ventas/productos/${itemRowId}/lotes?${qs.toString()}`);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { consultar, loading };
}

/** Facturas que salieron de un lote concreto (lote "" = líneas sin lote). */
export function useDocumentosLoteProducto() {
  const [loading, setLoading] = useState(false);

  const consultar = useCallback(
    async (
      itemRowId: number,
      lote: string | null,
      desde: string,
      hasta: string,
    ): Promise<RespuestaDocumentosLote> => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ desde, hasta, lote: lote ?? "" });
        return await fetchAuth(`/ventas/productos/${itemRowId}/lotes/documentos?${qs.toString()}`);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  return { consultar, loading };
}

/** Datos de la vista imprimible de la factura (misma forma que el backend; Siesa solo lectura). */
export interface LineaImpuestoFactura {
  descripcion: string;
  base: number;
  tasa: number;
  valor: number;
}
export interface EncabezadoFacturaVenta {
  empresa: {
    razonSocial: string | null;
    nit: string | null;
    dv: string | null;
    notas: string | null;
  };
  cliente: { nit: string | null; razonSocial: string | null; sucursal: string | null };
  contacto: {
    nombre: string | null;
    direccion: string | null;
    ciudad: string | null;
    telefono: string | null;
  };
  vendedor: string | null;
  ordenCompra: string | null;
  documentoAlterno: string | null;
  condicionPago: string | null;
  formaPago: string | null;
  fechaVencimiento: string | null;
  moneda: string | null;
  notas: string | null;
  remisiones: string[];
  impuestos: LineaImpuestoFactura[];
  retenciones: LineaImpuestoFactura[];
}

/** Factura de venta con sus líneas (y lote), más número y cliente. */
export type DetalleFacturaVenta = DetalleFacturaSiesa & {
  numero?: string | null;
  clienteNombre?: string | null;
  clienteNit?: string | null;
  encabezado?: EncabezadoFacturaVenta | null;
};

/** Detalle de una factura de venta por su id interno de Siesa; se consulta al abrirla. */
export function useDetalleFacturaVenta(docRowId: number | null) {
  const [detalle, setDetalle] = useState<DetalleFacturaVenta | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (docRowId === null) {
      setDetalle(null);
      return;
    }
    let cancelado = false;
    setDetalle(null);
    setLoading(true);
    fetchAuth(`/ventas/facturas/${docRowId}`)
      .then((data) => !cancelado && setDetalle(data))
      .catch(
        () =>
          !cancelado &&
          setDetalle({ disponible: false, motivo: "No se pudo leer el detalle de la factura." }),
      )
      .finally(() => !cancelado && setLoading(false));
    return () => {
      cancelado = true;
    };
  }, [docRowId]);

  return { detalle, loading };
}

/** Pedido de venta con saldo por facturar; valores en pesos, SIN IVA (misma base que Analítica). */
export interface PedidoPendienteFacturar {
  pedidoRowId: number;
  /** Consecutivo del PDV en UnoEE (el número del pedido). */
  consecutivo: number | null;
  /** ISO a medianoche UTC. */
  fecha: string;
  clienteRowId: number | null;
  clienteNombre: string | null;
  clienteNit: string | null;
  vendedorNombre: string | null;
  valorPedido: number;
  valorFacturado: number;
  valorPendiente: number;
  /** 0-100. */
  porcentajeFacturado: number;
  diasAbierto: number;
  /** Id del mismo pedido en RicoSoft (Comercial) si ya se sincronizó; null si no existe. */
  pedidoComercialId?: string | null;
}

export interface ResumenPedidosPendientes {
  pedidos: number;
  clientes: number;
  valorPedido: number;
  valorFacturado: number;
  valorPendiente: number;
  porcentajeFacturado: number;
}

export interface RespuestaPedidosPendientes {
  disponible: boolean;
  motivo?: string;
  resumen?: ResumenPedidosPendientes;
  pedidos?: PedidoPendienteFacturar[];
  /** Facturado (sin IVA) en el mes calendario actual, para comparar con lo pendiente. */
  facturadoMes?: { neto: number; documentos: number; desde: string };
}

/** Pedidos pendientes de facturar frente a lo ya facturado (Siesa, solo lectura). */
export function usePedidosPendientesFacturar(rango: { desde?: string; hasta?: string } = {}) {
  const [datos, setDatos] = useState<RespuestaPedidosPendientes | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { desde, hasta } = rango;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (desde) params.set("desde", desde);
      if (hasta) params.set("hasta", hasta);
      const consulta = params.toString();
      setDatos(
        await fetchAuth(`/ventas/pedidos-pendientes-facturar${consulta ? `?${consulta}` : ""}`),
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "No se pudieron cargar los pedidos pendientes.",
      );
    } finally {
      setLoading(false);
    }
  }, [desde, hasta]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { datos, loading, error, refresh };
}

/** Factura de venta de la bandeja (Siesa). Valores en pesos; 
eto es sin IVA y 	otal es el facturado. */
export interface FacturaVenta {
  /** Id interno de Siesa; abre su detalle (GET /ventas/facturas/:id). */
  id: number;
  /** "FVE 25343"; null si Siesa no trae el consecutivo. */
  numero: string | null;
  /** ISO a medianoche UTC. */
  fecha: string;
  bruto: number;
  dscto: number;
  /** bruto − descuento (sin IVA). */
  neto: number;
  /** Total facturado según Siesa (con IVA, antes de retenciones). */
  total: number;
  clienteRowId: number | null;
  clienteNombre: string | null;
  clienteNit: string | null;
  vendedorRowId: number | null;
  vendedorNombre: string | null;
}

/** Bandeja paginada de facturas de venta (Gestión Comercial > Facturas). */
export function useFacturasVenta(params: {
  search?: string;
  /** Parámetros de filtros avanzados ya limpios (ver lib/filtros-facturas.ts). */
  filtros?: Record<string, string>;
  page: number;
  pageSize: number;
}) {
  const [items, setItems] = useState<FacturaVenta[]>([]);
  const [total, setTotal] = useState(0);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const { search, page, pageSize } = params;
  // Clave estable: el objeto de filtros se recrea en cada render.
  const filtrosClave = JSON.stringify(params.filtros ?? {});

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    setError("");
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (search) qs.set("search", search);
    for (const [clave, valor] of Object.entries(
      JSON.parse(filtrosClave) as Record<string, string>,
    )) {
      qs.set(clave, valor);
    }
    fetchAuth(`/ventas/facturas?${qs.toString()}`)
      .then((data) => {
        if (cancelado) return;
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setMotivo(data.disponible === false ? (data.motivo ?? "No disponible.") : null);
      })
      .catch((err: unknown) => {
        if (cancelado) return;
        setItems([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : "No fue posible cargar las facturas.");
      })
      .finally(() => !cancelado && setLoading(false));
    return () => {
      cancelado = true;
    };
  }, [search, filtrosClave, page, pageSize]);

  return { items, total, motivo, loading, error };
}
