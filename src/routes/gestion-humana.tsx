import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Briefcase, Calendar, Fingerprint, Users } from "lucide-react";
import { useMemo, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { AltaColaborador } from "@/components/gestion-humana/alta-colaborador";
import { BiometricoMarcacionesPanel } from "@/components/gestion-humana/biometrico-marcaciones-panel";
import { ColaboradoresPanel } from "@/components/gestion-humana/colaboradores-panel";
import { EmpleadoDetallesDialog } from "@/components/gestion-humana/empleado-detalles-dialog";
import { FaltasPanel } from "@/components/gestion-humana/faltas-panel";
import { GestionInformacionPanel } from "@/components/gestion-humana/gestion-informacion-panel";
import { PermisosLaboralesPanel } from "@/components/gestion-humana/permisos-laborales-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCargosOpciones } from "@/hooks/use-cargos";
import { useDepartamentosPublico } from "@/hooks/use-departamentos-publico";
import { useGestionHumana } from "@/hooks/use-gestion-humana";
import { useOpcionesSeguridadSocial } from "@/hooks/use-seguridad-social";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { filtrarPorEmpresa, resumenGestionHumana } from "@/lib/gestion-humana-listas";
import { requirePermisoGuard } from "@/lib/route-guards";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import { empresaIdDeTenant, useTenant } from "@/lib/tenant-context";

export const Route = createFileRoute("/gestion-humana")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.EMPLEADOS_VER),
  head: () => ({
    meta: [
      { title: "Gestión Humana | RicoSoft" },
      {
        name: "description",
        content:
          "Expedientes de colaboradores, permisos, faltas disciplinarias y marcaciones por empresa.",
      },
    ],
  }),
  component: GestionHumana,
});

type Pestana = "colaboradores" | "permisos" | "faltas" | "marcaciones" | "informacion";

