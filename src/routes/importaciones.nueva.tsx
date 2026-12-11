import {
  itemVacio,
  MONEDAS,
  type ItemFormulario,
  hoyISO,
  type FormularioOrden,
  type SugerenciaImp,
  type PrellenadoImp,
} from "@/components/importaciones/nueva-orden/formulario";
import { fetchAuth, hasPermission } from "@/lib/session";
import { useCorreoBandeja, type CorreoBandejaDetalle } from "@/hooks/use-importaciones-bandeja";
import { useSession } from "@/lib/session-context";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Ship } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { fechaRequeridaAnteriorAOrden } from "@/components/importaciones/validacion-fechas-orden";
import { EtapasOrdenNav } from "@/components/importaciones/etapas-orden";
import {
  atributosErrorCampo,
  debeMostrarErroresEtapa,
  ETAPAS_ORDEN,
  ID_ALERTA_ERRORES_ETAPA,
  marcarAlNavegarPorIndicador,
  primerErrorConFoco,
  marcarEtapasMostradas,
  type EtapasMostradas,
  ULTIMA_ETAPA,
  type NumeroEtapa,
} from "@/components/importaciones/etapas-orden-config";
import {
  useImportaciones,
  obtenerTrmOficial,
  useResponsablesImportacion,
  useConsecutivoImportaciones,
  type TrmOficial,
} from "@/hooks/use-importaciones";
import { useProveedorBusqueda } from "@/hooks/use-proveedores";
import { useCatalogo } from "@/hooks/use-catalogos";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { BloqueCargando } from "@/components/ui/bloque-cargando";
import { verificarOrden } from "@/components/importaciones/nueva-orden/verificar-orden";
import { SeccionProveedor } from "@/components/importaciones/nueva-orden/seccion-proveedor";
import { SeccionCondiciones } from "@/components/importaciones/nueva-orden/seccion-condiciones";
import { EtapaItems } from "@/components/importaciones/nueva-orden/etapa-items";
import { EtapaLogistica } from "@/components/importaciones/nueva-orden/etapa-logistica";
import { EtapaRevision } from "@/components/importaciones/nueva-orden/etapa-revision";
import { ResumenLateral } from "@/components/importaciones/nueva-orden/resumen-lateral";
import { DialogoVerificacion } from "@/components/importaciones/nueva-orden/dialogo-verificacion";

export const Route = createFileRoute("/importaciones/nueva")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { correoOrigenId?: string; impSiesaId?: number } => {
    const out: { correoOrigenId?: string; impSiesaId?: number } = {};
    if (typeof search.correoOrigenId === "string") out.correoOrigenId = search.correoOrigenId;
    const imp = Number(search.impSiesaId);
    if (Number.isInteger(imp) && imp > 0) out.impSiesaId = imp;
    return out;
  },
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.IMPORTACIONES_CREAR),
  head: () => ({
    meta: [
      { title: "Nueva Orden de Compra Internacional | RicoSoft" },
      {
        name: "description",
        content: "Registrar una nueva orden de compra internacional.",
      },
    ],
  }),
  component: EntradaNuevaOrden,
});

// Umbral a partir del cual se avisa que la tasa pactada se aleja de la
// oficial del día — no bloquea el guardado, solo informa (la tasa pactada
// es una decisión comercial del proveedor, no un dato que deba coincidir).
const UMBRAL_ALERTA_TRM = 0.02;

/** Lugar del Incoterm: destino en términos C/D (CFR, CIF…), origen en E/F (FOB, EXW…). */
function lugarPactadoSugerido(s: SugerenciaImp): string | null {
  const t = (s.incoterm ?? "").toUpperCase();
  if (["CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"].includes(t)) return s.destino;
  if (["EXW", "FCA", "FAS", "FOB"].includes(t)) return s.origen;
  return null;
}

