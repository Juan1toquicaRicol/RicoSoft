import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Ban, Check, PackageCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { Badge, EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { money, formatCantidadPeso } from "@/lib/data";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import {
  useAccionesPedido,
  useDespachoPedido,
  usePedidoComercial,
  type DespachoPedido,
} from "@/hooks/use-comercial";
import { terminoBusquedaCartera } from "@/lib/cartera-busqueda";
import { PanelEstadoPedidoUnoee } from "@/components/panel-estado-pedido-unoee";
import { PanelSeguimientoPedido } from "@/components/panel-seguimiento-pedido";
import { PanelDespachoPedido } from "@/components/panel-despacho-pedido";
import { PanelDespachosLogisticos } from "@/components/panel-despachos-logisticos";
import { DetalleRemisionDialog } from "@/components/detalle-remision-dialog";
import {
  DetalleFacturaVentaDialog,
  DetalleFacturaVentaEmbebido,
} from "@/components/creditos/detalle-factura-dialog";
import { ProformaDocumento } from "@/components/proforma-documento";
import { EditarProformaPedidoDialog } from "@/components/editar-proforma-pedido-dialog";
import { confirmar } from "@/components/ui/confirmar";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

export const Route = createFileRoute("/comercial/pedidos/$id")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER),
  head: () => ({
    meta: [{ title: "Detalle de Pedido | RicoSoft" }],
  }),
  component: DetallePedido,
});

/** Texto de una fila de despacho cuando no hay documento que mostrar. */
function textoVacioDespacho(despacho: DespachoPedido | null | undefined, vacio: string): string {
  if (!despacho) return "Consultando Siesa...";
  if (!despacho.vinculado || !despacho.encontradoEnSiesa) return "—";
  return vacio;
}

