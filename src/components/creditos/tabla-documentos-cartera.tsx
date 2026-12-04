import { Eye } from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DocumentoCarteraSiesa } from "@/hooks/use-creditos";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";

function formatFecha(iso: string | null | undefined) {
  if (!iso) return "—";
  // Las fechas de SIESA llegan a medianoche UTC: en UTC-5 se verían un día antes.
  return new Date(iso).toLocaleDateString("es-CO", { timeZone: "UTC" });
}

/** Número visible del documento: prefijo + consecutivo tal como vienen de Siesa. */
function numeroDocumento(d: DocumentoCarteraSiesa) {
  const partes = [d.prefijo, d.consecutivo !== null ? String(d.consecutivo) : null].filter(Boolean);
  return partes.length > 0 ? partes.join("-") : "—";
}

/**
 * Detalle documento por documento de la cartera de UN cliente (facturas,
 * notas y cuotas abiertas en Siesa). Compartido por Créditos > Cartera Siesa
 * (Desglose de cartera) y la ficha 360 del cliente (pestaña Cartera), para
 * que ambas vistas muestren exactamente lo mismo. Solo lectura.
 */
export function TablaDocumentosCartera({
  documentos,
  className,
  onVerDetalle,
}: {
  documentos: DocumentoCarteraSiesa[];
  className?: string;
  /** Si se da, cada documento muestra un botón para revisar su detalle (líneas). */
  onVerDetalle?: (documento: DocumentoCarteraSiesa) => void;
}) {
  // La cuota solo se muestra si algún documento realmente está en cuotas.
  const mostrarCuota = documentos.some((d) => (d.nroCuota ?? 0) > 1);
  const columnas = (mostrarCuota ? 8 : 7) + (onVerDetalle ? 1 : 0);

  return (
    <div className={cn("overflow-auto rounded-md border border-slate-200 bg-white", className)}>
      <Table>
        <TableHeader className="sticky top-0 bg-slate-100">
          <TableRow className="hover:bg-slate-100">
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Tipo
            </TableHead>
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Número
            </TableHead>
            {mostrarCuota && (
              <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600 text-right">
                Cuota
              </TableHead>
            )}
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Fecha
            </TableHead>
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Vence
            </TableHead>
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600 text-right">
              Saldo
            </TableHead>
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600 text-right">
              Días mora
            </TableHead>
            <TableHead className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Estado
            </TableHead>
            {onVerDetalle && (
              <TableHead className="px-3 py-2 text-right text-[10px] font-bold uppercase tracking-wider text-slate-600">
                Detalle
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody className="text-xs text-slate-800">
          {documentos.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={columnas} className="py-6 text-center text-slate-500">
                Sin documentos abiertos.
              </TableCell>
            </TableRow>
          ) : (
            documentos.map((d, i) => (
              <TableRow key={`${d.tipoDocto}-${d.prefijo}-${d.consecutivo}-${d.nroCuota}-${i}`}>
                <TableCell className="px-3 py-2 font-mono font-bold text-slate-900">
                  {d.tipoDocto ?? "—"}
                </TableCell>
                <TableCell className="px-3 py-2 font-mono">{numeroDocumento(d)}</TableCell>
                {mostrarCuota && (
                  <TableCell className="num px-3 py-2 text-right">{d.nroCuota ?? "—"}</TableCell>
                )}
                <TableCell className="px-3 py-2 font-mono text-slate-500">
                  {formatFecha(d.fecha)}
                </TableCell>
                <TableCell className="px-3 py-2 font-mono">{formatFecha(d.vence)}</TableCell>
                <TableCell className="num px-3 py-2 text-right font-bold text-slate-900">
                  {money(d.saldo)}
                </TableCell>
                <TableCell
                  className={cn(
                    "num px-3 py-2 text-right",
                    d.diasMora > 0 ? "font-bold text-red-600" : "text-slate-400",
                  )}
                >
                  {d.diasMora > 0 ? d.diasMora : "—"}
                </TableCell>
                <TableCell className="px-3 py-2">
                  <EstadoBadge estado={d.estado} />
                </TableCell>
                {onVerDetalle && (
                  <TableCell className="px-3 py-2 text-right">
                    <Button
                      size="xs"
                      variant="outline"
                      className="h-6 gap-1 text-[10px] font-bold"
                      onClick={() => onVerDetalle(d)}
                    >
                      <Eye className="h-3 w-3" /> Ver
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
