/**
 * Contexto de una importación para la consulta con IA. Función PURA: recibe datos ya cargados
 * (por tenant, en importaciones-consulta-ia.ts) y devuelve el texto que se envía a Gemini.
 *
 * Qué NO se incluye, a propósito: archivos, rutas de archivos, evidencias adjuntas, NIT, costeos
 * ni expediente aduanero. Solo texto de datos de esta orden.
 */

export interface DatosConsultaIa {
  orden: {
    numeroOrden: string;
    codigo: string | null;
    estado: string;
    fechaOrden: Date;
    incoterm: string;
    lugarPactado: string | null;
    proveedor: string;
    paisOrigen: string;
    moneda: string;
    formaPago: string | null;
    condicionPago: string | null;
    valorEstimadoTotal: number;
    fechaRequeridaLlegada: Date | null;
    fechaEstimadaCierre: Date | null;
    fechaCierre: Date | null;
    responsable: string | null;
    observaciones: string | null;
  };
  items: {
    descripcion: string;
    referencia: string | null;
    unidadMedida: string | null;
    cantidad: number;
    valorUnitarioFob: number;
  }[];
  lotes: {
    blAwb: string;
    estado: string;
    naviera: string | null;
    forwarder: string | null;
    booking: string | null;
    buque: string | null;
    puertoOrigen: string;
    puertoDestino: string;
    fechaEmbarque: Date | null;
    fechaLlegadaEstimada: Date | null;
    fechaLlegadaReal: Date | null;
    etaTrackingActual: Date | null;
    estadoTracking: string;
    contenedores: { numero: string; ultimoEvento: string | null; ultimoEventoFecha: Date | null }[];
    hitos: { tipo: string; fecha: Date; origen: string; nota: string | null }[];
    documentos: { tipo: string; nombreOriginal: string; createdAt: Date }[];
  }[];
  actividades: {
    nombre: string;
    etapa: string;
    responsableTipo: string;
    responsableNombre: string | null;
    fechaLimite: Date | null;
    fechaReal: Date | null;
    estado: string;
    observacion: string | null;
  }[];
  novedades: {
    tipo: string;
    descripcion: string;
    origen: string;
    prioridad: string;
    estado: string;
    responsable: string | null;
    fechaDeteccion: Date;
    fechaResolucion: Date | null;
  }[];
  pagos: {
    concepto: string;
    valor: number;
    moneda: string;
    estado: string;
    fechaVencimiento: Date | null;
    fechaPago: Date | null;
    observaciones: string | null;
  }[];
  documentos: {
    nombreOriginal: string;
    tipo: string;
    origen: string | null;
    fecha: Date;
    clasificacion: string | null;
    datos: Record<string, string>;
    destinos: string[];
    ia: {
      estado: string;
      bl: string | null;
      confianza: number | null;
      requiereRevision: boolean;
      motivoRevision: string | null;
      discrepancias: { campo: string; reglas: string; ia: string }[];
    } | null;
  }[];
  /** Del más antiguo al más reciente. */
  historial: {
    fecha: Date;
    actor: string;
    accion: string;
    detalle: string | null;
    etapa: string | null;
    origen: string;
    responsable: string | null;
  }[];
  /** Del más antiguo al más reciente. */
  auditoria: { fecha: Date; accion: string; detalle: string }[];
}

export const MAX_CARACTERES_CONTEXTO = 60_000;
const MAX_VALOR = 300;

const corto = (v: string | null | undefined, max = MAX_VALOR): string => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};
const dia = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : "—");
const diaHora = (d: Date): string => d.toISOString().slice(0, 16).replace("T", " ");
const val = (v: string | null | undefined): string => (v && v.trim() ? corto(v) : "—");

/** Fecha de hoy en Colombia (la que ve la persona), para que la IA razone sobre vencimientos y retrasos. */
export function fechaHoyColombia(ahora: Date): string {
  return ahora.toLocaleDateString("sv-SE", { timeZone: "America/Bogota" });
}

function seccion(titulo: string, lineas: string[], vacio: string): string[] {
  return [`## ${titulo}`, ...(lineas.length > 0 ? lineas : [vacio]), ""];
}