function EntradaNuevaOrden() {
  const { correoOrigenId, impSiesaId } = Route.useSearch();
  const { user, loading } = useSession();
  if (!correoOrigenId && impSiesaId) return <NuevaOrdenDesdeImpSiesa rowId={impSiesaId} />;
  if (!correoOrigenId) return <NuevaOrdenIntlPage />;
  if (loading)
    return (
      <AppShell title="Nueva orden desde correo">
        <BloqueCargando etiqueta="Cargando sesión…" />
      </AppShell>
    );
  if (
    !hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER) ||
    !hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_RESOLVER)
  ) {
    return (
      <AppShell title="Nueva orden desde correo">
        <p role="alert">Tu cuenta no tiene acceso para consultar y vincular el correo.</p>
        <Link to="/importaciones">Volver a Importaciones</Link>
      </AppShell>
    );
  }
  return <NuevaOrdenDesdeCorreo key={correoOrigenId + "/" + user?.tenantId} id={correoOrigenId} />;
}

/** Carga el IMP de Siesa (solo lectura) y prellena el formulario normal de nueva orden. */
function NuevaOrdenDesdeImpSiesa({ rowId }: { rowId: number }) {
  const [prellenado, setPrellenado] = useState<PrellenadoImp | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let activo = true;
    fetchAuth(`/importaciones/siesa/documentos/${rowId}`)
      .then((r) => {
        if (!activo) return;
        if (r.vinculo) {
          setError(`Este IMP ya está vinculado a la orden ${r.vinculo.numeroOrden}.`);
          return;
        }
        const sug = (r.sugerencia ?? null) as SugerenciaImp | null;
        const porMovto = new Map((sug?.lineas ?? []).map((l) => [l.movtoRowId, l]));
        const porItem = new Map<number, ItemFormulario>();
        for (const l of r.documento.lineas as {
          movtoRowId: number;
          itemRowId: number;
          referencia: string | null;
          descripcion: string | null;
          cantidadImportada: number;
        }[]) {
          const previo = porItem.get(l.itemRowId);
          if (previo) {
            previo.cantidad = Number(previo.cantidad) + l.cantidadImportada;
            continue;
          }
          const extra = porMovto.get(l.movtoRowId);
          porItem.set(l.itemRowId, {
            ...itemVacio,
            descripcion: l.descripcion ?? "",
            referencia: l.referencia ?? "",
            itemRowId: l.itemRowId,
            unidadMedida: extra?.unidad?.toUpperCase() ?? "",
            cantidad: l.cantidadImportada,
            valorUnitarioFob: extra?.precioUnitario ?? 0,
            subpartidaArancelariaId: extra?.subpartidaArancelariaId ?? null,
            _origen: "siesa",
          });
        }
        setPrellenado({
          numero: r.documento.numero,
          referenciaImportacion: r.documento.referenciaImportacion,
          fechaArribo: r.documento.fechaArribo,
          sugerencia: sug,
          items: [...porItem.values()],
        });
      })
      .catch((e: unknown) => {
        if (activo) setError(e instanceof Error ? e.message : "No se pudo consultar Siesa.");
      });
    return () => {
      activo = false;
    };
  }, [rowId]);

  if (error)
    return (
      <AppShell title="Nueva orden desde Siesa">
        <p role="alert">{error}</p>
        <Link to="/importaciones">Volver a Importaciones</Link>
      </AppShell>
    );
  if (!prellenado)
    return (
      <AppShell title="Nueva orden desde Siesa">
        <p>Consultando el documento IMP en Siesa…</p>
      </AppShell>
    );
  return <NuevaOrdenIntlPage origenImp={prellenado} />;
}

function NuevaOrdenDesdeCorreo({ id }: { id: string }) {
  const { correo, loading, error } = useCorreoBandeja(id);
  if (loading)
    return (
      <AppShell title="Nueva orden desde correo">
        <BloqueCargando etiqueta="Cargando correo…" />
      </AppShell>
    );
  if (
    !correo?.proveedor ||
    correo.ordenCompra ||
    correo.estadoProcesamiento !== "REQUIERE_REVISION"
  ) {
    return (
      <AppShell title="Nueva orden desde correo">
        <p role="alert">
          {error || "El correo debe estar en revisión y tener un proveedor confirmado."}
        </p>
        <Link to="/importaciones/bandeja">Volver a la Bandeja</Link>
      </AppShell>
    );
  }
  return <NuevaOrdenIntlPage origenCorreo={correo} />;
}

