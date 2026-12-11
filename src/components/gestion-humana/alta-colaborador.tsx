import { useEffect, useMemo, useState } from "react";
import { Paperclip, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DetallePersonalCampos } from "@/components/gestion-humana/detalle-personal-campos";
import { SelectorArchivo } from "@/components/gestion-humana/selector-archivo";
import type { useOpcionesSeguridadSocial } from "@/hooks/use-seguridad-social";
import { validarArchivoAdjunto } from "@/lib/archivo-adjunto";
import { correoRequeridoParaCargo, validarCorreoColaborador, type CargoOpcion } from "@/lib/cargos";
import { DETALLE_PERSONAL_VACIO } from "@/lib/detalle-personal";
import { DOMINIO_POR_EMPRESA } from "@/lib/dominios";
import { hoyLocalISO } from "@/lib/fecha-local";
import {
  ejecutarAlta,
  empFormInicial,
  hayCambiosPendientesAlta,
  resolverCierreAlta,
  type ApiDetallesAlta,
  type EmpFormAlta,
  type EstudioAlta,
} from "@/lib/gestion-humana-alta";
import { fetchAuth, fetchAuthUpload } from "@/lib/session";

type OpcionesSeguridadSocial = ReturnType<typeof useOpcionesSeguridadSocial>;

export interface DatosAltaColaborador {
  empresaId: string;
  documento: string;
  nombres: string;
  apellidos: string;
  correo: string;
  cargoId?: string;
  tipoContrato?: string;
  area: string;
  fechaContratacion: string;
  salarioActual: number;
}

/** Llamadas de la pestaña "Detalles", que se guardan DESPUÉS de crear al colaborador (necesitan su id). */
function crearApiDetallesAlta(empleadoId: string): ApiDetallesAlta {
  const base = `/gestion-humana/empleados/${empleadoId}`;
  const subir = (tipo: string, archivo: File, estudioId?: string) => {
    const fd = new FormData();
    fd.append("tipo", tipo);
    if (estudioId) fd.append("estudioId", estudioId);
    fd.append("archivo", archivo);
    return fetchAuthUpload(`${base}/documentos`, fd);
  };
  return {
    guardarDetalle: (d) =>
      fetchAuth(`${base}/detalles`, { method: "PUT", body: JSON.stringify(d) }),
    agregarFamiliar: (f) =>
      fetchAuth(`${base}/familiares`, { method: "POST", body: JSON.stringify(f) }),
    crearEstudio: (e) => fetchAuth(`${base}/estudios`, { method: "POST", body: JSON.stringify(e) }),
    subirSoporteEstudio: (estudioId, archivo) => subir("SOPORTE_ESTUDIO", archivo, estudioId),
    subirCertificadoBancario: (archivo) => subir("CERTIFICADO_BANCARIO", archivo),
  };
}

/**
 * Alta de un colaborador en dos fases: primero el expediente y luego los detalles
 * opcionales (personales, familiares, estudios y adjuntos). Si fallan los detalles,
 * el colaborador ya existe y reintentar NO lo vuelve a crear. Al cerrar se desmonta,
 * así que el formulario siempre empieza limpio.
 */