function GestionHumana() {
  const { user } = useSession();
  const { empresaActiva, empresas } = useTenant();
  const puede = (permiso: string) => hasPermission(user, permiso);

  const puedeCrearEmpleado = puede(PERMISOS_SISTEMA.EMPLEADOS_CREAR);
  const puedeEditarCargoCorreo = puede(PERMISOS_SISTEMA.EMPLEADOS_EDITAR);
  const puedeVerDetalles = puede(PERMISOS_SISTEMA.EMPLEADOS_DETALLES_VER);
  const permisosDetalles = {
    verDetalles: puedeVerDetalles,
    editarDetalles: puedeVerDetalles && puede(PERMISOS_SISTEMA.EMPLEADOS_DETALLES_EDITAR),
    gestionarDocumentos: puedeVerDetalles && puede(PERMISOS_SISTEMA.EMPLEADOS_DOCUMENTOS_GESTIONAR),
    editarCargoCorreo: puedeEditarCargoCorreo,
  };
  const puedeVerPermisos = puede(PERMISOS_SISTEMA.PERMISOS_LABORALES_VER);
  const puedeVerFaltas = puede(PERMISOS_SISTEMA.FALTAS_VER);
  const puedeVerBiometrico = puede(PERMISOS_SISTEMA.BIOMETRICO_VER);
  const puedeVerCargos = puede(PERMISOS_SISTEMA.CARGOS_VER);
  const puedeVerInformacion = puede(PERMISOS_SISTEMA.GESTION_INFORMACION_VER);

  const gh = useGestionHumana({ verPermisos: puedeVerPermisos, verFaltas: puedeVerFaltas });
  const { departamentos } = useDepartamentosPublico();
  const { cargos } = useCargosOpciones(
    puedeCrearEmpleado || puedeEditarCargoCorreo || puedeVerCargos,
  );
  const opcionesSeguridadSocial = useOpcionesSeguridadSocial(
    permisosDetalles.editarDetalles || puedeCrearEmpleado || puedeEditarCargoCorreo,
  );

  const [pestana, setPestana] = useState<Pestana>("colaboradores");
  const [enAlta, setEnAlta] = useState(false);
  const [detallesId, setDetallesId] = useState<string | null>(null);

  const empleados = useMemo(
    () => filtrarPorEmpresa(gh.empleados, empresaActiva),
    [gh.empleados, empresaActiva],
  );
  const permisos = useMemo(
    () => filtrarPorEmpresa(gh.permisos, empresaActiva),
    [gh.permisos, empresaActiva],
  );
  const faltas = useMemo(
    () => filtrarPorEmpresa(gh.faltas, empresaActiva),
    [gh.faltas, empresaActiva],
  );
  const resumen = resumenGestionHumana(empleados, permisos, faltas);

  if (enAlta) {
    return (
      <AppShell title="Gestión Humana" description="Registro de un nuevo colaborador.">
        <AltaColaborador
          nombreEmpresa={(id) => empresas.find((e) => e.id === id)?.nombre}
          empresaDelTenant={empresaIdDeTenant(user?.tenantNombre)}
          departamentos={departamentos}
          cargos={cargos}
          opcionesSeguridadSocial={opcionesSeguridadSocial}
          puedeCapturarDetalles={permisosDetalles.editarDetalles}
          puedeGestionarDocumentos={permisosDetalles.gestionarDocumentos}
          onCrear={gh.addEmpleado}
          onCerrar={() => setEnAlta(false)}
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Gestión Humana"
      description="Colaboradores, permisos, faltas y marcaciones de la empresa activa."
    >
      <dl className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador etiqueta="Colaboradores activos" valor={resumen.activos} cargando={gh.loading} />
        <Indicador etiqueta="Liquidados" valor={resumen.liquidados} cargando={gh.loading} />
        {puedeVerPermisos && (
          <Indicador
            etiqueta="Permisos por aprobar"
            valor={resumen.permisosPendientes}
            cargando={gh.loading}
          />
        )}
        {puedeVerFaltas && (
          <Indicador etiqueta="Faltas registradas" valor={resumen.faltas} cargando={gh.loading} />
        )}
      </dl>

      <Tabs value={pestana} onValueChange={(v) => setPestana(v as Pestana)}>
        <TabsList className="mb-4 h-auto flex-wrap justify-start">
          <TabsTrigger value="colaboradores" className="gap-2 text-xs">
            <Users className="h-4 w-4" aria-hidden /> Colaboradores ({empleados.length})
          </TabsTrigger>
          {puedeVerPermisos && (
            <TabsTrigger value="permisos" className="gap-2 text-xs">
              <Calendar className="h-4 w-4" aria-hidden /> Permisos ({permisos.length})
            </TabsTrigger>
          )}
          {puedeVerFaltas && (
            <TabsTrigger value="faltas" className="gap-2 text-xs">
              <AlertTriangle className="h-4 w-4" aria-hidden /> Faltas ({faltas.length})
            </TabsTrigger>
          )}
          {puedeVerBiometrico && (
            <TabsTrigger value="marcaciones" className="gap-2 text-xs">
              <Fingerprint className="h-4 w-4" aria-hidden /> Marcaciones
            </TabsTrigger>
          )}
          {(puedeVerCargos || puedeVerInformacion) && (
            <TabsTrigger value="informacion" className="gap-2 text-xs">
              <Briefcase className="h-4 w-4" aria-hidden /> Gestión de información
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="colaboradores" className="mt-0">
          <ColaboradoresPanel
            empleados={empleados}
            cargando={gh.loading}
            error={gh.error}
            onReintentar={gh.refresh}
            mostrarEmpresa={empresaActiva === "ALL"}
            puedeCrear={puedeCrearEmpleado}
            puedeAbrirDetalles={puedeVerDetalles || puedeEditarCargoCorreo}
            puedeEliminar={puede(PERMISOS_SISTEMA.EMPLEADOS_ELIMINAR)}
            onRegistrar={() => setEnAlta(true)}
            onDetalles={setDetallesId}
            onEliminar={gh.eliminarEmpleado}
          />
        </TabsContent>

        {puedeVerPermisos && (
          <TabsContent value="permisos" className="mt-0">
            <PermisosLaboralesPanel
              permisos={permisos}
              empleados={empleados}
              cargando={gh.loading}
              error={gh.errorPermisos}
              onReintentar={gh.refresh}
              puedeCrear={puede(PERMISOS_SISTEMA.PERMISOS_LABORALES_CREAR)}
              puedeAprobar={puede(PERMISOS_SISTEMA.PERMISOS_LABORALES_APROBAR)}
              onCrear={gh.addPermiso}
              onCambiarEstado={gh.updateEstadoPermiso}
            />
          </TabsContent>
        )}

        {puedeVerFaltas && (
          <TabsContent value="faltas" className="mt-0">
            <FaltasPanel
              faltas={faltas}
              empleados={empleados}
              cargando={gh.loading}
              error={gh.errorFaltas}
              onReintentar={gh.refresh}
              puedeCrear={puede(PERMISOS_SISTEMA.FALTAS_CREAR)}
              onCrear={gh.addFalta}
            />
          </TabsContent>
        )}

        {puedeVerBiometrico && (
          <TabsContent value="marcaciones" className="mt-0">
            <BiometricoMarcacionesPanel />
          </TabsContent>
        )}

        {(puedeVerCargos || puedeVerInformacion) && (
          <TabsContent value="informacion" className="mt-0">
            <GestionInformacionPanel
              puedeVerCargos={puedeVerCargos}
              puedeGestionarCargos={puede(PERMISOS_SISTEMA.CARGOS_GESTIONAR)}
              puedeVerInformacion={puedeVerInformacion}
              puedeGestionarInformacion={puede(PERMISOS_SISTEMA.GESTION_INFORMACION_GESTIONAR)}
            />
          </TabsContent>
        )}
      </Tabs>

      <EmpleadoDetallesDialog
        empleado={gh.empleados.find((e) => e.id === detallesId) ?? null}
        onClose={() => setDetallesId(null)}
        permisos={permisosDetalles}
        cargos={cargos}
        opcionesSeguridadSocial={opcionesSeguridadSocial}
        onEditarCargoCorreo={gh.editarEmpleado}
      />
    </AppShell>
  );
}

function Indicador({
  etiqueta,
  valor,
  cargando,
}: {
  etiqueta: string;
  valor: number;
  cargando: boolean;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <dt className="text-xs font-medium text-slate-500">{etiqueta}</dt>
      <dd className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
        {cargando ? "…" : valor}
      </dd>
    </div>
  );
}