function DetallePedido() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { pedido, loading, error, refresh } = usePedidoComercial(id);
  const despachoPedido = useDespachoPedido(id);
  const remisiones = despachoPedido.despacho?.remisiones ?? [];
  const facturas = [
    ...new Map(
      remisiones.flatMap((r) => (r.factura ? [[r.factura.rowId, r.factura] as const] : [])),
    ).values(),
  ];
  const acciones = useAccionesPedido();
  const { user } = useSession();
  const [procesando, setProcesando] = useState(false);
  // Qué documento se visualiza arriba del pedido: el pedido, su proforma o una de sus facturas.
  const [vista, setVista] = useState<"pedido" | "proforma" | "factura">("pedido");
  const [facturaVista, setFacturaVista] = useState<number | null>(null);
  const [editandoProforma, setEditandoProforma] = useState(false);
  const [remisionAbierta, setRemisionAbierta] = useState<{
    rowId: number;
    numero: string | null;
  } | null>(null);
  const [facturaAbierta, setFacturaAbierta] = useState<{
    rowId: number;
    numero: string | null;
  } | null>(null);

  // Los detalles de remisión y factura salen de /ventas/*: exigen ventas.ver.
  const puedeVerDocumentosVenta = hasPermission(user, PERMISOS_SISTEMA.VENTAS_VER);
  const puedeVerProforma = hasPermission(user, PERMISOS_SISTEMA.PROFORMAS_VER);
  const puedeConfirmar = hasPermission(user, PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_CONFIRMAR);
  const puedeGestionarPedido = hasPermission(user, PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_GESTIONAR);
  const puedeCrearProforma =
    hasPermission(user, PERMISOS_SISTEMA.PROFORMAS_GESTIONAR) && puedeGestionarPedido;

  const eliminarProformaDelPedido = async () => {
    if (!pedido?.proforma) return;
    if (
      !(await confirmar({
        titulo: `¿Eliminar la proforma ${pedido.proforma.numero}?`,
        descripcion: "El pedido se conserva.",
        accion: "Eliminar proforma",
        destructiva: true,
      }))
    ) {
      return;
    }
    await ejecutar(() => acciones.eliminarProforma(pedido.id), "Proforma eliminada.");
  };

  const eliminarDefinitivamente = async () => {
    if (!pedido) return;
    if (
      !(await confirmar({
        titulo: `¿Eliminar el pedido ${pedido.numeroFormateado}?`,
        descripcion: "Se borra para siempre. No se puede deshacer.",
        accion: "Eliminar pedido",
        destructiva: true,
      }))
    ) {
      return;
    }
    try {
      await acciones.eliminar(pedido.id);
      toast.success(`Pedido ${pedido.numeroFormateado} eliminado.`);
      navigate({ to: "/comercial/gestion", search: { tab: "pedidos" } });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible eliminar el pedido.");
    }
  };

  const ejecutar = async (fn: () => Promise<unknown>, mensajeExito: string) => {
    setProcesando(true);
    try {
      await fn();
      toast.success(mensajeExito);
      await refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible completar la acción.");
    } finally {
      setProcesando(false);
    }
  };

  if (loading) {
    return (
      <AppShell title="Pedido" description="Cargando...">
        <BloqueCargando etiqueta="Cargando pedido..." />
      </AppShell>
    );
  }

  if (error || !pedido) {
    return (
      <AppShell title="Pedido" description="No encontrado">
        <p className="text-xs text-slate-500">{error || "Pedido no encontrado."}</p>
        <Link
          to="/comercial/gestion"
          search={{ tab: "pedidos" }}
          className="mt-2 inline-block text-xs font-semibold text-estado-info-fg hover:underline"
        >
          Volver a Gestión Comercial
        </Link>
      </AppShell>
    );
  }

  return (
    <AppShell
      title={pedido.erpNumero || pedido.numeroFormateado}
      description={`Pedido comercial de ${pedido.clienteNombre}`}
      actions={
        <>
          <Link to="/comercial/gestion" search={{ tab: "pedidos" }}>
            <Button size="sm" variant="outline" className="gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" /> Volver
            </Button>
          </Link>
          {puedeConfirmar && pedido.estado === "BORRADOR" && (
            <Button
              size="sm"
              disabled={procesando}
              className="gap-1.5"
              onClick={() => ejecutar(() => acciones.confirmar(pedido.id), "Pedido confirmado.")}
            >
              <Check className="h-3.5 w-3.5" /> Confirmar
            </Button>
          )}
          {puedeConfirmar && pedido.estado === "CONFIRMADO" && (
            <Button
              size="sm"
              disabled={procesando}
              className="gap-1.5"
              onClick={() =>
                ejecutar(
                  () => acciones.marcarListoParaErp(pedido.id),
                  "Pedido marcado listo para ERP.",
                )
              }
            >
              <PackageCheck className="h-3.5 w-3.5" /> Marcar listo para ERP
            </Button>
          )}
          {/* El backend exige pedidos_comerciales.gestionar para anular. */}
          {puedeGestionarPedido &&
            ["BORRADOR", "CONFIRMADO", "LISTO_PARA_ERP"].includes(pedido.estado) && (
              <Button
                size="sm"
                variant="outline"
                disabled={procesando}
                className="gap-1.5 text-estado-danger-fg hover:bg-estado-danger-bg"
                onClick={() => ejecutar(() => acciones.anular(pedido.id), "Pedido anulado.")}
              >
                <Ban className="h-3.5 w-3.5" /> Anular
              </Button>
            )}
        </>
      }
    >
      <div
        role="tablist"
        aria-label="Documento a visualizar"
        className="mb-4 flex flex-wrap items-center gap-1"
      >
        <Button
          size="sm"
          role="tab"
          aria-selected={vista === "pedido"}
          variant={vista === "pedido" ? "default" : "outline"}
          onClick={() => setVista("pedido")}
        >
          Pedido
        </Button>
        <Button
          size="sm"
          role="tab"
          aria-selected={vista === "proforma"}
          variant={vista === "proforma" ? "default" : "outline"}
          disabled={!pedido.proforma || !puedeVerProforma}
          title={
            !pedido.proforma
              ? "Este pedido no tiene proforma"
              : !puedeVerProforma
                ? "No tienes permiso para ver proformas"
                : undefined
          }
          onClick={() => setVista("proforma")}
        >
          Proforma
        </Button>
        <Button
          size="sm"
          role="tab"
          aria-selected={vista === "factura"}
          variant={vista === "factura" ? "default" : "outline"}
          disabled={facturas.length === 0 || !puedeVerDocumentosVenta}
          title={
            facturas.length === 0
              ? "Este pedido aún no tiene facturas"
              : !puedeVerDocumentosVenta
                ? "No tienes permiso para ver facturas"
                : undefined
          }
          onClick={() => {
            setFacturaVista((actual) =>
              actual !== null && facturas.some((f) => f.rowId === actual)
                ? actual
                : (facturas[0]?.rowId ?? null),
            );
            setVista("factura");
          }}
        >
          {facturas.length > 1 ? `Facturas (${facturas.length})` : "Factura"}
        </Button>
        {vista === "factura" && facturas.length > 1 && (
          <select
            aria-label="Factura"
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
            value={facturaVista ?? ""}
            onChange={(e) => setFacturaVista(Number(e.target.value))}
          >
            {facturas.map((f) => (
              <option key={f.rowId} value={f.rowId}>
                {f.numero ?? `Factura ${f.rowId}`}
              </option>
            ))}
          </select>
        )}
      </div>

      {vista === "proforma" && pedido.proforma && (
        <ProformaDocumento id={pedido.proforma.id} desdePedido={pedido.id} embebido />
      )}
      {vista === "factura" && facturaVista !== null && (
        <DetalleFacturaVentaEmbebido
          docRowId={facturaVista}
          titulo={facturas.find((f) => f.rowId === facturaVista)?.numero}
        />
      )}
      {vista === "pedido" && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-4 md:col-span-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-800">Encabezado</h3>
                <EstadoBadge estado={pedido.estado} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <dt className="text-slate-500">Cliente</dt>
                <dd className="font-medium">{pedido.clienteNombre}</dd>
                <dt className="text-slate-500">NIT</dt>
                <dd>{pedido.clienteNit || "—"}</dd>
                <dt className="text-slate-500">Vendedor</dt>
                <dd>{pedido.vendedorNombre || "—"}</dd>
                <dt className="text-slate-500">Fecha</dt>
                <dd>{formatearFechaDocumento(pedido.fecha)}</dd>
                <dt className="text-slate-500">Moneda</dt>
                <dd>{pedido.moneda}</dd>
              </dl>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-800">Documentos relacionados</h3>
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Proforma</span>
                  {pedido.proforma ? (
                    <span className="flex items-center gap-2">
                      <Link
                        to="/comercial/proformas/$id"
                        params={{ id: pedido.proforma.id }}
                        search={{ desdePedido: pedido.id }}
                      >
                        <Badge variant="outline">{pedido.proforma.numero}</Badge>
                      </Link>
                      {puedeCrearProforma && pedido.estado !== "ANULADO" && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="h-6 text-xs"
                          disabled={procesando}
                          onClick={() => setEditandoProforma(true)}
                        >
                          Editar
                        </Button>
                      )}
                      {puedeCrearProforma && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="h-6 text-xs text-estado-danger-fg hover:bg-estado-danger-bg"
                          disabled={procesando}
                          onClick={() => void eliminarProformaDelPedido()}
                        >
                          Eliminar
                        </Button>
                      )}
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <span className="text-slate-500">Sin proforma</span>
                      {puedeCrearProforma && (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={procesando}
                          onClick={() =>
                            void ejecutar(
                              () => acciones.crearProforma(pedido.id),
                              "Proforma creada.",
                            )
                          }
                        >
                          Crear proforma
                        </Button>
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Remisión</span>
                  <span className="flex flex-wrap justify-end gap-1">
                    {remisiones.length > 0 ? (
                      remisiones.map((r) => {
                        const etiqueta = r.numero ?? `Remisión ${r.remisionRowId}`;
                        return puedeVerDocumentosVenta ? (
                          <button
                            key={r.remisionRowId}
                            type="button"
                            title="Ver remisión"
                            onClick={() =>
                              setRemisionAbierta({ rowId: r.remisionRowId, numero: r.numero })
                            }
                          >
                            <Badge variant="outline" className="cursor-pointer hover:bg-slate-100">
                              {etiqueta}
                            </Badge>
                          </button>
                        ) : (
                          <Badge key={r.remisionRowId} variant="outline">
                            {etiqueta}
                          </Badge>
                        );
                      })
                    ) : (
                      <span className="text-slate-500">
                        {textoVacioDespacho(despachoPedido.despacho, "Sin remisión")}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Factura</span>
                  <span className="flex flex-wrap justify-end gap-1">
                    {facturas.length > 0 ? (
                      facturas.map((f) => {
                        const etiqueta = f.numero ?? `Factura ${f.rowId}`;
                        return puedeVerDocumentosVenta ? (
                          <button
                            key={f.rowId}
                            type="button"
                            title="Ver factura"
                            onClick={() => setFacturaAbierta({ rowId: f.rowId, numero: f.numero })}
                          >
                            <Badge variant="outline" className="cursor-pointer hover:bg-slate-100">
                              {etiqueta}
                            </Badge>
                          </button>
                        ) : (
                          <Badge key={f.rowId} variant="outline">
                            {etiqueta}
                          </Badge>
                        );
                      })
                    ) : (
                      <span className="text-slate-500">
                        {textoVacioDespacho(despachoPedido.despacho, "Sin factura")}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">CRM</span>
                  <span className="flex items-center gap-2">
                    {pedido.erpNumero && (
                      <span className="tabular-nums text-slate-700">{pedido.erpNumero}</span>
                    )}
                    <EstadoBadge
                      estado={
                        pedido.erpNumero || pedido.erpRowId
                          ? "Vinculado"
                          : "Pendiente de envío a ERP"
                      }
                    />
                  </span>
                </div>
              </div>
            </div>
          </div>

          {pedido.proforma && puedeCrearProforma && (
            <EditarProformaPedidoDialog
              pedidoId={pedido.id}
              proformaId={pedido.proforma.id}
              abierto={editandoProforma}
              onCerrar={() => setEditandoProforma(false)}
              onGuardado={() => void refresh()}
            />
          )}

          {puedeVerDocumentosVenta && (
            <>
              <DetalleRemisionDialog
                clienteRowId={pedido.clienteRowId ?? null}
                remision={remisionAbierta}
                onCerrar={() => setRemisionAbierta(null)}
              />
              <DetalleFacturaVentaDialog
                docRowId={facturaAbierta?.rowId ?? null}
                titulo={facturaAbierta?.numero}
                onCerrar={() => setFacturaAbierta(null)}
              />
            </>
          )}

          <PanelEstadoPedidoUnoee
            pedidoId={pedido.id}
            clienteBusqueda={terminoBusquedaCartera(pedido.clienteNit, pedido.clienteNombre)}
            clienteRowId={pedido.clienteRowId}
          />

          <PanelDespachoPedido
            despacho={despachoPedido.despacho}
            loading={despachoPedido.loading}
            error={despachoPedido.error}
            onActualizar={() => void despachoPedido.refresh()}
          />

          <PanelDespachosLogisticos
            pedidoId={pedido.id}
            remisiones={remisiones}
            estadoRemision={despachoPedido.despacho?.resumen?.estado}
            puedeVer={hasPermission(user, PERMISOS_SISTEMA.DESPACHOS_VER)}
            puedeGestionar={hasPermission(user, PERMISOS_SISTEMA.DESPACHOS_GESTIONAR)}
          />

          <PanelSeguimientoPedido
            pedidoId={pedido.id}
            version={`${pedido.estado}|${pedido.erpRowId ?? ""}`}
          />

          {user?.isSuperadmin && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1.5 text-xs text-estado-danger-fg hover:bg-estado-danger-bg hover:text-estado-danger-fg"
                disabled={procesando}
                onClick={() => void eliminarDefinitivamente()}
              >
                <Trash2 className="h-3.5 w-3.5" /> Eliminar definitivamente
              </Button>
            </div>
          )}

          <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Referencia</TableHead>
                    <TableHead>Descripción</TableHead>
                    <TableHead>Línea</TableHead>
                    <TableHead>Sublínea</TableHead>
                    <TableHead className="text-right">Cantidad</TableHead>
                    <TableHead className="text-right">Precio</TableHead>
                    <TableHead className="text-right">Descuento</TableHead>
                    <TableHead className="text-right">IVA</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                    <TableHead>Bodega</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pedido.items.map((it, idx) => {
                    const subLinea = it.cantidad * it.precioUnitario * (1 - it.descuentoPct / 100);
                    return (
                      <TableRow key={it.id ?? idx}>
                        <TableCell>{it.referencia || "—"}</TableCell>
                        <TableCell>{it.descripcion}</TableCell>
                        <TableCell>{it.linea || "—"}</TableCell>
                        <TableCell>{it.sublinea || "—"}</TableCell>
                        <TableCell className="text-right">
                          {formatCantidadPeso(it.cantidad, "KG")}
                        </TableCell>
                        <TableCell className="text-right">{money(it.precioUnitario)}</TableCell>
                        <TableCell className="text-right">{it.descuentoPct}%</TableCell>
                        <TableCell className="text-right">{it.ivaPct}%</TableCell>
                        <TableCell className="text-right">{money(subLinea)}</TableCell>
                        <TableCell>{it.bodega || "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="mt-4 ml-auto w-full max-w-xs rounded-lg border border-slate-200 bg-white p-4 text-xs">
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Subtotal</span>
              <span>{money(pedido.subtotal)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Descuentos</span>
              <span>{money(pedido.descuentos)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Impuestos</span>
              <span>{money(pedido.impuestos)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 py-1 font-semibold">
              <span>Total</span>
              <span>{money(pedido.total)}</span>
            </div>
          </div>

          {pedido.observaciones && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-xs">
              <h3 className="font-semibold text-slate-800">Observaciones</h3>
              <p className="mt-1 text-slate-600">{pedido.observaciones}</p>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