export function construirContextoConsultaIa(
  d: DatosConsultaIa,
  ahora: Date,
  maxCaracteres = MAX_CARACTERES_CONTEXTO,
): string {
  const o = d.orden;
  const fijas: string[] = [
    `Fecha de hoy: ${fechaHoyColombia(ahora)} (hora de Colombia)`,
    "",
    ...seccion(
      "Orden",
      [
        `Número: ${o.numeroOrden}${o.codigo ? ` (código ${o.codigo})` : ""} · Estado: ${o.estado}`,
        `Proveedor: ${val(o.proveedor)} · País de origen: ${o.paisOrigen} · Incoterm: ${o.incoterm}${o.lugarPactado ? ` (${corto(o.lugarPactado)})` : ""}`,
        `Fecha de la orden: ${dia(o.fechaOrden)} · Llegada requerida: ${dia(o.fechaRequeridaLlegada)} · Cierre estimado: ${dia(o.fechaEstimadaCierre)} · Cierre real: ${dia(o.fechaCierre)}`,
        `Valor estimado: ${o.valorEstimadoTotal} ${o.moneda} · Forma de pago: ${val(o.formaPago)} · Condición: ${val(o.condicionPago)}`,
        `Responsable: ${val(o.responsable)}`,
        ...(o.observaciones ? [`Observaciones: ${corto(o.observaciones, 600)}`] : []),
      ],
      "Sin datos.",
    ),
    ...seccion(
      `Mercancía (${d.items.length} ítems)`,
      d.items.map(
        (i) =>
          `- ${corto(i.descripcion)}${i.referencia ? ` [${corto(i.referencia, 60)}]` : ""}: ${i.cantidad} ${i.unidadMedida ?? ""} × ${i.valorUnitarioFob} FOB`,
      ),
      "Sin ítems.",
    ),
    ...seccion(
      `Embarques (${d.lotes.length})`,
      d.lotes.flatMap((l) => [
        `- BL ${l.blAwb} · Estado: ${l.estado} · Naviera: ${val(l.naviera)} · Forwarder: ${val(l.forwarder)} · Booking: ${val(l.booking)} · Buque: ${val(l.buque)}`,
        `  Ruta: ${l.puertoOrigen} → ${l.puertoDestino} · Embarque: ${dia(l.fechaEmbarque)} · ETA proveedor: ${dia(l.fechaLlegadaEstimada)} · ETA tracking: ${dia(l.etaTrackingActual)} (tracking ${l.estadoTracking}) · Llegada real: ${dia(l.fechaLlegadaReal)}`,
        ...(l.contenedores.length > 0
          ? [
              `  Contenedores: ${l.contenedores
                .map(
                  (c) =>
                    `${c.numero}${c.ultimoEvento ? ` (${c.ultimoEvento} ${dia(c.ultimoEventoFecha)})` : ""}`,
                )
                .join(", ")}`,
            ]
          : []),
        ...(l.hitos.length > 0
          ? [
              `  Hitos: ${l.hitos
                .map(
                  (h) =>
                    `${h.tipo} ${dia(h.fecha)} (${h.origen}${h.nota ? `: ${corto(h.nota, 120)}` : ""})`,
                )
                .join("; ")}`,
            ]
          : ["  Hitos: ninguno registrado"]),
        `  Documentos del embarque: ${l.documentos.length > 0 ? l.documentos.map((x) => `${x.tipo} «${corto(x.nombreOriginal, 80)}»`).join("; ") : "ninguno"}`,
      ]),
      "Sin embarques.",
    ),
    ...seccion(
      `Actividades planificadas (${d.actividades.length})`,
      d.actividades.map(
        (a) =>
          `- ${corto(a.nombre)} [${a.etapa}] · ${a.estado} · responsable: ${a.responsableTipo}${a.responsableNombre ? ` ${corto(a.responsableNombre, 80)}` : ""} · límite ${dia(a.fechaLimite)} · real ${dia(a.fechaReal)}${a.observacion ? ` · ${corto(a.observacion, 160)}` : ""}`,
      ),
      "Sin actividades.",
    ),
    ...seccion(
      `Novedades (${d.novedades.length})`,
      d.novedades.map(
        (n) =>
          `- ${dia(n.fechaDeteccion)} [${n.tipo}] ${n.estado} · prioridad ${n.prioridad} · origen ${n.origen}${n.responsable ? ` · resp. ${corto(n.responsable, 80)}` : ""}: ${corto(n.descripcion)}${n.fechaResolucion ? ` (resuelta ${dia(n.fechaResolucion)})` : ""}`,
      ),
      "Sin novedades.",
    ),
    ...seccion(
      `Pagos (${d.pagos.length})`,
      d.pagos.map(
        (p) =>
          `- ${corto(p.concepto)}: ${p.valor} ${p.moneda} · ${p.estado} · vence ${dia(p.fechaVencimiento)} · pagado ${dia(p.fechaPago)}${p.observaciones ? ` · ${corto(p.observaciones, 160)}` : ""}`,
      ),
      "Sin pagos registrados.",
    ),
    ...seccion(
      `Documentos de la orden (${d.documentos.length})`,
      d.documentos.flatMap((x) => {
        const datos = Object.entries(x.datos)
          .map(([k, v]) => `${k}: ${corto(v, 120)}`)
          .join("; ");
        const ia = x.ia
          ? x.ia.estado === "ok"
            ? `IA propone BL ${x.ia.bl ?? "—"}${x.ia.confianza !== null ? ` (confianza ${Math.round(x.ia.confianza * 100)}%)` : ""}${x.ia.requiereRevision ? ` — pide revisión humana${x.ia.motivoRevision ? `: ${corto(x.ia.motivoRevision, 160)}` : ""}` : ""}${x.ia.discrepancias.length > 0 ? ` — discrepancias con las reglas: ${x.ia.discrepancias.map((c) => `${c.campo} (reglas «${corto(c.reglas, 60)}» vs IA «${corto(c.ia, 60)}»)`).join("; ")}` : ""}`
            : "lectura IA con error"
          : "sin lectura IA";
        return [
          `- «${corto(x.nombreOriginal, 100)}» (${x.origen === "correo" ? "llegó por correo" : "subido a mano"} ${dia(x.fecha)}) · tipo: ${x.clasificacion ?? x.tipo}`,
          ...(datos ? [`  Datos leídos: ${datos}`] : []),
          ...(x.destinos.length > 0
            ? [`  Quedó en: ${x.destinos.map((t) => corto(t, 160)).join(" | ")}`]
            : []),
          `  ${ia}`,
        ];
      }),
      "Sin documentos.",
    ),
  ];

  const base = fijas.join("\n");
  let restante = Math.max(0, maxCaracteres - base.length - 400);

  const lineaHistorial = (h: DatosConsultaIa["historial"][number]) =>
    `- ${diaHora(h.fecha)} · ${h.actor}${h.responsable ? ` (resp.: ${corto(h.responsable, 60)})` : ""} · ${h.etapa ?? "—"} · ${corto(h.accion, 200)}${h.detalle ? ` — ${corto(h.detalle, 240)}` : ""}${h.origen === "Manual" ? " [registro manual]" : ""}`;
  const lineaAuditoria = (a: DatosConsultaIa["auditoria"][number]) =>
    `- ${diaHora(a.fecha)} · ${corto(a.accion, 80)}: ${corto(a.detalle, 240)}`;

  // Se conservan los eventos MÁS RECIENTES que quepan (el pasado lejano es lo primero que se recorta).
  const tomarRecientes = <T>(items: T[], formato: (x: T) => string, presupuesto: number) => {
    const elegidas: string[] = [];
    let usado = 0;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const l = formato(items[i]);
      if (usado + l.length + 1 > presupuesto) break;
      elegidas.unshift(l);
      usado += l.length + 1;
    }
    return elegidas;
  };

  const presupuestoAuditoria = Math.floor(restante * 0.2);
  const lineasHistorial = tomarRecientes(
    d.historial,
    lineaHistorial,
    restante - presupuestoAuditoria,
  );
  restante -= lineasHistorial.join("\n").length;
  const lineasAuditoria = tomarRecientes(
    d.auditoria,
    lineaAuditoria,
    Math.max(presupuestoAuditoria, restante),
  );

  const nota = (mostradas: number, total: number) =>
    mostradas < total
      ? [
          `(Se muestran los ${mostradas} más recientes de ${total}; los anteriores se omitieron por tamaño.)`,
        ]
      : [];

  return [
    base,
    ...seccion(
      `Historial de la importación (${d.historial.length} eventos, del más antiguo al más reciente)`,
      [...nota(lineasHistorial.length, d.historial.length), ...lineasHistorial],
      "Sin eventos.",
    ),
    ...seccion(
      `Registro de auditoría del sistema (${d.auditoria.length})`,
      [...nota(lineasAuditoria.length, d.auditoria.length), ...lineasAuditoria],
      "Sin registros.",
    ),
  ].join("\n");
}
