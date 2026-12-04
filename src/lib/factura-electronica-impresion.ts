import type { DetalleFacturaSiesa } from "@/hooks/use-creditos";

/**
 * Representación imprimible de la factura electrónica, armada SOLO con datos que Siesa
 * tiene (certificación DIAN + líneas + totales + retenciones). No es el PDF oficial de
 * Siesa: no inventa razón social, resolución ni otros datos que no estén en la base.
 */
export interface DatosImpresionFactura {
  detalle: DetalleFacturaSiesa;
  /** "FVE FV-32413" tal como se identifica en Siesa; opcional. */
  numeroSiesa?: string | null;
  clienteNombre?: string | null;
  clienteNit?: string | null;
  /** QR ya generado (data URL); si falta, se imprime solo la URL de verificación. */
  qrDataUrl?: string | null;
}

const escapar = (v: unknown): string =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

const dinero = (n: number | null | undefined): string =>
  `$ ${(n ?? 0).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;

/** Solo se admite una URL https de la DIAN como enlace de verificación. */
const urlSegura = (u: string | null | undefined): string | null =>
  u && /^https:\/\/[\w.-]*dian\.gov\.co\//i.test(u) ? u : null;

export function construirHtmlFacturaElectronica(d: DatosImpresionFactura): string {
  const { detalle } = d;
  const fe = detalle.facturaElectronica ?? null;
  const urlQr = urlSegura(fe?.urlQr);
  const neto = detalle.neto ?? 0;
  const retenciones = detalle.retenciones ?? 0;
  const aCobrar = detalle.cuentasPorCobrar ?? neto - retenciones;
  const lineas = detalle.lineas ?? [];

  const filas = lineas
    .map(
      (l) => `<tr>
        <td>${escapar(l.referencia ?? "—")}</td>
        <td>${escapar(l.descripcion ?? "—")}</td>
        <td>${escapar(l.unidadMedida ?? "—")}</td>
        <td>${escapar(l.lote ?? "—")}</td>
        <td class="n">${escapar(l.cantidad.toLocaleString("es-CO"))}</td>
        <td class="n">${escapar(dinero(l.precioUnitario))}</td>
        <td class="n">${escapar(dinero(l.descuento))}</td>
        <td class="n">${escapar(dinero(l.impuestos))}</td>
        <td class="n">${escapar(dinero(l.neto))}</td>
      </tr>`,
    )
    .join("");

  const bloqueFe = fe
    ? `<div class="fe">
        <div>
          <p><b>Factura electrónica de venta:</b> ${escapar(fe.numero ?? "—")}</p>
          <p><b>Fecha y hora:</b> ${escapar(fe.fecha ?? "—")} ${escapar(fe.hora ?? "")}</p>
          <p><b>NIT emisor:</b> ${escapar(fe.nitEmisor ?? "—")} &nbsp; <b>NIT adquirente:</b> ${escapar(fe.nitAdquirente ?? "—")}</p>
          <p><b>Estado DIAN (certificador):</b> ${escapar(fe.rechazada ? `Rechazada${fe.motivoRechazo ? `: ${fe.motivoRechazo}` : ""}` : (fe.mensaje ?? "—"))}</p>
          <p class="cufe"><b>CUFE:</b> ${escapar(fe.cufe ?? "—")}</p>
          ${urlQr ? `<p class="cufe"><b>Verificación:</b> ${escapar(urlQr)}</p>` : ""}
        </div>
        ${d.qrDataUrl ? `<img class="qr" alt="QR de verificación DIAN" src="${escapar(d.qrDataUrl)}" />` : ""}
      </div>`
    : `<p class="aviso">Siesa no tiene registro de factura electrónica para este documento.</p>`;

  const cliente = [d.clienteNombre, d.clienteNit].filter(Boolean).join(" · ");

  return `<!doctype html><html lang="es"><head><meta charset="utf-8" />
<title>Factura ${escapar(fe?.numero ?? d.numeroSiesa ?? "")}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;font-size:11px;margin:16mm}
  h1{font-size:16px;margin:0 0 4px}
  p{margin:2px 0}
  .fe{display:flex;justify-content:space-between;gap:16px;border:1px solid #cbd5e1;padding:8px;margin:10px 0}
  .qr{width:110px;height:110px}
  .cufe{word-break:break-all;font-size:9px}
  .aviso{border:1px solid #cbd5e1;padding:8px;margin:10px 0;color:#475569}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th,td{border-bottom:1px solid #e2e8f0;padding:4px 6px;text-align:left}
  th{background:#f1f5f9;font-size:9px;text-transform:uppercase}
  .n{text-align:right;white-space:nowrap}
  .tot{margin-left:auto;width:260px;margin-top:10px}
  .tot div{display:flex;justify-content:space-between;padding:2px 0}
  .tot .g{border-top:2px solid #0f172a;font-weight:700}
  .pie{margin-top:14px;font-size:9px;color:#64748b}
</style></head><body>
<h1>Factura de venta ${escapar(d.numeroSiesa ?? "")}</h1>
${cliente ? `<p><b>Cliente:</b> ${escapar(cliente)}</p>` : ""}
${bloqueFe}
<table><thead><tr><th>Ref.</th><th>Descripción</th><th>UM</th><th>Lote</th><th class="n">Cant.</th><th class="n">Precio</th><th class="n">Dscto.</th><th class="n">IVA</th><th class="n">Total</th></tr></thead>
<tbody>${filas || `<tr><td colspan="9">La factura no tiene líneas de producto.</td></tr>`}</tbody></table>
<div class="tot">
  <div><span>Subtotal</span><span>${escapar(dinero(detalle.bruto))}</span></div>
  <div><span>Descuento</span><span>${escapar(dinero(detalle.descuento))}</span></div>
  <div><span>Impuestos</span><span>${escapar(dinero(detalle.impuestos))}</span></div>
  <div><span>Total</span><span>${escapar(dinero(neto))}</span></div>
  <div><span>Retenciones</span><span>- ${escapar(dinero(retenciones))}</span></div>
  <div class="g"><span>Total a cobrar</span><span>${escapar(dinero(aCobrar))}</span></div>
</div>
<p class="pie">Representación de la factura con los datos de Siesa. El documento válido ante la DIAN es el comprobante electrónico certificado; verifícalo con el CUFE o el QR.</p>
</body></html>`;
}

/** Abre la representación en una ventana nueva y lanza la impresión del navegador. */
export function imprimirFacturaElectronica(d: DatosImpresionFactura): boolean {
  const ventana = window.open("", "_blank", "width=900,height=1000");
  if (!ventana) return false;
  ventana.document.open();
  ventana.document.write(construirHtmlFacturaElectronica(d));
  ventana.document.close();
  ventana.focus();
  // Da tiempo a que cargue el QR (data URL) antes de imprimir.
  ventana.setTimeout(() => ventana.print(), 300);
  return true;
}
