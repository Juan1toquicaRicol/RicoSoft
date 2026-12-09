import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { fetchAuth } from "@/lib/session";
import type { ItemBusquedaSiesa, ItemOrdenCompraIntl } from "@/hooks/use-importaciones";

export function VincularItemSiesa({
  item,
  onGuardado,
}: {
  item: ItemOrdenCompraIntl;
  onGuardado: () => Promise<void>;
}) {
  const [consulta, setConsulta] = useState(item.referencia || item.descripcion);
  const [opciones, setOpciones] = useState<ItemBusquedaSiesa[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");

  async function buscar() {
    setOcupado(true);
    setOpciones([]);
    setMensaje("");
    try {
      const respuesta = await fetchAuth(
        `/importaciones/items-siesa/buscar?search=${encodeURIComponent(consulta.trim())}`,
      );
      const compatibles =
        (respuesta.items as ItemBusquedaSiesa[] | undefined)?.filter(
          (opcion) => opcion.unidadMedida?.toUpperCase() === item.unidadMedida?.toUpperCase(),
        ) ?? [];
      setOpciones(compatibles);
      if (!compatibles.length)
        setMensaje(respuesta.motivo || "No hay coincidencias con la unidad de esta línea.");
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudieron buscar ítems en Siesa.");
    } finally {
      setOcupado(false);
    }
  }

  async function vincular(itemRowId: number) {
    setOcupado(true);
    setMensaje("");
    try {
      await fetchAuth(`/importaciones/items/${item.id}/vinculo-siesa`, {
        method: "PUT",
        body: JSON.stringify({ itemRowId }),
      });
      await onGuardado();
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo vincular el ítem.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <details className="mt-1 space-y-2">
      <summary className="cursor-pointer text-xs text-slate-700">Vincular ítem de Siesa</summary>
      <div className="flex min-w-48 items-center gap-2">
        <Input
          value={consulta}
          aria-label="Buscar referencia o descripción en Siesa"
          onChange={(event) => {
            setConsulta(event.target.value);
            setOpciones([]);
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={ocupado || consulta.trim().length < 2}
          onClick={buscar}
        >
          Buscar
        </Button>
      </div>
      {opciones.map((opcion) => (
        <Button
          key={opcion.itemRowId}
          type="button"
          size="sm"
          variant="outline"
          className="block h-auto w-full whitespace-normal text-left"
          disabled={ocupado}
          onClick={() => vincular(opcion.itemRowId)}
        >
          {opcion.referencia} {opcion.descripcion} · {opcion.unidadMedida}
        </Button>
      ))}
      {mensaje && (
        <p role="status" className="text-xs">
          {mensaje}
        </p>
      )}
    </details>
  );
}
