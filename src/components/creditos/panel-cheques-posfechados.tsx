import { useEffect, useState } from "react";
import { CheckCircle2, Download, FileText, Loader2, Plus, Trash2, XCircle } from "lucide-react";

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
  const completo =
    cliente !== null &&
    totalFacturas > 0 &&
    diferencia === 0 &&
    cheques.every((c) => c.banco && c.numero && c.cuenta && c.valor && c.fechaConsignacion);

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
      <p className="text-xs text-slate-600">
        Genera el archivo para importar en Siesa. RicoSoft no registra nada en Siesa: el recibo
        entra <strong>en elaboración</strong> cuando lo importes, y allá lo revisas y apruebas.
      </p>

      <section className="panel rounded-lg border-slate-200 bg-white p-4">
        <h3 className="text-sm font-bold text-slate-900">1. Cliente</h3>
        {cliente ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              <strong>{cliente.nombre}</strong> · NIT {cliente.nit}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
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
          <div className="mt-2 space-y-2">
            <Input
              aria-label="Buscar cliente"
              placeholder="Escribe el nombre o NIT (mínimo 3 letras)"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="h-9 max-w-md text-xs"
            />
            {clientes.map((c) => (
              <button
                key={c.rowid}
                type="button"
                onClick={() => void elegirCliente(c)}
                className="flex w-full max-w-2xl justify-between gap-3 rounded border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50"
              >
                <span>
                  {c.nombre} · {c.nit}
                </span>
                <span className="whitespace-nowrap text-slate-600">
                  {c.facturas} fact. · {money(c.saldo)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {cliente && (
        <section className="panel rounded-lg border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900">2. Facturas que paga</h3>
          {!facturas ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Consultando Siesa…
            </p>
          ) : facturas.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">Este cliente no tiene facturas con saldo.</p>
          ) : (
            <div className="mt-2 max-h-80 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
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
                    return (
                      <TableRow key={f.rowid}>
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
                          {f.vence ? f.vence.slice(0, 10).split("-").reverse().join("/") : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs">{money(f.saldo)}</TableCell>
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
                              className="ml-auto h-8 w-40 text-right text-xs"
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
        </section>
      )}

      <section className="panel rounded-lg border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">3. Cheques</h3>
        {cheques.map((c, i) => (
          <div
            key={c.clave}
            className="grid items-end gap-2 md:grid-cols-[2fr_1fr_1.3fr_1fr_1fr_auto]"
          >
            <div>
              <Label htmlFor={`banco-${c.clave}`} className="text-xs">
                Banco
              </Label>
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
            </div>
            <div>
              <Label htmlFor={`numero-${c.clave}`} className="text-xs">
                Nº cheque
              </Label>
              <Input
                id={`numero-${c.clave}`}
                inputMode="numeric"
                maxLength={8}
                value={c.numero}
                onChange={(e) =>
                  cambiarCheque(c.clave, { numero: e.target.value.replace(/\D/g, "") })
                }
                className="h-9 text-xs"
              />
            </div>
            <div>
              <Label htmlFor={`cuenta-${c.clave}`} className="text-xs">
                Nº de cuenta
              </Label>
              <Input
                id={`cuenta-${c.clave}`}
                maxLength={25}
                value={c.cuenta}
                onChange={(e) => cambiarCheque(c.clave, { cuenta: e.target.value })}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <Label htmlFor={`valor-${c.clave}`} className="text-xs">
                Valor
              </Label>
              <Input
                id={`valor-${c.clave}`}
                type="number"
                min="0"
                step="0.01"
                value={c.valor}
                onChange={(e) => cambiarCheque(c.clave, { valor: e.target.value })}
                className="h-9 text-right text-xs"
              />
            </div>
            <div>
              <Label htmlFor={`consignar-${c.clave}`} className="text-xs">
                Consignar el
              </Label>
              <Input
                id={`consignar-${c.clave}`}
                type="date"
                min={fecha}
                value={c.fechaConsignacion}
                onChange={(e) => cambiarCheque(c.clave, { fechaConsignacion: e.target.value })}
                className="h-9 text-xs"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9"
              aria-label={`Quitar cheque ${i + 1}`}
              disabled={cheques.length === 1}
              onClick={() => setCheques((l) => l.filter((x) => x.clave !== c.clave))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-2 text-xs"
          onClick={() =>
            setCheques((l) => [...l, chequeVacio(Math.max(...l.map((c) => c.clave)) + 1)])
          }
        >
          <Plus className="h-3.5 w-3.5" /> Otro cheque
        </Button>
      </section>

      <section className="panel rounded-lg border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">4. Recibo</h3>
        <div className="grid gap-2 md:grid-cols-3">
          <div>
            <Label htmlFor="ch-fecha" className="text-xs">
              Fecha del recibo
            </Label>
            <Input
              id="ch-fecha"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <Label htmlFor="ch-caja" className="text-xs">
              Caja
            </Label>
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
          </div>
          <div>
            <Label htmlFor="ch-ref" className="text-xs">
              Referencia (opcional)
            </Label>
            <Input
              id="ch-ref"
              maxLength={20}
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
        </div>
        <div>
          <Label htmlFor="ch-notas" className="text-xs">
            Observaciones (opcional)
          </Label>
          <Input
            id="ch-notas"
            maxLength={255}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            className="h-9 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
          <p className="text-xs text-slate-700">
            Facturas <strong>{money(totalFacturas / 100)}</strong> · Cheques{" "}
            <strong>{money(totalCheques / 100)}</strong>
            {diferencia !== 0 && (
              <span className="ml-2 font-semibold text-estado-danger-fg">
                {diferencia > 0 ? "Sobran" : "Faltan"} {money(Math.abs(diferencia) / 100)} en
                cheques
              </span>
            )}
          </p>
          <Button
            type="button"
            size="sm"
            className="h-9 gap-2 text-xs"
            disabled={!completo || generando}
            onClick={() => void generar()}
          >
            {generando ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            Generar vista previa
          </Button>
        </div>
      </section>

      {error && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}

      {plano && (
        <section className="panel rounded-lg border-slate-200 bg-white p-4 space-y-3">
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
          <pre className="max-h-48 overflow-auto rounded bg-slate-900 p-3 text-xs text-slate-100">
            {plano.contenido}
          </pre>
        </section>
      )}
    </div>
  );
}
