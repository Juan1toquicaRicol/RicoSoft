import { useState } from "react";
import { compararPermisos } from "@/lib/comparar-roles";

interface RolComparable {
  id: string;
  nombre: string;
  permisos: string[];
}

/** Compara dos roles: qué tiene solo cada uno y cuántos comparten. */
export function ComparadorRoles({
  roles,
  nombrePermiso,
}: {
  roles: RolComparable[];
  nombrePermiso: (codigo: string) => string;
}) {
  const [idA, setIdA] = useState("");
  const [idB, setIdB] = useState("");
  const rolA = roles.find((r) => r.id === idA);
  const rolB = roles.find((r) => r.id === idB);
  const dif = rolA && rolB ? compararPermisos(rolA.permisos, rolB.permisos) : null;

  const selector = (valor: string, onChange: (v: string) => void, etiqueta: string) => (
    <select
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      aria-label={etiqueta}
      className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
    >
      <option value="">{etiqueta}</option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          {r.nombre}
        </option>
      ))}
    </select>
  );

  const columna = (titulo: string, codigos: string[]) => (
    <div className="rounded-md border border-slate-200 bg-white p-3">
      <p className="mb-2 text-xs font-semibold text-slate-700">
        {titulo} ({codigos.length})
      </p>
      {codigos.length === 0 ? (
        <p className="text-xs text-slate-400">Ninguno</p>
      ) : (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-xs text-slate-600">
          {codigos.map((c) => (
            <li key={c}>{nombrePermiso(c)}</li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        {selector(idA, setIdA, "Rol A")}
        {selector(idB, setIdB, "Rol B")}
      </div>
      {dif && rolA && rolB ? (
        <div className="grid gap-3 md:grid-cols-3">
          {columna(`Solo ${rolA.nombre}`, dif.soloA)}
          {columna("En común", dif.comunes)}
          {columna(`Solo ${rolB.nombre}`, dif.soloB)}
        </div>
      ) : (
        <p className="text-xs text-slate-500">Elige dos roles para ver sus diferencias.</p>
      )}
    </div>
  );
}
