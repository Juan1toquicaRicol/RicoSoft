import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchAuth } from "@/lib/session";

interface OpcionCorreo {
  correo: string;
  etiqueta: string;
}

interface RespuestaCorreoSeguimiento {
  seleccionado: string | null;
  efectivo: string | null;
  opciones: OpcionCorreo[];
}

/** Valor interno del Select para "usar el correo del responsable" (no se envía al servidor). */
const POR_DEFECTO = "__responsable__";

/**
 * Elige en la orden el correo con el que "Consultar estado" busca la
 * documentación de tracking en los correos que la Bandeja ya vinculó a la
 * orden. Solo se ofrecen el correo del responsable y los buzones registrados.
 */
export function SelectorCorreoSeguimiento({
  ordenId,
  puedeEditar,
}: {
  ordenId: string;
  puedeEditar: boolean;
}) {
  const [datos, setDatos] = useState<RespuestaCorreoSeguimiento | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setDatos(
        (await fetchAuth(
          `/importaciones/${ordenId}/correo-seguimiento`,
        )) as RespuestaCorreoSeguimiento,
      );
    } catch {
      setDatos(null);
    }
  }, [ordenId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const cambiar = async (valor: string) => {
    setGuardando(true);
    try {
      const correo = valor === POR_DEFECTO ? null : valor;
      setDatos(
        (await fetchAuth(`/importaciones/${ordenId}/correo-seguimiento`, {
          method: "PUT",
          body: JSON.stringify({ correo }),
        })) as RespuestaCorreoSeguimiento,
      );
      toast.success("Correo de seguimiento actualizado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el correo.");
    } finally {
      setGuardando(false);
    }
  };

  if (!datos) return null;

  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Correo de seguimiento
      </p>
      <div className="mt-0.5">
        <Select
          value={datos.seleccionado ?? POR_DEFECTO}
          onValueChange={(v) => void cambiar(v)}
          disabled={!puedeEditar || guardando}
        >
          <SelectTrigger className="h-7 w-64 border-slate-300 bg-white text-xs">
            <SelectValue placeholder="Selecciona..." />
          </SelectTrigger>
          <SelectContent className="max-h-64 border-slate-200 bg-white">
            <SelectItem value={POR_DEFECTO} className="text-xs">
              {datos.opciones[0]?.etiqueta.startsWith("Responsable")
                ? `Usar el del responsable (${datos.opciones[0].correo})`
                : "Sin correo (el responsable no tiene)"}
            </SelectItem>
            {datos.opciones.map((o) => (
              <SelectItem key={o.correo} value={o.correo} className="text-xs">
                {o.correo} · {o.etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
