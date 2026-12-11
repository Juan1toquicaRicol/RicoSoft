import { useCallback, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Database } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCantidad, formatCantidadPeso } from "@/lib/data";
import { fetchAuth } from "@/lib/session";

type EstadoSiesa = "ELABORACION" | "APROBADO" | "COSTOS_PROCESADOS" | "CUMPLIDO" | "ANULADO";

const ETIQUETA_ESTADO: Record<EstadoSiesa, string> = {
  ELABORACION: "En elaboración",
  APROBADO: "Aprobado",
  COSTOS_PROCESADOS: "Costos procesados",
  CUMPLIDO: "Cumplido",
  ANULADO: "Anulado",
};

interface DocumentoSiesa {
  rowId: number;
  numero: string;
  referenciaImportacion: string | null;
  fecha: string | null;
  fechaEmbarque: string | null;
  fechaArribo: string | null;
  estado: EstadoSiesa;
  lineas: {
    movtoRowId: number;
    referencia: string | null;
    descripcion: string | null;
    cantidadImportada: number;
    cantidadEntrada: number;
    ordenCompra: string | null;
  }[];
  vinculo: { loteId: string; ordenId: string; numeroOrden: string } | null;
}

const DIAS = [90, 180, 365, 730];
const dia = (v: string | null) => (v ? v.slice(0, 10) : "—");

/** Botón + diálogo de solo lectura con todos los documentos IMP de Siesa. */
export function BotonImpSiesa({ puedeCrear = false }: { puedeCrear?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [dias, setDias] = useState(180);
  const [anulados, setAnulados] = useState(false);
  const [docs, setDocs] = useState<DocumentoSiesa[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState("");

  const cargar = useCallback(async (d: number, a: boolean) => {
    setCargando(true);
    setMensaje("");
    try {
      const r = await fetchAuth(`/importaciones/siesa/documentos?dias=${d}&incluirAnulados=${a}`);
      setDocs((r.documentos ?? []) as DocumentoSiesa[]);
      if (!r.disponible) setMensaje(r.motivo || "Siesa no está disponible.");
    } catch (e) {
      setDocs(null);
      setMensaje(e instanceof Error ? e.message : "No se pudo consultar Siesa.");
    } finally {
      setCargando(false);
    }
  }, []);

  const abrir = () => {
    setAbierto(true);
    void cargar(dias, anulados);
  };

  return (
    <>
      <Button variant="outline" size="sm" className="gap-2" onClick={abrir}>
        <Database className="h-4 w-4" /> IMP en Siesa
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Importaciones (IMP) en Siesa</DialogTitle>
            <DialogDescription>
              Solo lectura. Muestra los documentos de importación de Siesa y el embarque de RicoSoft
              al que están vinculados.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              Últimos
              <select
                className="rounded-md border bg-background px-2 py-1"
                value={dias}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  setDias(d);
                  void cargar(d, anulados);
                }}
              >
                {DIAS.map((d) => (
                  <option key={d} value={d}>
                    {d} días
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={anulados}
                onChange={(e) => {
                  setAnulados(e.target.checked);
                  void cargar(dias, e.target.checked);
                }}
              />
              Incluir anulados
            </label>
            {docs && <span className="text-muted-foreground">{docs.length} documentos</span>}
          </div>
          {mensaje && <p className="text-sm text-estado-orange-fg">{mensaje}</p>}
          {cargando && <p className="text-sm text-muted-foreground">Consultando Siesa…</p>}
          {docs && docs.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Documento</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Embarque</TableHead>
                  <TableHead>Arribo</TableHead>
                  <TableHead>Ítems / OC Siesa</TableHead>
                  <TableHead className="text-right">Importada</TableHead>
                  <TableHead className="text-right">Entrada</TableHead>
                  <TableHead>En RicoSoft</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {docs.map((d) => {
                  const imp = d.lineas.reduce((s, l) => s + l.cantidadImportada, 0);
                  const ent = d.lineas.reduce((s, l) => s + l.cantidadEntrada, 0);
                  const ocs = [...new Set(d.lineas.map((l) => l.ordenCompra).filter(Boolean))];
                  return (
                    <TableRow key={d.rowId}>
                      <TableCell>
                        <div className="font-medium">{d.numero}</div>
                        <div className="text-xs text-muted-foreground">
                          {d.referenciaImportacion ?? ""} {dia(d.fecha)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{ETIQUETA_ESTADO[d.estado]}</Badge>
                      </TableCell>
                      <TableCell>{dia(d.fechaEmbarque)}</TableCell>
                      <TableCell>{dia(d.fechaArribo)}</TableCell>
                      <TableCell className="text-xs">
                        {d.lineas
                          .slice(0, 3)
                          .map((l) => l.referencia || l.descripcion || "—")
                          .join(", ")}
                        {d.lineas.length > 3 && ` +${d.lineas.length - 3}`}
                        {ocs.length > 0 && (
                          <div className="text-muted-foreground">{ocs.join(", ")}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">{formatCantidadPeso(imp, "KG")}</TableCell>
                      <TableCell className="text-right">{formatCantidadPeso(ent, "KG")}</TableCell>
                      <TableCell>
                        {d.vinculo ? (
                          <Link
                            to="/importaciones/$id"
                            params={{ id: d.vinculo.ordenId }}
                            className="text-blue-600 underline"
                          >
                            {d.vinculo.numeroOrden}
                          </Link>
                        ) : (
                          <div className="flex flex-col items-start gap-1">
                            <span className="text-xs text-muted-foreground">Sin vincular</span>
                            {d.estado !== "ANULADO" && puedeCrear && (
                              <Link
                                to="/importaciones/nueva"
                                search={{ impSiesaId: d.rowId }}
                                className="text-xs text-blue-600 underline"
                              >
                                Incluir en RicoSoft
                              </Link>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {docs && docs.length === 0 && !cargando && !mensaje && (
            <p className="text-sm text-muted-foreground">No hay documentos en este rango.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
