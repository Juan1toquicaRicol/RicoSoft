import { useState } from "react";
import { toast } from "sonner";
import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type ActualizarExpedienteInput,
  type LoteImportacion,
  type TipoDocumentoExpediente,
} from "@/hooks/use-importaciones";
import { confirmar } from "@/components/ui/confirmar";

const TIPOS_DOCUMENTO_EXPEDIENTE: { tipo: TipoDocumentoExpediente; etiqueta: string }[] = [
  { tipo: "dim", etiqueta: "DIM" },
  { tipo: "factura-comercial", etiqueta: "Factura comercial" },
  { tipo: "certificado-origen", etiqueta: "Certificado de origen" },
];

const DOC_KEY: Record<TipoDocumentoExpediente, "dim" | "facturaComercial" | "certificadoOrigen"> = {
  dim: "dim",
  "factura-comercial": "facturaComercial",
  "certificado-origen": "certificadoOrigen",
};

interface DocumentoExpedienteSlotProps {
  loteId: string;
  tipo: TipoDocumentoExpediente;
  etiqueta: string;
  archivo: { nombre: string; mime: string | null; tamano: number | null } | null;
  canManage: boolean;
  onEliminar: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<void>;
  onDescargar: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<Blob>;
}

function DocumentoExpedienteSlot({
  loteId,
  tipo,
  etiqueta,
  archivo,
  canManage,
  onEliminar,
  onDescargar,
}: DocumentoExpedienteSlotProps) {
  const handleVer = async () => {
    try {
      const blob = await onDescargar(loteId, tipo);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el documento.");
    }
  };

  const handleEliminar = async () => {
    if (
      !(await confirmar({
        titulo: `¿Eliminar el documento "${etiqueta}"?`,
        accion: "Eliminar documento",
        destructiva: true,
      }))
    )
      return;
    try {
      await onEliminar(loteId, tipo);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar el documento.");
    }
  };

  return (
    <div className="rounded-md border border-slate-200 p-2.5">
      <p className="text-xs uppercase font-bold text-slate-500">{etiqueta}</p>
      {archivo ? (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-slate-700">{archivo.nombre}</p>
          <div className="flex shrink-0 gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={handleVer}
            >
              Ver
            </Button>
            {canManage && (
              <Button
                type="button"
                size="xs"
                variant="destructive"
                className="h-6 px-2 text-xs"
                onClick={handleEliminar}
              >
                Eliminar
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-slate-500">Sin adjuntar</p>
      )}
    </div>
  );
}

interface ExpedienteAduaneroPanelProps {
  lote: LoteImportacion;
  canManage: boolean;
  onActualizar: (loteId: string, data: ActualizarExpedienteInput) => Promise<void>;
  onEliminarDocumento: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<void>;
  onDescargarDocumento: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<Blob>;
}

export function ExpedienteAduaneroPanel({
  lote,
  canManage,
  onActualizar,
  onEliminarDocumento,
  onDescargarDocumento,
}: ExpedienteAduaneroPanelProps) {
  const expediente = lote.expediente;
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState<ActualizarExpedienteInput>({
    numeroDIM: expediente?.numeroDIM ?? "",
    fechaDIM: expediente?.fechaDIM ? expediente.fechaDIM.slice(0, 10) : "",
    certificadoOrigenTlc: expediente?.certificadoOrigenTlc ?? "",
    fechaLevante: expediente?.fechaLevante ? expediente.fechaLevante.slice(0, 10) : "",
    estado: expediente?.estado ?? "En trámite",
  });
  const [guardando, setGuardando] = useState(false);

  const handleEditar = () => {
    setForm({
      numeroDIM: expediente?.numeroDIM ?? "",
      fechaDIM: expediente?.fechaDIM ? expediente.fechaDIM.slice(0, 10) : "",
      certificadoOrigenTlc: expediente?.certificadoOrigenTlc ?? "",
      fechaLevante: expediente?.fechaLevante ? expediente.fechaLevante.slice(0, 10) : "",
      estado: expediente?.estado ?? "En trámite",
    });
    setEditando(true);
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      await onActualizar(lote.id, form);
      toast.success("Expediente aduanero actualizado.");
      setEditando(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al actualizar el expediente.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
          Expediente aduanero
        </h4>
        <div className="flex items-center gap-2">
          {expediente && <EstadoBadge estado={expediente.estado} />}
          {canManage && !editando && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={handleEditar}
            >
              Editar
            </Button>
          )}
        </div>
      </div>

      {editando ? (
        <form onSubmit={handleGuardar} className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Número DIM</Label>
              <Input
                value={form.numeroDIM ?? ""}
                onChange={(e) => setForm({ ...form, numeroDIM: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Fecha DIM</Label>
              <Input
                type="date"
                value={form.fechaDIM ?? ""}
                onChange={(e) => setForm({ ...form, fechaDIM: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">
                Certificado de origen (TLC)
              </Label>
              <Input
                value={form.certificadoOrigenTlc ?? ""}
                onChange={(e) => setForm({ ...form, certificadoOrigenTlc: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Fecha de levante</Label>
              <Input
                type="date"
                value={form.fechaLevante ?? ""}
                onChange={(e) => setForm({ ...form, fechaLevante: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Estado</Label>
            <Select
              value={form.estado ?? "En trámite"}
              onValueChange={(val) => setForm({ ...form, estado: val })}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="En trámite" className="text-xs">
                  En trámite
                </SelectItem>
                <SelectItem value="Levantado" className="text-xs">
                  Levantado
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setEditando(false)}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button type="submit" size="xs" className="h-7 text-xs" disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
      ) : (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <div>
            <dt className="text-slate-500">Número DIM</dt>
            <dd className="font-medium text-slate-800">{expediente?.numeroDIM || "—"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Fecha DIM</dt>
            <dd className="font-medium text-slate-800">
              {expediente?.fechaDIM
                ? new Date(expediente.fechaDIM).toLocaleDateString("es-CO")
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Certificado origen (TLC)</dt>
            <dd className="font-medium text-slate-800">
              {expediente?.certificadoOrigenTlc || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Fecha de levante</dt>
            <dd className="font-medium text-slate-800">
              {expediente?.fechaLevante
                ? new Date(expediente.fechaLevante).toLocaleDateString("es-CO")
                : "—"}
            </dd>
          </div>
        </dl>
      )}

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {TIPOS_DOCUMENTO_EXPEDIENTE.map(({ tipo, etiqueta }) => (
          <DocumentoExpedienteSlot
            key={tipo}
            loteId={lote.id}
            tipo={tipo}
            etiqueta={etiqueta}
            archivo={expediente?.documentos[DOC_KEY[tipo]] ?? null}
            canManage={canManage}
            onEliminar={onEliminarDocumento}
            onDescargar={onDescargarDocumento}
          />
        ))}
      </div>
    </div>
  );
}
