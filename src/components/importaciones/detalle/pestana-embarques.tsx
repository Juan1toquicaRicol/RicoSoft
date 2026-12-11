import { Plus, Ship } from "lucide-react";
import { toast } from "sonner";
import { EstadoBadge } from "@/components/ui/badge";
import { BarraVencimiento } from "@/components/ui/barra-vencimiento";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { HitosLotePanel } from "@/components/importaciones/hitos-lote-panel";
import { EstadoVacioPestana } from "@/components/importaciones/orden-detalle";
import { ResumenEmbarque } from "@/components/importaciones/resumen-embarque";
import {
  type useOrdenCompraIntl,
  type LoteImportacion,
  type OrdenCompraIntl,
} from "@/hooks/use-importaciones";
import {
  derivarSituacionEmbarque,
  loteLlegoAPuerto,
} from "@/components/importaciones/seguimiento-derivado";
import { money } from "@/lib/data";
import { EmbarqueTrackingPanel } from "./embarque-tracking-panel";
import { DocumentosLotePanel } from "./documentos-lote-panel";
import { ExpedienteAduaneroPanel } from "./expediente-aduanero-panel";

/**
 * Estado del lote para el encabezado: si los hechos leídos (hitos, p. ej. del correo) ya dicen
 * que salió hacia planta o fue recibido, se muestra eso y no el estado atrasado del lote.
 */
function estadoVisibleLote(lote: LoteImportacion): string {
  const derivado = derivarSituacionEmbarque(lote, new Date()).estado;
  return derivado === "En tránsito hacia Ricol" || derivado === "Recibido en planta"
    ? derivado
    : lote.estado;
}

const ESTADOS_TRANSITO_MANUAL = ["En tránsito", "En puerto", "En inspección"];

/** Pestaña Embarques: un bloque por lote con su seguimiento, costos, hitos y expediente. */
export function PestanaEmbarques({
  orden,
  acciones,
  puedeCrear,
  puedeGestionarTransito,
  puedeRecibir,
  onNuevoLote,
}: {
  orden: OrdenCompraIntl;
  acciones: ReturnType<typeof useOrdenCompraIntl>;
  puedeCrear: boolean;
  puedeGestionarTransito: boolean;
  puedeRecibir: boolean;
  onNuevoLote: () => void;
}) {
  const {
    actualizarEmbarqueLote,
    agregarContenedor,
    eliminarContenedor,
    sincronizarTracking,
    actualizarExpediente,
    eliminarDocumentoExpediente,
    descargarDocumentoExpediente,
    registrarHito,
    eliminarHito,
    eliminarDocumentoLote,
    descargarDocumentoLote,
    recibirPreCompraPlanta,
  } = acciones;
  const descripcionItem = (itemId: string) =>
    orden.items.find((i) => i.id === itemId)?.descripcion ?? "—";

  return (
    <>
      <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
        <div className="flex items-center justify-between border-b border-slate-200 p-4 bg-slate-50/80">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-2">
            <Ship className="h-3.5 w-3.5" /> Lotes de Embarque
          </h3>
          {puedeCrear && orden.estado !== "Anulada" && orden.estado !== "Cerrada" && (
            <Button size="xs" onClick={onNuevoLote} className="h-7 text-xs">
              <Plus className="h-3 w-3 mr-1" /> Registrar Lote
            </Button>
          )}
        </div>

        {orden.lotes.length === 0 ? (
          <EstadoVacioPestana
            titulo="Sin lotes de embarque"
            descripcion="Esta orden no tiene lotes registrados todavía."
            accion={
              puedeCrear &&
              orden.estado !== "Anulada" &&
              orden.estado !== "Cerrada" && (
                <Button size="xs" onClick={onNuevoLote} className="h-7 text-xs">
                  <Plus className="h-3 w-3 mr-1" /> Registrar Lote
                </Button>
              )
            }
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {orden.lotes.map((lote) => (
              <div key={lote.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between flex-wrap gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">BL/AWB {lote.blAwb}</p>
                    <p className="text-xs text-slate-500">
                      {lote.puertoOrigen} → {lote.puertoDestino}
                      {lote.contenedor ? ` · Contenedor ${lote.contenedor}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <EstadoBadge estado={estadoVisibleLote(lote)} />
                    {ESTADOS_TRANSITO_MANUAL.includes(lote.estado) &&
                      !loteLlegoAPuerto(lote) &&
                      lote.fechaLlegadaEstimada && (
                        <BarraVencimiento
                          fecha={lote.fechaLlegadaEstimada}
                          etiquetaVencido="Debió llegar"
                          ventanaDias={20}
                        />
                      )}
                  </div>
                </div>

                <ResumenEmbarque
                  lote={lote}
                  documentos={orden.documentos}
                  pagos={orden.pagos}
                  puedeRecibir={puedeRecibir}
                  onConfirmarRecepcion={async (loteId, fecha) => {
                    try {
                      await recibirPreCompraPlanta(loteId, fecha);
                      toast.success("Recepción en planta registrada.");
                    } catch (err: unknown) {
                      toast.error(
                        err instanceof Error
                          ? err.message
                          : "No fue posible registrar la recepción.",
                      );
                    }
                  }}
                />

                {lote.costeos.length > 0 && (
                  <div className="rounded-md border border-slate-200 overflow-hidden">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow className="hover:bg-slate-50">
                          <TableHead className="text-slate-600 font-bold px-3 py-2">Ítem</TableHead>
                          <TableHead className="text-slate-600 font-bold px-3 py-2 text-right">
                            Costo total COP
                          </TableHead>
                          <TableHead className="text-slate-600 font-bold px-3 py-2 text-right">
                            Costo unitario COP
                          </TableHead>
                          <TableHead className="text-slate-600 font-bold px-3 py-2 text-right">
                            Dif. cambio COP
                          </TableHead>
                          <TableHead className="text-slate-600 font-bold px-3 py-2">Tipo</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {lote.costeos.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell className="px-3 py-2">{descripcionItem(c.itemId)}</TableCell>
                            <TableCell className="num px-3 py-2 text-right font-bold">
                              {money(c.costoTotalCop, "COP")}
                            </TableCell>
                            <TableCell className="num px-3 py-2 text-right">
                              {money(c.costoUnitarioCop, "COP")}
                            </TableCell>
                            <TableCell className="num px-3 py-2 text-right">
                              {money(c.diferenciaCambioCop, "COP")}
                            </TableCell>
                            <TableCell className="px-3 py-2">
                              <EstadoBadge estado={c.esProvisional ? "Pendiente" : "Aprobada"} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                <EmbarqueTrackingPanel
                  lote={lote}
                  canManage={puedeGestionarTransito}
                  onEditar={actualizarEmbarqueLote}
                  onAgregarContenedor={agregarContenedor}
                  onEliminarContenedor={eliminarContenedor}
                  onSincronizar={sincronizarTracking}
                />

                <HitosLotePanel
                  lote={lote}
                  canManage={puedeGestionarTransito}
                  onRegistrar={registrarHito}
                  onEliminar={eliminarHito}
                />

                <DocumentosLotePanel
                  lote={lote}
                  canManage={puedeGestionarTransito}
                  onEliminar={eliminarDocumentoLote}
                  onDescargar={descargarDocumentoLote}
                />

                <ExpedienteAduaneroPanel
                  lote={lote}
                  canManage={puedeGestionarTransito}
                  onActualizar={actualizarExpediente}
                  onEliminarDocumento={eliminarDocumentoExpediente}
                  onDescargarDocumento={descargarDocumentoExpediente}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
