import { useEffect, useState, type ReactNode } from "react";
import {
  Banknote,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Info,
  Loader2,
  Plus,
  Search,
  Trash2,
  UserRound,
  XCircle,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { money } from "@/lib/data";
import { hoyLocal } from "@/lib/hora-reloj";
import { fetchAuth } from "@/lib/session";

const BASE = "/siesa-planos/cheque-posfechado";

interface Cliente {
  rowid: number;
  nombre: string;
  nit: string;
  saldo: number;
  facturas: number;
}
interface Factura {
  rowid: number;
  tipoDocto: string;
  consecutivo: number;
  cuota: number;
  vence: string | null;
  saldo: number;
  vendedor: string | null;
}
interface Opciones {
  bancos: { id: string; nombre: string }[];
  cajas: { co: string; id: string; nombre: string }[];
}
interface ChequeFormulario {
  clave: number;
  banco: string;
  numero: string;
  cuenta: string;
  valor: string;
  fechaConsignacion: string;
}
interface Plano {
  nombreArchivo: string;
  contenido: string;
  lineas: { numero: number; descripcion: string; longitud: number; texto: string }[];
  total: number;
  cobrador: string;
  aplicaciones: { cheque: number; factura: string; cuota: number; valor: number }[];
}

const chequeVacio = (clave: number): ChequeFormulario => ({
  clave,
  banco: "",
  numero: "",
  cuenta: "",
  valor: "",
  fechaConsignacion: "",
});

const centavos = (v: string | number) => Math.round((Number(v) || 0) * 100);
const SELECT = "block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-xs";
const TH = "text-xs uppercase tracking-wider text-slate-600 font-bold";
const fechaCorta = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Bloque numerado del formulario; el número se vuelve un chulo cuando está completo. */
function Paso({
  numero,
  titulo,
  ayuda,
  listo,
  children,
}: {
  numero: number;
  titulo: string;
  ayuda: string;
  listo: boolean;
  children: ReactNode;
}) {
  return (
    <section className="panel overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
      <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
            listo ? "bg-estado-success-fg text-white" : "bg-blue-800 text-white"
          }`}
        >
          {listo ? <Check className="h-4 w-4" aria-label="Completo" /> : numero}
        </span>
        <div>
          <h3 className="text-sm font-bold text-slate-900">{titulo}</h3>
          <p className="text-xs text-slate-500">{ayuda}</p>
        </div>
      </header>
      <div className="space-y-3 p-4">{children}</div>
    </section>
  );
}

function Campo({
  id,
  etiqueta,
  ayuda,
  children,
}: {
  id: string;
  etiqueta: string;
  ayuda?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-semibold text-slate-700">
        {etiqueta}
      </Label>
      {children}
      {ayuda && <p className="text-[11px] leading-tight text-slate-500">{ayuda}</p>}
    </div>
  );
}

/**
 * Genera el archivo plano de cheques posfechados para importarlo a mano en Siesa.
 * RicoSoft solo lee Siesa: nada queda registrado hasta que Contabilidad importe
 * el archivo y apruebe el recibo.
 */
export function PanelChequesPosfechados() {
  const [opciones, setOpciones] = useState<Opciones | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [facturas, setFacturas] = useState<Factura[] | null>(null);
  /** Facturas marcadas: rowid → valor a aplicar. */
  const [aplicar, setAplicar] = useState<Record<number, string>>({});
  const [cheques, setCheques] = useState<ChequeFormulario[]>([chequeVacio(1)]);
  const [fecha, setFecha] = useState(hoyLocal());
  const [caja, setCaja] = useState("001|005");
  const [referencia, setReferencia] = useState("");
  const [notas, setNotas] = useState("");
  const [plano, setPlano] = useState<Plano | null>(null);
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState("");

  const mensaje = (e: unknown) => (e instanceof Error ? e.message : "Ocurrió un error.");

  useEffect(() => {
    fetchAuth(`${BASE}/opciones`)
      .then((r) => setOpciones(r as Opciones))
      .catch((e: unknown) => setError(mensaje(e)));
  }, []);

  useEffect(() => {
    if (cliente || busqueda.trim().length < 3) {
      setClientes([]);
      return;
    }
    let vigente = true;
    const espera = setTimeout(() => {
      fetchAuth(`${BASE}/clientes?q=${encodeURIComponent(busqueda.trim())}`)
        .then((r) => vigente && setClientes(r as Cliente[]))
        .catch((e: unknown) => vigente && setError(mensaje(e)));
    }, 400);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [busqueda, cliente]);

  // Cualquier cambio invalida la vista previa: lo descargado siempre es lo que se ve.
  useEffect(() => {
    setPlano(null);
    setError("");
  }, [cliente, aplicar, cheques, fecha, caja, referencia, notas]);

  const elegirCliente = async (c: Cliente) => {
    setCliente(c);
    setFacturas(null);
    setAplicar({});
    try {
      setFacturas((await fetchAuth(`${BASE}/clientes/${c.rowid}/facturas`)) as Factura[]);
    } catch (e) {
      setError(mensaje(e));
    }
  };

  const totalFacturas = Object.values(aplicar).reduce((s, v) => s + centavos(v), 0);
  const totalCheques = cheques.reduce((s, c) => s + centavos(c.valor), 0);
  const diferencia = totalCheques - totalFacturas;
  const chequesLlenos = cheques.every(
    (c) => c.banco && c.numero && c.cuenta && c.valor && c.fechaConsignacion,
  );
  const completo = cliente !== null && totalFacturas > 0 && diferencia === 0 && chequesLlenos;
  const falta = !cliente
    ? "Elige el cliente."
    : totalFacturas <= 0
      ? "Marca al menos una factura."
      : !chequesLlenos
        ? "Completa todos los datos de cada cheque."
        : diferencia !== 0
          ? "Los cheques deben sumar lo mismo que las facturas."
          : "";

  const cambiarCheque = (clave: number, cambio: Partial<ChequeFormulario>) =>
    setCheques((lista) => lista.map((c) => (c.clave === clave ? { ...c, ...cambio } : c)));

  const generar = async () => {
    const [co, idCaja] = caja.split("|");
    setGenerando(true);
    setError("");
    try {
      const resultado = await fetchAuth(BASE, {
        method: "POST",
        body: JSON.stringify({
          terceroRowId: cliente!.rowid,
          fecha,
          co,
          caja: idCaja,
          referencia: referencia || undefined,
          notas: notas || undefined,
          cheques: cheques.map(({ clave: _clave, valor, ...c }) => ({
            ...c,
            valor: Number(valor),
          })),
          facturas: Object.entries(aplicar).map(([rowid, valor]) => ({
            rowid: Number(rowid),
            valor: Number(valor),
          })),
        }),
      });
      setPlano(resultado as Plano);
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setGenerando(false);
    }
  };

  const descargar = () => {
    if (!plano) return;
    const url = URL.createObjectURL(new Blob([plano.contenido], { type: "text/plain" }));
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = plano.nombreArchivo;
    enlace.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-estado-info-border bg-estado-info-bg p-3 text-xs text-estado-info-fg">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Genera el archivo para importar en Siesa. RicoSoft no registra nada en Siesa: el recibo
          entra <strong>en elaboración</strong> cuando lo importes, y allá lo revisas y apruebas.
        </p>
      </div>

      <Paso numero={1} titulo="Cliente" ayuda="Quién entrega los cheques." listo={!!cliente}>
        {cliente ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <UserRound className="h-5 w-5" />
              </span>
              <div className="text-xs">
                <p className="text-sm font-bold text-slate-900">{cliente.nombre}</p>
                <p className="text-slate-500">
                  NIT {cliente.nit} · {cliente.facturas} facturas · debe {money(cliente.saldo)}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => {
                setCliente(null);
                setFacturas(null);
                setAplicar({});
              }}
            >
              Cambiar cliente
            </Button>
          </div>
        ) : (
          <div className="max-w-2xl space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                aria-label="Buscar cliente"
                placeholder="Escribe el nombre o NIT (mínimo 3 letras)"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="h-10 pl-9 text-xs"
              />
            </div>
            {clientes.map((c) => (
              <button
                key={c.rowid}
                type="button"
                onClick={() => void elegirCliente(c)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-xs transition-colors hover:border-slate-400 hover:bg-slate-50"
              >
                <span>
                  <span className="block font-semibold text-slate-900">{c.nombre}</span>
                  <span className="text-slate-500">NIT {c.nit}</span>
                </span>
                <span className="whitespace-nowrap text-right">
                  <span className="block font-semibold text-slate-900">{money(c.saldo)}</span>
                  <span className="text-slate-500">{c.facturas} fact.</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </Paso>

      {cliente && (
        <Paso
          numero={2}
          titulo="Facturas que paga"
          ayuda="Marca las facturas que cubren los cheques. Puedes cambiar el valor si es un abono."
          listo={totalFacturas > 0}
        >
          {!facturas ? (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Consultando Siesa…
            </p>
          ) : facturas.length === 0 ? (
            <p className="text-xs text-slate-500">Este cliente no tiene facturas con saldo.</p>
          ) : (
            <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50">
                    <TableHead className="w-10" />
                    <TableHead className={TH}>Factura</TableHead>
                    <TableHead className={TH}>Vence</TableHead>
                    <TableHead className={`${TH} text-right`}>Saldo</TableHead>
                    <TableHead className={`${TH} text-right`}>Valor a aplicar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {facturas.map((f) => {
                    const nombre = `${f.tipoDocto}-${f.consecutivo}${f.cuota ? ` cuota ${f.cuota}` : ""}`;
                    const marcada = aplicar[f.rowid] !== undefined;
                    const vencida = !!f.vence && f.vence.slice(0, 10) < hoyLocal();
                    return (
                      <TableRow key={f.rowid} className={marcada ? "bg-estado-info-bg" : undefined}>
                        <TableCell>
                          <Checkbox
                            aria-label={`Pagar ${nombre}`}
                            checked={marcada}
                            onCheckedChange={(v) =>
                              setAplicar((actual) => {
                                const nuevo = { ...actual };
                                if (v === true) nuevo[f.rowid] = String(f.saldo);
                                else delete nuevo[f.rowid];
                                return nuevo;
                              })
                            }
                          />
                        </TableCell>
                        <TableCell className="text-xs font-semibold">{nombre}</TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {f.vence ? fechaCorta(f.vence) : "—"}
                          {vencida && (
                            <span className="ml-2 rounded-full border border-estado-danger-border bg-estado-danger-bg px-2 py-0.5 text-[10px] font-semibold text-estado-danger-fg">
                              Vencida
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {money(f.saldo)}
                        </TableCell>
                        <TableCell className="text-right">
                          {marcada && (
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Valor a aplicar a ${nombre}`}
                              value={aplicar[f.rowid]}
                              onChange={(e) =>
                                setAplicar((a) => ({ ...a, [f.rowid]: e.target.value }))
                              }
                              className="ml-auto h-8 w-40 bg-white text-right text-xs"
                            />
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </Paso>
      )}

      <Paso
        numero={3}
        titulo="Datos de los cheques"
        ayuda="Copia lo que dice cada cheque que entregó el cliente. Si son varios, agrega uno por uno."
        listo={chequesLlenos}
      >
        {cheques.map((c, i) => (
          <div key={c.clave} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Banknote className="h-4 w-4 text-slate-500" /> Cheque {i + 1}
                {Number(c.valor) > 0 && (
                  <span className="font-semibold text-slate-500">· {money(Number(c.valor))}</span>
                )}
              </p>
              {cheques.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 text-xs text-slate-500 hover:text-estado-danger-fg"
                  aria-label={`Quitar cheque ${i + 1}`}
                  onClick={() => setCheques((l) => l.filter((x) => x.clave !== c.clave))}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Quitar
                </Button>
              )}
            </div>
            <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Campo
                id={`banco-${c.clave}`}
                etiqueta="Banco del cheque"
                ayuda="El banco cuyo nombre aparece en el cheque."
              >
                <select
                  id={`banco-${c.clave}`}
                  value={c.banco}
                  onChange={(e) => cambiarCheque(c.clave, { banco: e.target.value })}
                  className={SELECT}
                >
                  <option value="">Elegir…</option>
                  {opciones?.bancos.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo
                id={`numero-${c.clave}`}
                etiqueta="Número del cheque"
                ayuda="El consecutivo impreso en el cheque. Solo números, máximo 8."
              >
                <Input
                  id={`numero-${c.clave}`}
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="Ej. 0012345"
                  value={c.numero}
                  onChange={(e) =>
                    cambiarCheque(c.clave, { numero: e.target.value.replace(/\D/g, "") })
                  }
                  className="h-9 bg-white text-xs"
                />
              </Campo>
              <Campo
                id={`cuenta-${c.clave}`}
                etiqueta="Número de cuenta"
                ayuda="La cuenta bancaria del cliente de donde sale la plata. También va impresa."
              >
                <Input
                  id={`cuenta-${c.clave}`}
                  maxLength={25}
                  placeholder="Ej. 123456789012"
                  value={c.cuenta}
                  onChange={(e) => cambiarCheque(c.clave, { cuenta: e.target.value })}
                  className="h-9 bg-white text-xs"
                />
              </Campo>
              <Campo id={`valor-${c.clave}`} etiqueta="Valor del cheque">
                <Input
                  id={`valor-${c.clave}`}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0"
                  value={c.valor}
                  onChange={(e) => cambiarCheque(c.clave, { valor: e.target.value })}
                  className="h-9 bg-white text-right text-xs"
                />
              </Campo>
              <Campo
                id={`consignar-${c.clave}`}
                etiqueta="Fecha para consignarlo"
                ayuda="El día en que se puede llevar al banco: la fecha futura escrita en el cheque."
              >
                <Input
                  id={`consignar-${c.clave}`}
                  type="date"
                  min={fecha}
                  value={c.fechaConsignacion}
                  onChange={(e) => cambiarCheque(c.clave, { fechaConsignacion: e.target.value })}
                  className="h-9 bg-white text-xs"
                />
              </Campo>
            </div>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 w-full gap-2 border-dashed text-xs"
          onClick={() =>
            setCheques((l) => [...l, chequeVacio(Math.max(...l.map((c) => c.clave)) + 1)])
          }
        >
          <Plus className="h-3.5 w-3.5" /> Agregar otro cheque
        </Button>
      </Paso>

      <Paso
        numero={4}
        titulo="Recibo de caja"
        ayuda="Datos del recibo que se va a crear en Siesa."
        listo={completo}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <Campo id="ch-fecha" etiqueta="Fecha del recibo">
            <Input
              id="ch-fecha"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="h-9 text-xs"
            />
          </Campo>
          <Campo id="ch-caja" etiqueta="Caja">
            <select
              id="ch-caja"
              value={caja}
              onChange={(e) => setCaja(e.target.value)}
              className={SELECT}
            >
              {opciones?.cajas.map((c) => (
                <option key={`${c.co}|${c.id}`} value={`${c.co}|${c.id}`}>
                  {c.id} · {c.nombre} (CO {c.co})
                </option>
              ))}
            </select>
          </Campo>
          <Campo id="ch-ref" etiqueta="Referencia (opcional)">
            <Input
              id="ch-ref"
              maxLength={20}
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              className="h-9 text-xs"
            />
          </Campo>
        </div>
        <Campo id="ch-notas" etiqueta="Observaciones (opcional)">
          <Input
            id="ch-notas"
            maxLength={255}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            className="h-9 text-xs"
          />
        </Campo>
      </Paso>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <dt className="text-xs text-slate-500">Total facturas</dt>
            <dd className="text-lg font-bold tabular-nums text-slate-900">
              {money(totalFacturas / 100)}
            </dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <dt className="text-xs text-slate-500">Total cheques</dt>
            <dd className="text-lg font-bold tabular-nums text-slate-900">
              {money(totalCheques / 100)}
            </dd>
          </div>
          <div
            className={`rounded-lg p-3 ${
              diferencia !== 0
                ? "bg-estado-danger-bg text-estado-danger-fg"
                : totalFacturas > 0
                  ? "bg-estado-success-bg text-estado-success-fg"
                  : "bg-slate-50 text-slate-500"
            }`}
          >
            <dt className="text-xs">
              {diferencia > 0
                ? "Sobra en cheques"
                : diferencia < 0
                  ? "Falta en cheques"
                  : "Diferencia"}
            </dt>
            <dd className="text-lg font-bold tabular-nums">{money(Math.abs(diferencia) / 100)}</dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">{falta || "Todo listo para generar el archivo."}</p>
          <Button
            type="button"
            className="h-10 gap-2 text-xs"
            disabled={!completo || generando}
            onClick={() => void generar()}
          >
            {generando ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            Generar vista previa
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}

      {plano && (
        <section className="panel space-y-3 rounded-xl border border-estado-success-border bg-white p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Vista previa</h3>
              <p className="text-xs text-slate-500">
                {plano.nombreArchivo} · total {money(plano.total)} · cobrador {plano.cobrador}
              </p>
            </div>
            <Button type="button" size="sm" className="h-9 gap-2 text-xs" onClick={descargar}>
              <Download className="h-3.5 w-3.5" /> Descargar .txt
            </Button>
          </div>

          <ul className="text-xs text-slate-700">
            {plano.aplicaciones.map((a, i) => (
              <li key={i}>
                Cheque {a.cheque} paga {money(a.valor)} de la factura {a.factura}
              </li>
            ))}
          </ul>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={TH}>Línea</TableHead>
                <TableHead className={TH}>Contenido</TableHead>
                <TableHead className={`${TH} text-right`}>Largo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plano.lineas.map((l) => (
                <TableRow key={l.numero}>
                  <TableCell className="text-xs">{l.numero}</TableCell>
                  <TableCell className="text-xs">{l.descripcion}</TableCell>
                  <TableCell className="text-right text-xs">
                    <span className="inline-flex items-center gap-1 text-estado-success-fg">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {l.longitud}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <pre className="max-h-48 overflow-auto rounded bg-blue-800 p-3 text-xs text-slate-100">
            {plano.contenido}
          </pre>
        </section>
      )}
    </div>
  );
}