function sugerenciaCampo(correo: CorreoBandejaDetalle | undefined, campo: string) {
  const valores = new Set(
    correo?.adjuntos
      .flatMap((a) => a.extracciones)
      .filter((e) => e.campo === campo)
      .map((e) => e.valorExtraido.trim())
      .filter(Boolean),
  );
  return valores.size === 1 ? [...valores][0] : undefined;
}

function NuevaOrdenIntlPage({
  origenCorreo,
  origenImp,
}: {
  origenCorreo?: CorreoBandejaDetalle;
  origenImp?: PrellenadoImp;
}) {
  const navigate = useNavigate();
  const { addOrden } = useImportaciones();
  const {
    opciones: proveedorOpciones,
    loading: buscandoProveedores,
    buscar: buscarProveedores,
  } = useProveedorBusqueda();
  const { opciones: responsableOpciones, loading: cargandoResponsables } =
    useResponsablesImportacion();
  // Número ESTIMADO (no editable): el servidor lo asigna al guardar.
  const { data: consecutivo, loading: cargandoConsecutivo } = useConsecutivoImportaciones();
  const numeroEstimado = consecutivo?.codigoSiguiente ?? "";
  const {
    data: incoterms,
    isLoading: cargandoIncoterms,
    error: errorIncoterms,
  } = useCatalogo("INCOTERM");
  const {
    data: paises,
    isLoading: cargandoPaises,
    error: errorPaises,
  } = useCatalogo("PAIS_ORIGEN");
  const {
    data: formasPago,
    isLoading: cargandoFormasPago,
    error: errorFormasPago,
  } = useCatalogo("FORMA_PAGO");
  const {
    data: unidadesMedida,
    isLoading: cargandoUnidadesMedida,
    error: errorUnidadesMedida,
  } = useCatalogo("UNIDAD_MEDIDA");

  const [guardando, setGuardando] = useState(false);
  // Explícito: si no hay proveedor catalogado, se debe marcar a propósito
  // "No catalogado / proveedor externo" para habilitar el nombre libre — no
  // es simplemente "dejar el selector vacío", así se evita el caso de una
  // orden a medio llenar donde no quedó claro si el proveedor es nuevo o
  // simplemente no se buscó todavía.
  const sugImp = origenImp?.sugerencia ?? null;
  const [proveedorNoCatalogado, setProveedorNoCatalogado] = useState(
    !!sugImp?.proveedor && !sugImp.proveedor.id,
  );
  const [form, setForm] = useState<FormularioOrden>({
    fechaOrden: sugImp?.fechaOrden ?? hoyISO(),
    incoterm: sugImp?.incoterm ?? sugerenciaCampo(origenCorreo, "incoterm") ?? "FOB",
    lugarPactado: sugImp ? (lugarPactadoSugerido(sugImp) ?? "") : "",
    proveedorId: origenCorreo?.proveedor?.id ?? sugImp?.proveedor?.id ?? "",
    proveedorExtranjero: !sugImp?.proveedor?.id ? (sugImp?.proveedor?.nombre ?? "") : "",
    proveedorNombreCatalogado: origenCorreo?.proveedor?.nombre ?? sugImp?.proveedor?.nombre ?? "",
    paisOrigen: sugImp?.paisOrigen ?? sugerenciaCampo(origenCorreo, "paisOrigen") ?? "",
    moneda:
      (sugImp?.moneda && MONEDAS.includes(sugImp.moneda) ? sugImp.moneda : null) ??
      sugerenciaCampo(origenCorreo, "moneda") ??
      "USD",
    trmPactada: sugImp?.tasaLocal && sugImp.tasaLocal > 0 ? sugImp.tasaLocal : 4000,
    tasaCambioFecha: sugImp?.fechaOrden ?? hoyISO(),
    tasaCambioFuente: sugImp?.tasaLocal ? "Pactada" : "",
    formaPago: "",
    condicionPago: sugImp?.condicionPago
      ? `Condición de pago en Siesa: ${sugImp.condicionPago}`
      : "",
    detallePago: "",
    fechaRequeridaLlegada: "",
    responsableId: "",
    observaciones: origenImp
      ? [
          `Creada desde el documento ${origenImp.numero} de Siesa${origenImp.referenciaImportacion ? ` (ref. ${origenImp.referenciaImportacion})` : ""}.`,
          sugImp?.notas?.trim(),
        ]
          .filter(Boolean)
          .join("\n")
      : "",
  });
  const [items, setItems] = useState<ItemFormulario[]>(
    origenImp?.items.length ? origenImp.items : [{ ...itemVacio }],
  );
  // Etapas cuyos errores ya se mostraron (ver etapas-orden-config.ts). Gobierna
  // alerta, aria-invalid, aria-describedby y borde rojo de la etapa actual.
  const [etapasMostradas, setEtapasMostradas] = useState<EtapasMostradas>(new Set());
  const [trmOficial, setTrmOficial] = useState<TrmOficial | null>(null);
  const [cargandoTrm, setCargandoTrm] = useState(false);
  const [preflightAbierto, setPreflightAbierto] = useState(false);
  // Etapas visuales (solo navegación en el frontend; la orden se crea con una
  // única llamada al final, en "Revisar").
  const [etapa, setEtapa] = useState<NumeroEtapa>(1);
  const [maxAlcanzada, setMaxAlcanzada] = useState<NumeroEtapa>(1);
  const tituloEtapaRef = useRef<HTMLHeadingElement | null>(null);
  const primeraEtapaMontada = useRef(true);

  // Campo a enfocar cuando se navega a una etapa por un error concreto.
  const campoPendienteRef = useRef<string | null>(null);
  const enfocarCampoPendiente = () => {
    const id = campoPendienteRef.current;
    campoPendienteRef.current = null;
    if (id) document.getElementById(id)?.focus();
    return !!id;
  };

  // Gestión de foco al cambiar de etapa: el foco pasa al campo con el problema
  // (si se llegó por un error) o, si no, al título de la etapa.
  useEffect(() => {
    if (primeraEtapaMontada.current) {
      primeraEtapaMontada.current = false;
      return;
    }
    const id = campoPendienteRef.current;
    if (id && document.getElementById(id)) {
      enfocarCampoPendiente();
      return;
    }
    campoPendienteRef.current = null;
    tituloEtapaRef.current?.focus();
  }, [etapa]);

  const proveedorCatalogado = !!form.proveedorId && !proveedorNoCatalogado;
  const nombreProveedorEfectivo = proveedorCatalogado
    ? form.proveedorNombreCatalogado
    : form.proveedorExtranjero;

  const fobTotal = items.reduce(
    (acc, it) => acc + Number(it.cantidad || 0) * Number(it.valorUnitarioFob || 0),
    0,
  );
  const pesoTotalKg = items.reduce((acc, it) => acc + Number(it.pesoKg || 0), 0);
  const estimadoCop = fobTotal * Number(form.trmPactada || 0);
  const diferenciaTrm =
    trmOficial && trmOficial.valor > 0
      ? Math.abs(Number(form.trmPactada || 0) - trmOficial.valor) / trmOficial.valor
      : 0;
  const trmDifiereMucho = trmOficial != null && diferenciaTrm > UMBRAL_ALERTA_TRM;

  const handleObtenerTrmOficial = async () => {
    setCargandoTrm(true);
    try {
      const trm = await obtenerTrmOficial();
      setTrmOficial(trm);
      // Guarda tasa + fecha + fuente aplicada de una vez — nunca pisa en
      // silencio una tasa manual: el usuario sigue viendo el valor anterior
      // hasta que decide usar este botón explícitamente.
      setForm((f) => ({
        ...f,
        trmPactada: trm.valor,
        tasaCambioFecha: hoyISO(),
        tasaCambioFuente: "Oficial",
      }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible obtener la TRM oficial.");
    } finally {
      setCargandoTrm(false);
    }
  };

  // Regla existente (sin cambios, ver validacion-fechas-orden.ts): se reutiliza
  // en la lista de errores y en el mensaje/estado del input de fecha.
  const fechaRequeridaInvalida = fechaRequeridaAnteriorAOrden(
    form.fechaRequeridaLlegada,
    form.fechaOrden,
  );

  const { errores, advertencias, recomendaciones } = useMemo(
    () => verificarOrden({ form, items, proveedorNoCatalogado, trmDifiereMucho, diferenciaTrm }),
    [form, items, proveedorNoCatalogado, trmDifiereMucho, diferenciaTrm],
  );

  const erroresEtapaActual = errores.filter((e) => e.etapa === etapa);
  // Etapas ya recorridas (<= maxAlcanzada) que aún tienen errores. Se excluye la
  // actual: sus errores ya se muestran en la alerta de la propia etapa.
  const etapasConErrores = new Set(
    errores.filter((e) => e.etapa <= maxAlcanzada && e.etapa !== etapa).map((e) => e.etapa),
  );
  // Campos con error de precisión: se marcan (borde, aria-invalid) tras un intento.
  const camposConErrorPrecision = new Set(errores.flatMap((e) => (e.campoId ? [e.campoId] : [])));
  // Condición única (alerta + aria-invalid + aria-describedby + borde rojo).
  const mostrarErroresEtapa = debeMostrarErroresEtapa(
    etapa,
    etapasMostradas,
    erroresEtapaActual.length,
  );
  const atributosPrecision = (id: string) =>
    atributosErrorCampo(mostrarErroresEtapa, camposConErrorPrecision.has(id));

  // mostrarErrores: al llegar por un error concreto ("Ir a la etapa", guarda de
  // envío) se muestra de inmediato la alerta de la etapa y el estado del campo.
  const irAEtapa = (destino: NumeroEtapa, focoId?: string, mostrarErrores = false) => {
    campoPendienteRef.current = focoId ?? null;
    if (destino === etapa) enfocarCampoPendiente();
    setEtapa(destino);
    setMaxAlcanzada((m) => (destino > m ? destino : m));
    if (mostrarErrores) setEtapasMostradas((m) => marcarEtapasMostradas(m, [destino]));
  };

  // Entrada desde el indicador: si la etapa muestra "Con campos pendientes" se
  // marca como mostrada y el foco va al control del primer error con destino de
  // foco (focoId: precisión o fecha); si ningún error lo tiene, al título de la
  // etapa. Justificación: el usuario llega por un pendiente concreto.
  const irPorIndicador = (destino: NumeroEtapa) => {
    const conPendientes = etapasConErrores.has(destino);
    setEtapasMostradas((m) => marcarAlNavegarPorIndicador(destino, etapasConErrores, m));
    const campo = conPendientes
      ? errores.find((x) => x.etapa === destino && x.focoId)?.focoId
      : undefined;
    irAEtapa(destino, campo);
  };

  // En las etapas 1-3 el envío del formulario (botón "Siguiente" o Enter) solo
  // avanza si la etapa actual no tiene errores bloqueantes; en "Revisar" abre
  // la verificación final existente, que es quien dispara la única creación.
  const handleSubmitFormulario = (e: React.FormEvent) => {
    e.preventDefault();
    if (etapa < ULTIMA_ETAPA) {
      if (erroresEtapaActual.length > 0) {
        setEtapasMostradas((m) => marcarEtapasMostradas(m, [etapa]));
        const conCampo = primerErrorConFoco(erroresEtapaActual);
        if (conCampo?.focoId) document.getElementById(conCampo.focoId)?.focus();
        return;
      }
      irAEtapa((etapa + 1) as NumeroEtapa);
      return;
    }
    // Intento de envío final: se marcan TODAS las etapas con errores (Revisar las
    // lista todas), así al volver a cualquiera se ven sus mensajes y bordes.
    setEtapasMostradas((m) =>
      marcarEtapasMostradas(
        m,
        errores.map((x) => x.etapa),
      ),
    );
    // Guarda del envío final: si hay un error con destino de foco (focoId:
    // precisión decimal o fecha requerida), lleva a su etapa y al control con el
    // problema. Los errores sin focoId no redirigen: abren el diálogo de
    // verificación. (La guarda de precisión preserva la validación nativa de HEAD;
    // la redirección por la fecha es nueva y no existía en HEAD.)
    const conFoco = primerErrorConFoco(errores);
    if (conFoco?.focoId) {
      irAEtapa(conFoco.etapa, conFoco.focoId, true);
      return;
    }
    setPreflightAbierto(true);
  };

  const handleConfirmarRegistro = async () => {
    if (errores.length > 0) return;
    setGuardando(true);
    try {
      const creada = await addOrden({
        correoOrigenId: origenCorreo?.id,
        fechaOrden: form.fechaOrden,
        incoterm: form.incoterm,
        lugarPactado: form.lugarPactado || null,
        proveedorId: proveedorCatalogado ? form.proveedorId : null,
        proveedorExtranjero: proveedorCatalogado
          ? nombreProveedorEfectivo
          : form.proveedorExtranjero,
        paisOrigen: form.paisOrigen,
        moneda: form.moneda,
        trmPactada: form.trmPactada,
        tasaCambioFecha: form.tasaCambioFecha || null,
        tasaCambioFuente: form.tasaCambioFuente || null,
        formaPago: form.formaPago || null,
        condicionPago: form.condicionPago || null,
        detallePago: form.detallePago || null,
        fechaRequeridaLlegada: form.fechaRequeridaLlegada || null,
        responsableId: form.responsableId || null,
        observaciones: form.observaciones,
        items: items.map(({ _origen, ...resto }) => resto),
      });
      // Número definitivo devuelto por la API (puede diferir del estimado si
      // otra persona registró una orden entretanto).
      const numeroFinal = creada.codigo ?? creada.numeroOrden;
      toast.success(
        numeroEstimado && numeroFinal !== numeroEstimado
          ? `Orden ${numeroFinal} registrada (el número estimado era ${numeroEstimado}).`
          : `Orden ${numeroFinal} registrada.`,
      );

      setPreflightAbierto(false);
      navigate({
        to: "/importaciones/$id",
        params: { id: creada.id },
        state: (prev) => ({ ...prev, ordenCreadaId: creada.id }),
      });
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Error al registrar la orden de compra internacional.",
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <AppShell
      title="Nueva Orden de Compra Internacional"
      description="Registra el acuerdo comercial con el proveedor extranjero. El landed cost definitivo se calcula al liquidar cada lote."
      actions={
        <Link
          to="/importaciones"
          className={buttonVariants({ variant: "outline", size: "sm", className: "gap-2" })}
        >
          <ArrowLeft className="h-4 w-4" /> Volver al listado
        </Link>
      }
    >
      <div>
        {origenCorreo && (
          <p className="mb-4 text-sm text-slate-700">
            Desde el correo{" "}
            <Link
              to="/importaciones/bandeja/$id"
              params={{ id: origenCorreo.id }}
              className="underline"
            >
              {origenCorreo.asunto}
            </Link>
            . Revisa los datos sugeridos antes de guardar.
          </p>
        )}
        <div className="mb-4">
          <EtapasOrdenNav
            etapaActual={etapa}
            maxAlcanzada={maxAlcanzada}
            etapasConErrores={etapasConErrores}
            onIr={irPorIndicador}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
          <form
            onSubmit={handleSubmitFormulario}
            className="panel bg-white border-slate-200 rounded-lg p-5 shadow-2xs space-y-6"
          >
            <h2
              ref={tituloEtapaRef}
              tabIndex={-1}
              className="text-sm font-bold text-slate-900 focus:outline-none"
            >
              Etapa {etapa} de {ULTIMA_ETAPA}: {ETAPAS_ORDEN[etapa - 1].etiqueta}
            </h2>

            {mostrarErroresEtapa && (
              <div
                id={ID_ALERTA_ERRORES_ETAPA}
                role="alert"
                className="space-y-1 rounded-md border border-estado-danger-border bg-estado-danger-bg p-3"
              >
                <p className="text-xs font-bold text-estado-danger-fg">
                  Completa lo siguiente para continuar a la siguiente etapa:
                </p>
                <ul className="space-y-0.5">
                  {erroresEtapaActual.map((e, i) => (
                    <li key={i} className="text-xs text-estado-danger-fg">
                      • {e.texto}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {etapa === 1 && (
              <>
                <SeccionProveedor
                  {...{ form, setForm, numeroEstimado, cargandoConsecutivo, mostrarErroresEtapa }}
                  {...{ proveedorNoCatalogado, setProveedorNoCatalogado, proveedorCatalogado }}
                  {...{ proveedorOpciones, buscarProveedores, buscandoProveedores, origenCorreo }}
                />
                <SeccionCondiciones
                  {...{ form, setForm, mostrarErroresEtapa, atributosPrecision }}
                  {...{ incoterms, cargandoIncoterms, errorIncoterms }}
                  {...{ paises, cargandoPaises, errorPaises }}
                  {...{ formasPago, cargandoFormasPago, errorFormasPago }}
                  {...{ trmOficial, cargandoTrm, trmDifiereMucho, diferenciaTrm }}
                  {...{ handleObtenerTrmOficial }}
                />
              </>
            )}

            {etapa === 2 && (
              <EtapaItems
                moneda={form.moneda}
                {...{ items, setItems, mostrarErroresEtapa, atributosPrecision }}
                {...{ unidadesMedida, cargandoUnidadesMedida, errorUnidadesMedida }}
              />
            )}

            {etapa === 3 && (
              <EtapaLogistica
                {...{ form, setForm, mostrarErroresEtapa, fechaRequeridaInvalida }}
                {...{ responsableOpciones, cargandoResponsables }}
              />
            )}

            {etapa === ULTIMA_ETAPA && (
              <EtapaRevision
                {...{ errores, advertencias, recomendaciones, irAEtapa }}
                {...{ nombreProveedorEfectivo, form, items }}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {origenCorreo ? (
                <Link
                  to="/importaciones/bandeja/$id"
                  params={{ id: origenCorreo.id }}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  aria-disabled={guardando}
                >
                  Cancelar
                </Link>
              ) : (
                <Link
                  to="/importaciones"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  aria-disabled={guardando}
                >
                  Cancelar
                </Link>
              )}
              <div className="flex items-center gap-2">
                {etapa > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => irAEtapa((etapa - 1) as NumeroEtapa)}
                  >
                    Atrás
                  </Button>
                )}
                {etapa < ULTIMA_ETAPA ? (
                  <Button type="submit" size="sm">
                    Siguiente
                  </Button>
                ) : (
                  <Button type="submit" size="sm" disabled={guardando} className="gap-2">
                    <Ship className="h-4 w-4" />
                    {guardando ? "Guardando..." : "Registrar Orden"}
                  </Button>
                )}
              </div>
            </div>
          </form>

          <ResumenLateral
            moneda={form.moneda}
            cantidadItems={items.length}
            {...{ fobTotal, pesoTotalKg, estimadoCop }}
          />
        </div>
      </div>

      <DialogoVerificacion
        open={preflightAbierto}
        onOpenChange={setPreflightAbierto}
        moneda={form.moneda}
        cantidadItems={items.length}
        onConfirmar={handleConfirmarRegistro}
        {...{ numeroEstimado, nombreProveedorEfectivo, guardando }}
        {...{ errores, advertencias, recomendaciones, fobTotal, pesoTotalKg, estimadoCop }}
      />
    </AppShell>
  );
}
