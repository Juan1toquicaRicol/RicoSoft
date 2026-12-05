import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Search } from "lucide-react";
import { useSession } from "@/lib/session-context";
import { hasPermission } from "@/lib/session";
import {
  GRUPOS_CONFIGURACION,
  filtrarSecciones,
  seccionesVisibles,
} from "@/lib/configuracion-secciones";

/**
 * Contenido del menú lateral cuando se está dentro de /configuracion: sustituye
 * a los módulos y conserva la misma distribución y estilo del menú principal.
 * Las secciones salen de lib/configuracion-secciones.ts (misma fuente que el
 * redirector y el guard por sub-ruta).
 */
export function MenuConfiguracion({ pathname }: { pathname: string }) {
  const { user } = useSession();
  const [consulta, setConsulta] = useState("");
  const visibles = useMemo(() => seccionesVisibles((p) => hasPermission(user, p)), [user]);
  const filtradas = useMemo(() => filtrarSecciones(visibles, consulta), [visibles, consulta]);

  return (
    <>
      <Link
        to="/"
        className="mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-black hover:bg-slate-100"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Volver a módulos</span>
      </Link>

      <div className="relative mb-3 px-1">
        <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Buscar sección..."
          aria-label="Buscar sección de configuración"
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-900"
        />
      </div>

      {GRUPOS_CONFIGURACION.map((grupo) => {
        const items = filtradas.filter((s) => s.grupo === grupo.clave);
        if (items.length === 0) return null;
        return (
          <div key={grupo.clave}>
            <div className="my-3 h-px bg-gradient-to-r from-transparent via-slate-200 to-transparent" />
            <div className="mb-3 space-y-1">
              <div className="text-[10px] uppercase font-bold text-black px-3 pb-2 tracking-wider">
                {grupo.nombre}
              </div>
              {items.map((s) => (
                <Link
                  key={s.to}
                  to={s.to}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
                    pathname.startsWith(s.to)
                      ? "bg-blue-50 text-blue-800 font-semibold border border-blue-100"
                      : "hover:bg-slate-100 text-black border border-transparent"
                  }`}
                >
                  <s.icon className="h-4 w-4" />
                  <span>{s.label}</span>
                </Link>
              ))}
            </div>
          </div>
        );
      })}
      {filtradas.length === 0 && (
        <p className="px-3 text-xs text-slate-500">
          {visibles.length === 0
            ? "No tienes secciones de configuración habilitadas."
            : "Ninguna sección coincide con la búsqueda."}
        </p>
      )}
    </>
  );
}