export function AltaColaborador({
  nombreEmpresa,
  empresaDelTenant,
  departamentos,
  cargos,
  opcionesSeguridadSocial,
  puedeCapturarDetalles,
  puedeGestionarDocumentos,
  onCrear,
  onCerrar,
}: {
  nombreEmpresa: (empresaId: string) => string | undefined;
  empresaDelTenant: string | null;
  departamentos: { id: string; nombre: string }[];
  cargos: CargoOpcion[];
  opcionesSeguridadSocial: OpcionesSeguridadSocial;
  puedeCapturarDetalles: boolean;
  puedeGestionarDocumentos: boolean;
  onCrear: (datos: DatosAltaColaborador) => Promise<{ id: string }>;
  onCerrar: () => void;
}) {
  const areaPorDefecto = departamentos[0]?.nombre ?? "";
  const [empForm, setEmpForm] = useState<EmpFormAlta>(() =>
    empFormInicial(empresaDelTenant, areaPorDefecto, hoyLocalISO()),
  );
  const correoRequerido = correoRequeridoParaCargo(cargos, empForm.cargoId || null);

  // La empresa la fija el servidor a partir del tenant; si la sesión llega después
  // del primer render, se refleja aquí (no es editable).
  useEffect(() => {
    setEmpForm((f) =>
      f.empresaId === (empresaDelTenant ?? "") ? f : { ...f, empresaId: empresaDelTenant ?? "" },
    );
  }, [empresaDelTenant]);

  // Preselecciona el primer departamento real apenas carguen.
  useEffect(() => {
    if (departamentos.length === 0) return;
    setEmpForm((f) => (f.area ? f : { ...f, area: departamentos[0].nombre }));
  }, [departamentos]);

  const [tabRegistro, setTabRegistro] = useState<"datos" | "detalles">("datos");
  const [detalleForm, setDetalleForm] = useState(DETALLE_PERSONAL_VACIO);
  const [familiaresNuevos, setFamiliaresNuevos] = useState<
    { nombre: string; parentesco: string }[]
  >([]);
  const [estudiosNuevos, setEstudiosNuevos] = useState<EstudioAlta[]>([]);
  const [estNuevoArchivo, setEstNuevoArchivo] = useState<File | null>(null);
  const [certificadoNuevo, setCertificadoNuevo] = useState<File | null>(null);
  const [famNuevoNombre, setFamNuevoNombre] = useState("");
  const [famNuevoParentesco, setFamNuevoParentesco] = useState("");
  const [estNuevoTitulo, setEstNuevoTitulo] = useState("");
  const [estNuevaInstitucion, setEstNuevaInstitucion] = useState("");
  const [guardando, setGuardando] = useState(false);
  // Tras crear al colaborador su id queda aquí; si fallan detalles o adjuntos el
  // formulario sigue abierto y reintentar no lo vuelve a crear.
  const [altaCreadaId, setAltaCreadaId] = useState<string | null>(null);
  const [altaResultado, setAltaResultado] = useState<{
    guardados: string[];
    fallidos: { etiqueta: string; mensaje: string }[];
  } | null>(null);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);

  const altaBase = useMemo(
    () => empFormInicial(empresaDelTenant, areaPorDefecto, hoyLocalISO()),
    [empresaDelTenant, areaPorDefecto],
  );
  const tieneCambios = hayCambiosPendientesAlta({
    empForm,
    base: altaBase,
    borrador: {
      detalle: detalleForm,
      familiares: familiaresNuevos,
      estudios: estudiosNuevos,
      certificado: certificadoNuevo,
    },
    enEdicion: {
      textos: [famNuevoNombre, famNuevoParentesco, estNuevoTitulo, estNuevaInstitucion],
      archivo: estNuevoArchivo,
    },
  });

  /** Cancelar y volver: piden confirmación si hay cambios; nunca cierran mientras se guarda. */
  const solicitarCierre = () => {
    const decision = resolverCierreAlta(tieneCambios, guardando);
    if (decision === "confirmar") setConfirmarDescarte(true);
    else if (decision === "cerrar") onCerrar();
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    // Con el colaborador ya creado (reintento) los datos están bloqueados y no se revalidan.
    let correoValidado = "";
    if (!altaCreadaId) {
      if (!empForm.nombres.trim() || !empForm.apellidos.trim() || !empForm.documento.trim()) {
        setTabRegistro("datos");
        toast.error("Completa cédula, nombres y apellidos.");
        return;
      }
      if (!Number.isFinite(empForm.salarioActual) || empForm.salarioActual < 0) {
        setTabRegistro("datos");
        toast.error("Ingresa el salario mensual.");
        return;
      }
      const validacionCorreo = validarCorreoColaborador(
        empForm.correo,
        correoRequerido,
        empForm.empresaId,
      );
      if (!validacionCorreo.ok) {
        setTabRegistro("datos");
        toast.error(validacionCorreo.message);
        return;
      }
      correoValidado = validacionCorreo.correo;
    }
    setGuardando(true);
    let resultado;
    try {
      resultado = await ejecutarAlta({
        creadoId: altaCreadaId,
        crear: () =>
          onCrear({
            empresaId: empForm.empresaId,
            documento: empForm.documento.trim(),
            nombres: empForm.nombres.trim(),
            apellidos: empForm.apellidos.trim(),
            correo: correoValidado,
            ...(empForm.cargoId ? { cargoId: empForm.cargoId } : {}),
            ...(empForm.tipoContrato ? { tipoContrato: empForm.tipoContrato } : {}),
            area: empForm.area,
            fechaContratacion: empForm.fechaContratacion,
            salarioActual: empForm.salarioActual,
          }),
        borrador: {
          detalle: detalleForm,
          familiares: familiaresNuevos,
          estudios: estudiosNuevos,
          certificado: certificadoNuevo,
        },
        crearApi: crearApiDetallesAlta,
        puedeCapturarDetalles,
        puedeGestionarDocumentos,
      });
    } catch (err: unknown) {
      // Solo puede fallar la creación del colaborador: no existe y no hay nada que reintentar.
      toast.error(err instanceof Error ? err.message : "Error al registrar el colaborador.");
      setGuardando(false);
      return;
    }
    setGuardando(false);

    if (resultado.fallidos.length > 0) {
      // El colaborador YA existe: se conservan solo los pendientes.
      setAltaCreadaId(resultado.creadoId);
      setAltaResultado({ guardados: resultado.guardados, fallidos: resultado.fallidos });
      setDetalleForm(resultado.pendiente.detalle);
      setFamiliaresNuevos(resultado.pendiente.familiares);
      setEstudiosNuevos(resultado.pendiente.estudios);
      setCertificadoNuevo(resultado.pendiente.certificado);
      setTabRegistro("detalles");
      toast.warning(
        "Colaborador registrado, pero faltan detalles por guardar. Revisa el aviso y reintenta.",
      );
      return;
    }

    toast.success(altaCreadaId ? "Detalles pendientes guardados." : "Colaborador registrado.");
    onCerrar();
  };

  const dominio = DOMINIO_POR_EMPRESA[empForm.empresaId];

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <nav aria-label="Ruta" className="mb-2 text-xs text-slate-500">
            Gestión Humana <span className="px-1">›</span> Colaboradores{" "}
            <span className="px-1">›</span> <span className="font-semibold">Nuevo colaborador</span>
          </nav>
          <h2 className="text-xl font-bold text-slate-900">Registrar nuevo colaborador</h2>
          <p className="mt-1 text-xs text-slate-500">
            Completa el expediente inicial de contratación para la empresa activa.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={solicitarCierre}>
          ← Volver a colaboradores
        </Button>
      </div>

      <form
        onSubmit={guardar}
        className="panel space-y-4 overflow-hidden rounded-lg border-slate-200 bg-white p-4 shadow-2xs"
      >
        <Tabs
          value={puedeCapturarDetalles ? tabRegistro : "datos"}
          onValueChange={(v) => setTabRegistro(v as "datos" | "detalles")}
        >
          {puedeCapturarDetalles && (
            <TabsList className="mb-3">
              <TabsTrigger value="datos" className="text-xs">
                1. Datos de contratación
              </TabsTrigger>
              <TabsTrigger value="detalles" className="text-xs">
                2. Detalles (opcional)
              </TabsTrigger>
            </TabsList>
          )}
          <TabsContent value="datos" className="mt-0 space-y-4">
            {altaCreadaId && (
              <p className="text-xs text-slate-500">
                El colaborador ya fue registrado; estos datos quedaron bloqueados. Reintenta los
                detalles pendientes desde la pestaña Detalles.
              </p>
            )}
            <fieldset disabled={!!altaCreadaId} className="m-0 min-w-0 space-y-5 border-0 p-0">
              <GrupoCampos titulo="Identificación">
                <Campo id="alta-empresa" etiqueta="Empresa">
                  {/* La fija el servidor a partir de la empresa activa. */}
                  <Input
                    id="alta-empresa"
                    readOnly
                    value={nombreEmpresa(empForm.empresaId) ?? "No identificada"}
                    className="h-9 border-slate-300 bg-slate-50 text-xs text-slate-700"
                  />
                  {!empForm.empresaId && (
                    <p className="text-xs text-estado-warning-fg">
                      No se pudo identificar la empresa activa. Si el registro falla, pide a un
                      administrador que configure su dominio corporativo.
                    </p>
                  )}
                </Campo>
                <Campo id="alta-documento" etiqueta="Cédula de ciudadanía *">
                  <Input
                    required
                    id="alta-documento"
                    maxLength={50}
                    placeholder="Ej. 1020304050"
                    value={empForm.documento}
                    onChange={(e) => setEmpForm({ ...empForm, documento: e.target.value })}
                    className="h-9 border-slate-300 text-xs"
                  />
                </Campo>
                <Campo id="alta-nombres" etiqueta="Nombres *">
                  <Input
                    required
                    id="alta-nombres"
                    maxLength={255}
                    placeholder="Carlos Alberto"
                    value={empForm.nombres}
                    onChange={(e) => setEmpForm({ ...empForm, nombres: e.target.value })}
                    className="h-9 border-slate-300 text-xs"
                  />
                </Campo>
                <Campo id="alta-apellidos" etiqueta="Apellidos *">
                  <Input
                    required
                    id="alta-apellidos"
                    maxLength={255}
                    placeholder="Gómez Pérez"
                    value={empForm.apellidos}
                    onChange={(e) => setEmpForm({ ...empForm, apellidos: e.target.value })}
                    className="h-9 border-slate-300 text-xs"
                  />
                </Campo>
                <Campo
                  id="alta-correo"
                  etiqueta={`Correo corporativo${correoRequerido ? " *" : " (opcional)"}`}
                  ayuda={
                    dominio
                      ? `Solo se permite el dominio de la empresa (@${dominio}).`
                      : "Solo se permiten correos corporativos."
                  }
                  ancho
                >
                  <Input
                    required={correoRequerido}
                    type="email"
                    id="alta-correo"
                    placeholder={`usuario@${dominio ?? "empresa.com"}`}
                    value={empForm.correo}
                    onChange={(e) => setEmpForm({ ...empForm, correo: e.target.value })}
                    className="h-9 border-slate-300 text-xs"
                  />
                </Campo>
              </GrupoCampos>

              <GrupoCampos titulo="Cargo y contrato">
                <Campo id="alta-cargo" etiqueta="Cargo">
                  <Combobox
                    id="alta-cargo"
                    options={cargos.map((c) => ({ value: c.id, label: c.nombre }))}
                    value={empForm.cargoId}
                    onValueChange={(val) => {
                      const cargo = cargos.find((c) => c.id === val);
                      setEmpForm((actual) => ({
                        ...actual,
                        cargoId: val,
                        ...(cargo?.departamentoNombre ? { area: cargo.departamentoNombre } : {}),
                      }));
                    }}
                    placeholder="Selecciona un cargo"
                    searchPlaceholder="Buscar cargo..."
                    emptyText="No hay cargos activos."
                  />
                </Campo>
                <Campo id="alta-area" etiqueta="Departamento">
                  <Select
                    value={empForm.area}
                    onValueChange={(val) => setEmpForm({ ...empForm, area: val })}
                  >
                    <SelectTrigger id="alta-area" className="h-9 border-slate-300 bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="border-slate-200 bg-white">
                      {departamentos.map((d) => (
                        <SelectItem key={d.id} value={d.nombre} className="text-xs">
                          {d.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Campo>
                <Campo id="alta-tipo-contrato" etiqueta="Tipo de contrato">
                  <Combobox
                    id="alta-tipo-contrato"
                    options={opcionesSeguridadSocial.tiposContrato.map((n) => ({
                      value: n,
                      label: n,
                    }))}
                    value={empForm.tipoContrato}
                    onValueChange={(val) => setEmpForm({ ...empForm, tipoContrato: val })}
                    placeholder="Selecciona un tipo de contrato"
                    searchPlaceholder="Buscar..."
                    emptyText="Sin opciones. Agrégalas en Configuración."
                  />
                </Campo>
                <Campo id="alta-fecha" etiqueta="Fecha de contratación *">
                  <Input
                    type="date"
                    required
                    id="alta-fecha"
                    value={empForm.fechaContratacion}
                    onChange={(e) => setEmpForm({ ...empForm, fechaContratacion: e.target.value })}
                    className="h-9 border-slate-300 text-xs"
                  />
                </Campo>
                <Campo id="alta-salario" etiqueta="Salario mensual (COP) *">
                  <Input
                    type="number"
                    required
                    min={0}
                    step={1}
                    id="alta-salario"
                    value={Number.isNaN(empForm.salarioActual) ? "" : empForm.salarioActual}
                    onChange={(e) =>
                      setEmpForm({
                        ...empForm,
                        // Vacío = NaN (no 0): se pide el salario en vez de guardar 0 sin aviso.
                        salarioActual: e.target.value === "" ? Number.NaN : Number(e.target.value),
                      })
                    }
                    className="h-9 border-slate-300 text-xs"
                  />
                </Campo>
              </GrupoCampos>
            </fieldset>
          </TabsContent>

          <TabsContent value="detalles" className="mt-0 space-y-5">
            {altaResultado && (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700"
              >
                <p className="font-bold text-slate-900">
                  Colaborador registrado. Los detalles se guardaron parcialmente.
                </p>
                {altaResultado.guardados.length > 0 && (
                  <div>
                    <p className="font-semibold">Guardado</p>
                    <ul className="list-disc pl-4">
                      {altaResultado.guardados.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="font-semibold">Pendiente (falló)</p>
                  <ul className="list-disc pl-4">
                    {altaResultado.fallidos.map((f) => (
                      <li key={f.etiqueta}>
                        {f.etiqueta}: {f.mensaje}
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="text-slate-500">
                  Usa «Reintentar pendientes»: no se vuelve a crear el colaborador.
                </p>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Información adicional opcional. Los adjuntos (PDF, PNG, JPG o WEBP de hasta 10 MB) son
              privados y se suben al guardar el colaborador.
            </p>

            <section
              className="space-y-3 rounded-md border border-slate-200 p-3"
              aria-labelledby="alta-personal"
            >
              <h3
                id="alta-personal"
                className="text-xs font-bold tracking-wider text-slate-700 uppercase"
              >
                Información personal
              </h3>
              <DetallePersonalCampos
                idPrefix="reg"
                valor={detalleForm}
                onChange={setDetalleForm}
                opciones={opcionesSeguridadSocial}
              />
            </section>

            <section
              className="space-y-2 rounded-md border border-slate-200 p-3"
              aria-labelledby="alta-familia"
            >
              <h3
                id="alta-familia"
                className="text-xs font-bold tracking-wider text-slate-700 uppercase"
              >
                Núcleo familiar
              </h3>
              <ul className="space-y-1">
                {familiaresNuevos.map((f, i) => (
                  <li key={i} className="flex items-center justify-between text-xs text-slate-800">
                    <span>
                      {f.nombre} <span className="text-slate-500">· {f.parentesco}</span>
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={`Quitar familiar ${f.nombre}`}
                      onClick={() =>
                        setFamiliaresNuevos(familiaresNuevos.filter((_, j) => j !== i))
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </li>
                ))}
                {familiaresNuevos.length === 0 && (
                  <li className="text-xs text-slate-500">Sin familiares agregados.</li>
                )}
              </ul>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-40 flex-1 space-y-1">
                  <Label htmlFor="reg-fam-nombre" className="text-xs font-semibold text-slate-700">
                    Nombre
                  </Label>
                  <Input
                    id="reg-fam-nombre"
                    value={famNuevoNombre}
                    maxLength={255}
                    onChange={(e) => setFamNuevoNombre(e.target.value)}
                    className="h-9 border-slate-300 text-xs"
                  />
                </div>
                <div className="w-44 space-y-1">
                  <Label
                    htmlFor="reg-fam-parentesco"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Parentesco
                  </Label>
                  <Input
                    id="reg-fam-parentesco"
                    value={famNuevoParentesco}
                    maxLength={50}
                    onChange={(e) => setFamNuevoParentesco(e.target.value)}
                    className="h-9 border-slate-300 text-xs"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!famNuevoNombre.trim() || !famNuevoParentesco.trim()}
                  onClick={() => {
                    setFamiliaresNuevos([
                      ...familiaresNuevos,
                      { nombre: famNuevoNombre.trim(), parentesco: famNuevoParentesco.trim() },
                    ]);
                    setFamNuevoNombre("");
                    setFamNuevoParentesco("");
                  }}
                >
                  <Plus className="mr-1 h-3 w-3" /> Agregar
                </Button>
              </div>
            </section>

            <section
              className="space-y-2 rounded-md border border-slate-200 p-3"
              aria-labelledby="alta-estudios"
            >
              <h3
                id="alta-estudios"
                className="text-xs font-bold tracking-wider text-slate-700 uppercase"
              >
                Estudios
              </h3>
              <ul className="space-y-1">
                {estudiosNuevos.map((est, i) => (
                  <li key={i} className="flex items-center justify-between text-xs text-slate-800">
                    <span>
                      {est.titulo}
                      {est.institucion && (
                        <span className="text-slate-500"> · {est.institucion}</span>
                      )}
                      {est.archivo && (
                        <span className="ml-2 inline-flex items-center gap-1 text-slate-600">
                          <Paperclip className="h-3 w-3 text-slate-500" /> {est.archivo.name}
                        </span>
                      )}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={`Quitar estudio ${est.titulo}`}
                      onClick={() => setEstudiosNuevos(estudiosNuevos.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </li>
                ))}
                {estudiosNuevos.length === 0 && (
                  <li className="text-xs text-slate-500">Sin estudios agregados.</li>
                )}
              </ul>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-40 flex-1 space-y-1">
                  <Label htmlFor="reg-est-titulo" className="text-xs font-semibold text-slate-700">
                    Título / estudio
                  </Label>
                  <Input
                    id="reg-est-titulo"
                    value={estNuevoTitulo}
                    maxLength={255}
                    onChange={(e) => setEstNuevoTitulo(e.target.value)}
                    className="h-9 border-slate-300 text-xs"
                  />
                </div>
                <div className="min-w-40 flex-1 space-y-1">
                  <Label
                    htmlFor="reg-est-institucion"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Institución (opcional)
                  </Label>
                  <Input
                    id="reg-est-institucion"
                    value={estNuevaInstitucion}
                    maxLength={255}
                    onChange={(e) => setEstNuevaInstitucion(e.target.value)}
                    className="h-9 border-slate-300 text-xs"
                  />
                </div>
                {puedeGestionarDocumentos && (
                  <div className="flex items-center gap-2 pb-1">
                    <SelectorArchivo
                      etiqueta={estNuevoArchivo ? "Cambiar soporte" : "Adjuntar soporte"}
                      etiquetaAccesible="Adjuntar soporte del nuevo estudio"
                      onArchivo={(f) => {
                        const err = validarArchivoAdjunto(f);
                        if (err) toast.error(err);
                        else setEstNuevoArchivo(f);
                      }}
                    />
                    {estNuevoArchivo && (
                      <span className="max-w-40 truncate text-xs text-slate-600">
                        {estNuevoArchivo.name}
                      </span>
                    )}
                  </div>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!estNuevoTitulo.trim()}
                  onClick={() => {
                    setEstudiosNuevos([
                      ...estudiosNuevos,
                      {
                        titulo: estNuevoTitulo.trim(),
                        institucion: estNuevaInstitucion.trim(),
                        ...(estNuevoArchivo ? { archivo: estNuevoArchivo } : {}),
                      },
                    ]);
                    setEstNuevoTitulo("");
                    setEstNuevaInstitucion("");
                    setEstNuevoArchivo(null);
                  }}
                >
                  <Plus className="mr-1 h-3 w-3" /> Agregar
                </Button>
              </div>
            </section>

            {puedeGestionarDocumentos && (
              <section
                className="space-y-2 rounded-md border border-slate-200 p-3"
                aria-labelledby="alta-certificado"
              >
                <h3
                  id="alta-certificado"
                  className="text-xs font-bold tracking-wider text-slate-700 uppercase"
                >
                  Certificado bancario
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <SelectorArchivo
                    etiqueta={certificadoNuevo ? "Cambiar certificado" : "Adjuntar certificado"}
                    etiquetaAccesible="Adjuntar certificado bancario"
                    onArchivo={(f) => {
                      const err = validarArchivoAdjunto(f);
                      if (err) toast.error(err);
                      else setCertificadoNuevo(f);
                    }}
                  />
                  {certificadoNuevo ? (
                    <>
                      <span className="text-xs text-slate-700">{certificadoNuevo.name}</span>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label="Quitar certificado bancario"
                        onClick={() => setCertificadoNuevo(null)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-500">Sin certificado bancario.</span>
                  )}
                </div>
              </section>
            )}
          </TabsContent>
        </Tabs>

        <div className="flex flex-col-reverse justify-end gap-2 border-t border-slate-200 pt-4 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={solicitarCierre}
            disabled={guardando}
          >
            Cancelar
          </Button>
          <Button type="submit" size="sm" disabled={guardando}>
            {guardando
              ? "Guardando..."
              : altaCreadaId
                ? "Reintentar pendientes"
                : "Guardar colaborador"}
          </Button>
        </div>
      </form>

      <AlertDialog open={confirmarDescarte} onOpenChange={setConfirmarDescarte}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Descartar el alta en curso?</AlertDialogTitle>
            <AlertDialogDescription>
              {altaCreadaId
                ? "El colaborador ya fue registrado, pero los detalles pendientes se perderán. Podrás completarlos después desde el botón «Detalles»."
                : "Se perderán los datos, detalles, familiares, estudios y archivos que ingresaste."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Seguir editando</AlertDialogCancel>
            <AlertDialogAction onClick={onCerrar}>Descartar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function GrupoCampos({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 text-xs font-bold tracking-wider text-slate-700 uppercase">
        {titulo}
      </legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Campo({
  id,
  etiqueta,
  ayuda,
  ancho,
  children,
}: {
  id: string;
  etiqueta: string;
  ayuda?: string;
  /** Ocupa las dos columnas. */
  ancho?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1 ${ancho ? "sm:col-span-2" : ""}`}>
      <Label htmlFor={id} className="text-xs font-semibold text-slate-700">
        {etiqueta}
      </Label>
      {children}
      {ayuda && <p className="text-xs text-slate-500">{ayuda}</p>}
    </div>
  );
}
