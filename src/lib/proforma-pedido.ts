/** Edición de la proforma creada desde un pedido: validación y cuerpo de la petición. */

export interface LineaEdicionProforma {
  id: string;
  descripcion: string;
  /** Texto del campo; se convierte al guardar. */
  cantidad: string;
}

export interface RetencionesEdicion {
  aplicaRetencion: boolean;
  retencionPct: string;
  aplicaRetencionIva: boolean;
  retencionIvaPct: string;
  aplicaIca: boolean;
  icaPct: string;
}

const esPorcentajeValido = (texto: string) => {
  const n = Number(texto);
  return texto.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100;
};

/** Mensajes de error; lista vacía = se puede guardar. */
export function validarEdicionProforma(
  lineas: LineaEdicionProforma[],
  retenciones: RetencionesEdicion,
): string[] {
  const errores: string[] = [];
  lineas.forEach((l) => {
    const n = Number(l.cantidad);
    if (l.cantidad.trim() === "" || !Number.isFinite(n) || n <= 0) {
      errores.push(`La cantidad de ${l.descripcion} debe ser mayor a cero.`);
    }
  });
  const porcentajes: [string, string][] = [
    ["la retención en la fuente", retenciones.retencionPct],
    ["la retención de IVA", retenciones.retencionIvaPct],
    ["el ICA", retenciones.icaPct],
  ];
  for (const [nombre, valor] of porcentajes) {
    if (!esPorcentajeValido(valor)) errores.push(`Revisa el porcentaje de ${nombre} (0 a 100).`);
  }
  return errores;
}

/** Cuerpo de PATCH /comercial/pedidos/:id/proforma. Asume una validación previa. */
export function cuerpoEdicionProforma(
  lineas: LineaEdicionProforma[],
  retenciones: RetencionesEdicion,
) {
  return {
    retenciones: {
      aplicaRetencion: retenciones.aplicaRetencion,
      retencionPct: Number(retenciones.retencionPct),
      aplicaRetencionIva: retenciones.aplicaRetencionIva,
      retencionIvaPct: Number(retenciones.retencionIvaPct),
      aplicaIca: retenciones.aplicaIca,
      icaPct: Number(retenciones.icaPct),
    },
    items: lineas.map((l) => ({ id: l.id, cantidad: Number(l.cantidad) })),
  };
}
