import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Check, PhoneCall, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCarteraSiesa, type ClienteCarteraSiesa } from "@/hooks/use-creditos";
import {
  CANALES_COBRO,
  RESULTADOS_COBRO,
  fechaCorta,
  porcentajeVencido,
  useAgendaCobro,
  useGestionesCliente,
  useTendenciaCartera,
  type CanalCobro,
  type GestionCobro,
  type ResultadoCobro,
} from "@/hooks/use-cobranza";
import { money } from "@/lib/data";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

const ETIQUETA_RESULTADO = Object.fromEntries(RESULTADOS_COBRO.map((r) => [r.valor, r.etiqueta]));

/** Línea de tendencia mínima (SVG propio: evita sumar una dependencia de gráficas). */
function GraficaTendencia({ puntos }: { puntos: { saldoTotal: number; vencido: number }[] }) {
  if (puntos.length < 2) {
    return (
      <p className="text-xs text-slate-500">
        La serie se construye con una foto diaria; hacen falta al menos 2 días para graficar.
      </p>
    );
  }
  const max = Math.max(...puntos.map((p) => p.saldoTotal), 1);
  const ruta = (clave: "saldoTotal" | "vencido") =>
    puntos
      .map((p, i) => `${(i / (puntos.length - 1)) * 300},${58 - (p[clave] / max) * 54}`)
      .join(" ");
  return (
    <svg viewBox="0 0 300 60" className="h-24 w-full" role="img" aria-label="Tendencia de cartera">
      <polyline points={ruta("saldoTotal")} fill="none" stroke="#0f172a" strokeWidth="1.5" />
      <polyline points={ruta("vencido")} fill="none" stroke="#2563eb" strokeWidth="1.5" />
    </svg>
  );
}

function TarjetaTendencia() {
  const { puntos, loading, error } = useTendenciaCartera(90);
  const ultimo = puntos[puntos.length - 1];
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">Evolución de la cartera (90 días)</h3>
      {loading ? (
        <BloqueCargando className="mt-2" etiqueta="Cargando…" />
      ) : error ? (
        <p className="mt-2 text-xs text-estado-danger-fg">{error}</p>
      ) : (
        <>
          {ultimo && (
            <p className="mt-1 text-xs text-slate-600">
              Último corte {ultimo.fecha}: {money(ultimo.saldoTotal)} en total,{" "}
              {money(ultimo.vencido)} vencido (
              {porcentajeVencido(ultimo.saldoTotal, ultimo.vencido)}
              %).
            </p>
          )}
          <GraficaTendencia puntos={puntos} />
          <p className="text-xs text-slate-500">Negro: saldo total · Azul: vencido</p>
        </>
      )}
    </section>
  );
}

function FilaGestion({ g, children }: { g: GestionCobro; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-sm last:border-0">
      <div>
        <p className="font-medium">{g.clienteNombre}</p>
        <p className="text-xs text-slate-500">
          {g.promesaEstado === "PENDIENTE" && g.montoPrometido != null
            ? `Promete ${money(g.montoPrometido)} para el ${fechaCorta(g.fechaPromesa)}`
            : `Próxima acción: ${fechaCorta(g.proximaAccionFecha)}`}
          {" · "}
          {g.canal} ({ETIQUETA_RESULTADO[g.resultado] ?? g.resultado}) por {g.usuario}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {g.promesaVencida && (
          <span className="flex items-center gap-1 text-xs font-medium text-estado-danger-fg">
            <AlertTriangle className="h-3.5 w-3.5" /> Vencida
          </span>
        )}
        {children}
      </div>
    </li>
  );
}

