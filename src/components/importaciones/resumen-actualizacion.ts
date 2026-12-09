/** Resultado del refresco de datos que el servidor hace al pulsar "Consultar estado". */
export interface ActualizacionesOrden {
  ia: { estado: string; procesados: number; ok: number; errores: number };
  tracking: { estado: string; sincronizados: number; errores: number; cambiosEta: number };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Líneas legibles de lo que se actualizó (o por qué no se pudo). */
export function lineasActualizacion(a: ActualizacionesOrden | null | undefined): string[] {
  if (!a) return [];
  const lineas: string[] = [];

  switch (a.ia.estado) {
    case "ok":
      lineas.push(
        a.ia.procesados === 0
          ? "IA: no hay documentos pendientes de leer."
          : `IA: ${plural(a.ia.ok, "documento leído", "documentos leídos")}${
              a.ia.errores > 0 ? `, ${plural(a.ia.errores, "con error", "con error")}` : ""
            }.`,
      );
      break;
    case "apagada":
      lineas.push("IA: apagada.");
      break;
    case "sin_permiso":
      lineas.push("IA: tu rol no puede leer documentos con IA.");
      break;
    default:
      lineas.push("IA: no se pudo ejecutar.");
  }

  switch (a.tracking.estado) {
    case "ok": {
      const t = a.tracking;
      lineas.push(
        `Tracking marítimo: ${plural(t.sincronizados, "embarque sincronizado", "embarques sincronizados")}` +
          (t.cambiosEta > 0
            ? `, ${plural(t.cambiosEta, "con nueva fecha de llegada", "con nueva fecha de llegada")}`
            : "") +
          (t.errores > 0 ? `, ${plural(t.errores, "con error", "con error")}` : "") +
          ".",
      );
      break;
    }
    case "sin_embarques":
      lineas.push("Tracking marítimo: no hay embarques en camino con buque o contenedor.");
      break;
    case "bloqueada":
      lineas.push("Tracking marítimo: el proveedor simulado no está permitido en este entorno.");
      break;
    case "sin_permiso":
      lineas.push("Tracking marítimo: tu rol no puede sincronizarlo.");
      break;
    default:
      lineas.push("Tracking marítimo: no se pudo sincronizar.");
  }
  return lineas;
}
