import { validarPrecisionDecimales } from "@/components/importaciones/validacion-precision-orden";
import { erroresFechaRequerida } from "@/components/importaciones/validacion-fechas-orden";
import {
  type ItemFormulario,
  type FormularioOrden,
  type Verificacion,
} from "@/components/importaciones/nueva-orden/formulario";

/**
 * Revisión de la orden antes de crearla: errores (bloquean), advertencias (no bloquean) y
 * recomendaciones. Función pura sobre el estado del formulario.
 */
export function verificarOrden({
  form,
  items,
  proveedorNoCatalogado,
  trmDifiereMucho,
  diferenciaTrm,
}: {
  form: FormularioOrden;
  items: ItemFormulario[];
  proveedorNoCatalogado: boolean;
  trmDifiereMucho: boolean;
  diferenciaTrm: number;
}) {
  const err: Verificacion[] = [];
  const adv: Verificacion[] = [];
  const rec: Verificacion[] = [];

  if (!form.fechaOrden) err.push({ texto: "Falta la fecha de la orden.", etapa: 1 });
  if (!form.proveedorId && !proveedorNoCatalogado) {
    err.push({
      texto: 'Selecciona un proveedor catalogado o marca "No catalogado / proveedor externo".',
      etapa: 1,
    });
  }
  if (proveedorNoCatalogado && !form.proveedorExtranjero.trim()) {
    err.push({ texto: "Falta el nombre del proveedor no catalogado.", etapa: 1 });
  }
  if (!form.paisOrigen) err.push({ texto: "Falta el país de origen de la mercancía.", etapa: 1 });
  if (!Number.isFinite(form.trmPactada) || form.trmPactada <= 0) {
    err.push({ texto: "La tasa de cambio pactada debe ser mayor a cero.", etapa: 1 });
  }
  if (items.length === 0) err.push({ texto: "La orden debe tener al menos un ítem.", etapa: 2 });
  items.forEach((it, idx) => {
    if (!it.descripcion.trim())
      err.push({ texto: `Ítem ${idx + 1}: falta la descripción.`, etapa: 2 });
    if (!it.unidadMedida)
      err.push({ texto: `Ítem ${idx + 1}: falta la unidad comercial.`, etapa: 2 });
    if (!(Number(it.cantidad) > 0))
      err.push({ texto: `Ítem ${idx + 1}: la cantidad debe ser mayor a cero.`, etapa: 2 });
    if (Number(it.valorUnitarioFob) < 0)
      err.push({ texto: `Ítem ${idx + 1}: el FOB unitario no puede ser negativo.`, etapa: 2 });
    if (it.pesoKg != null && Number(it.pesoKg) < 0)
      err.push({ texto: `Ítem ${idx + 1}: el peso no puede ser negativo.`, etapa: 2 });
  });
  // Precisión (step 0.01): el navegador solo valida los inputs montados, y con
  // las etapas solo está montada la visible; se revisa sobre el estado de TODOS
  // los campos para que ningún valor rechazado antes pueda guardarse.
  validarPrecisionDecimales({ trmPactada: form.trmPactada, items }).forEach((p) =>
    err.push({ texto: p.texto, etapa: p.etapa, campoId: p.campoId, focoId: p.campoId }),
  );
  erroresFechaRequerida(form.fechaRequeridaLlegada, form.fechaOrden).forEach((e) => err.push(e));

  if (!form.lugarPactado.trim()) {
    adv.push({ texto: "No indicaste el lugar pactado del Incoterm.", etapa: 1 });
  }
  if (trmDifiereMucho) {
    adv.push({
      texto: `La tasa pactada difiere ${(diferenciaTrm * 100).toFixed(1)}% de la oficial del día.`,
      etapa: 1,
    });
  }
  if (!form.formaPago) adv.push({ texto: "No seleccionaste una forma de pago.", etapa: 1 });
  if (!form.fechaRequeridaLlegada)
    adv.push({ texto: "No indicaste una fecha requerida de llegada.", etapa: 3 });
  if (!form.responsableId)
    adv.push({ texto: "No asignaste un responsable de la importación.", etapa: 3 });

  if (!form.observaciones.trim())
    rec.push({ texto: "Puedes agregar observaciones para el equipo de logística.", etapa: 3 });
  if (items.some((it) => !it.referencia?.trim())) {
    rec.push({ texto: "Algunos ítems no tienen referencia interna.", etapa: 2 });
  }
  if (items.some((it) => !it.referenciaProveedor?.trim())) {
    rec.push({
      texto:
        "Algunos ítems no tienen la referencia del proveedor (útil para la Bandeja Inteligente).",
      etapa: 2,
    });
  }

  return { errores: err, advertencias: adv, recomendaciones: rec };
}