function TarjetaAgenda() {
  const { user } = useSession();
  const puedeGestionar = hasPermission(user, PERMISOS_SISTEMA.CREDITOS_GESTIONAR);
  const { promesas, proximasAcciones, loading, error, resolverPromesa } = useAgendaCobro();

  const resolver = async (id: string, estado: "CUMPLIDA" | "INCUMPLIDA") => {
    try {
      await resolverPromesa(id, estado);
      toast.success(
        estado === "CUMPLIDA"
          ? "Promesa marcada como cumplida."
          : "Promesa marcada como incumplida.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar la promesa.");
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <CalendarClock className="h-4 w-4" /> Agenda de cobro
      </h3>
      {loading ? (
        <BloqueCargando className="mt-2" etiqueta="Cargando…" />
      ) : error ? (
        <p className="mt-2 text-xs text-estado-danger-fg">{error}</p>
      ) : (
        <div className="mt-2 grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Promesas pendientes ({promesas.length})
            </p>
            {promesas.length === 0 ? (
              <p className="py-2 text-xs text-slate-500">Sin promesas pendientes.</p>
            ) : (
              <ul>
                {promesas.map((g) => (
                  <FilaGestion key={g.id} g={g}>
                    {puedeGestionar && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => resolver(g.id, "CUMPLIDA")}
                          aria-label="Marcar cumplida"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => resolver(g.id, "INCUMPLIDA")}
                          aria-label="Marcar incumplida"
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </FilaGestion>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Acciones para hoy o vencidas ({proximasAcciones.length})
            </p>
            {proximasAcciones.length === 0 ? (
              <p className="py-2 text-xs text-slate-500">Nada pendiente por hacer.</p>
            ) : (
              <ul>
                {proximasAcciones.map((g) => (
                  <FilaGestion key={g.id} g={g} />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function DialogoGestion({
  cliente,
  onClose,
}: {
  cliente: ClienteCarteraSiesa & { clienteRowId: number };
  onClose: () => void;
}) {
  const { gestiones, loading, registrar } = useGestionesCliente(cliente.clienteRowId);
  const [canal, setCanal] = useState<CanalCobro>("Llamada");
  const [resultado, setResultado] = useState<ResultadoCobro>("Contactado");
  const [comentario, setComentario] = useState("");
  const [monto, setMonto] = useState("");
  const [fechaPromesa, setFechaPromesa] = useState("");
  const [proxima, setProxima] = useState("");
  const [guardando, setGuardando] = useState(false);
  const esPromesa = resultado === "PromesaPago";

  const guardar = async () => {
    setGuardando(true);
    try {
      await registrar({
        clienteNombre: cliente.cliente,
        canal,
        resultado,
        comentario: comentario.trim() || undefined,
        montoPrometido: esPromesa ? Number(monto) : undefined,
        fechaPromesa: esPromesa ? fechaPromesa : undefined,
        proximaAccionFecha: proxima || undefined,
      });
      toast.success("Gestión de cobro registrada.");
      setComentario("");
      setMonto("");
      setFechaPromesa("");
      setProxima("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar la gestión.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{cliente.cliente}</DialogTitle>
          <p className="text-xs text-slate-500">
            Saldo {money(cliente.saldo)} · vencido {money(cliente.vencido)} · mora{" "}
            {cliente.diasMora} días
          </p>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs">
            Canal
            <Select value={canal} onValueChange={(v) => setCanal(v as CanalCobro)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CANALES_COBRO.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="text-xs">
            Resultado
            <Select value={resultado} onValueChange={(v) => setResultado(v as ResultadoCobro)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESULTADOS_COBRO.map((r) => (
                  <SelectItem key={r.valor} value={r.valor}>
                    {r.etiqueta}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          {esPromesa && (
            <>
              <label className="text-xs">
                Monto prometido
                <Input
                  type="number"
                  min="0"
                  value={monto}
                  onChange={(e) => setMonto(e.target.value)}
                />
              </label>
              <label className="text-xs">
                Fecha prometida
                <Input
                  type="date"
                  value={fechaPromesa}
                  onChange={(e) => setFechaPromesa(e.target.value)}
                />
              </label>
            </>
          )}
          <label className="col-span-2 text-xs">
            Próxima acción (fecha, opcional)
            <Input type="date" value={proxima} onChange={(e) => setProxima(e.target.value)} />
          </label>
          <label className="col-span-2 text-xs">
            Comentario
            <Textarea rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} />
          </label>
        </div>
        <DialogFooter>
          <Button
            onClick={guardar}
            disabled={guardando || (esPromesa && (!monto || !fechaPromesa))}
          >
            {guardando ? "Guardando…" : "Registrar gestión"}
          </Button>
        </DialogFooter>

        <div>
          <p className="text-xs font-medium uppercase text-slate-500">Historial de gestión</p>
          {loading ? (
            <BloqueCargando className="py-2" etiqueta="Cargando…" />
          ) : gestiones.length === 0 ? (
            <p className="py-2 text-xs text-slate-500">Aún no hay gestiones para este cliente.</p>
          ) : (
            <ul>
              {gestiones.map((g) => (
                <li key={g.id} className="border-b border-slate-100 py-2 text-xs last:border-0">
                  <p>
                    <span className="font-medium">{g.canal}</span> ·{" "}
                    {ETIQUETA_RESULTADO[g.resultado] ?? g.resultado}
                    {g.promesaEstado ? ` · promesa ${g.promesaEstado.toLowerCase()}` : ""} ·{" "}
                    {fechaCorta(g.createdAt)} · {g.usuario}
                  </p>
                  {g.comentario && <p className="text-slate-600">{g.comentario}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BuscadorCliente() {
  const { user } = useSession();
  const puedeGestionar = hasPermission(user, PERMISOS_SISTEMA.CREDITOS_GESTIONAR);
  const { items, loading, refresh } = useCarteraSiesa();
  const [texto, setTexto] = useState("");
  const [seleccionado, setSeleccionado] = useState<
    (ClienteCarteraSiesa & { clienteRowId: number }) | null
  >(null);

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <PhoneCall className="h-4 w-4" /> Registrar gestión de cobro
      </h3>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void refresh({ search: texto.trim() || undefined, estado: "Vencido" });
        }}
      >
        <Input
          placeholder="Buscar cliente con cartera vencida"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <Button type="submit" variant="outline">
          <Search className="h-4 w-4" />
        </Button>
      </form>
      {loading ? (
        <p className="mt-2 text-xs text-slate-500">Buscando…</p>
      ) : (
        <ul className="mt-2">
          {items.slice(0, 15).map((c) => (
            <li
              key={`${c.clienteRowId}-${c.cliente}`}
              className="flex items-center justify-between border-b border-slate-100 py-2 text-sm last:border-0"
            >
              <div>
                <p className="font-medium">{c.cliente}</p>
                <p className="text-xs text-slate-500">
                  Vencido {money(c.vencido)} · mora {c.diasMora} días
                </p>
              </div>
              {puedeGestionar && c.clienteRowId != null && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSeleccionado({ ...c, clienteRowId: c.clienteRowId as number })}
                >
                  Gestionar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {seleccionado && (
        <DialogoGestion cliente={seleccionado} onClose={() => setSeleccionado(null)} />
      )}
    </section>
  );
}

export function PanelCobranza() {
  return (
    <div className="grid gap-4">
      <TarjetaAgenda />
      <TarjetaTendencia />
      <BuscadorCliente />
    </div>
  );
}
