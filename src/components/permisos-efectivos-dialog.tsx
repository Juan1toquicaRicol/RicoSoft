import { useEffect, useMemo, useState } from "react";
import { fetchAuth } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

interface PermisoEfectivo {
  codigo: string;
  nombre: string;
  moduloNombre: string;
  areaNombre: string;
  origen: "superadmin" | "rol" | "directo";
}
interface Detalle {
  activo: boolean;
  isSuperadmin: boolean;
  rol: { id: string; nombre: string; activo: boolean } | null;
  efectivos: PermisoEfectivo[];
  revocados: { codigo: string; nombre: string }[];
}

const ETIQUETA_ORIGEN: Record<PermisoEfectivo["origen"], string> = {
  superadmin: "Superadmin",
  rol: "Por rol",
  directo: "Directo",
};

/** Qué puede hacer un usuario en la empresa activa y de dónde viene cada permiso. */
export function PermisosEfectivosDialog({
  usuario,
  onClose,
}: {
  usuario: { id: string; nombre: string } | null;
  onClose: () => void;
}) {
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!usuario) return;
    let cancelado = false;
    setDetalle(null);
    setError("");
    fetchAuth(`/usuarios/${usuario.id}/permisos-efectivos`)
      .then((d) => !cancelado && setDetalle(d))
      .catch(
        (e: unknown) =>
          !cancelado && setError(e instanceof Error ? e.message : "No se pudo cargar."),
      );
    return () => {
      cancelado = true;
    };
  }, [usuario]);

  const porArea = useMemo(() => {
    const mapa = new Map<string, PermisoEfectivo[]>();
    for (const p of detalle?.efectivos ?? []) {
      mapa.set(p.areaNombre, [...(mapa.get(p.areaNombre) ?? []), p]);
    }
    return Array.from(mapa.entries());
  }, [detalle]);

  return (
    <Dialog open={!!usuario} onOpenChange={(abierto) => !abierto && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Permisos efectivos</DialogTitle>
          <DialogDescription>
            {usuario?.nombre}
            {detalle?.rol ? ` · Rol: ${detalle.rol.nombre}` : ""}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-estado-danger-fg">{error}</p>}
        {!detalle && !error && <BloqueCargando etiqueta="Cargando…" />}
        {detalle && (
          <div className="space-y-4">
            {!detalle.activo && (
              <p className="text-sm font-semibold text-slate-900">
                Usuario inactivo: no tiene ningún permiso.
              </p>
            )}
            {detalle.rol && !detalle.rol.activo && (
              <p className="text-sm text-slate-700">
                Su rol está desactivado, por eso no concede permisos.
              </p>
            )}
            {detalle.activo && detalle.efectivos.length === 0 && (
              <p className="text-sm text-slate-500">Sin permisos.</p>
            )}
            {porArea.map(([area, permisos]) => (
              <div key={area}>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                  {area}
                </p>
                <ul className="space-y-1">
                  {permisos.map((p) => (
                    <li key={p.codigo} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-700">{p.nombre}</span>
                      <Badge variant="outline" className="text-xs">
                        {ETIQUETA_ORIGEN[p.origen]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {detalle.revocados.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Revocados (el rol los daría)
                </p>
                <ul className="space-y-1 text-xs text-slate-600">
                  {detalle.revocados.map((r) => (
                    <li key={r.codigo}>{r.nombre}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
