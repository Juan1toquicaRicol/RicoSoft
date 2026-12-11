import { money, formatCantidadPeso } from "@/lib/data";

/** Totales de la orden, visibles en todas las etapas. */
export function ResumenLateral({
  fobTotal,
  pesoTotalKg,
  estimadoCop,
  moneda,
  cantidadItems,
}: {
  fobTotal: number;
  pesoTotalKg: number;
  estimadoCop: number;
  moneda: string;
  cantidadItems: number;
}) {
  return (
    <aside
      aria-label="Resumen de la orden"
      className="panel rounded-lg border border-slate-200 bg-white shadow-2xs lg:sticky lg:top-4"
    >
      <h2 className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900">
        Resumen de la orden
      </h2>
      <dl className="space-y-3 px-4 py-3 text-xs">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-600">FOB total</dt>
          <dd className="font-bold text-slate-900">{money(fobTotal, moneda)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-600">Peso total</dt>
          <dd className="font-bold text-slate-900">{formatCantidadPeso(pesoTotalKg, "KG")}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-600">Estimado COP</dt>
          <dd className="font-bold text-blue-800">{money(estimadoCop, "COP")}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-600">Ítems</dt>
          <dd className="font-bold text-slate-900">{cantidadItems}</dd>
        </div>
      </dl>
      <p className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
        Estimado en COP = FOB total × tasa de cambio pactada, sin flete, seguro, arancel ni
        nacionalización todavía (eso se calcula al liquidar cada lote).
      </p>
    </aside>
  );
}
