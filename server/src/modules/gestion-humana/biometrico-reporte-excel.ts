import { crearXlsx, type Celda, type Estilo, type Hoja } from "../../lib/xlsx-escritor";
import { formatoDuracion, TURNOS, type Jornada, type Marca } from "./biometrico-asistencia";

export interface PersonaReporte {
  externalUserId: string;
  nombre: string;
  /** Vacíos si el usuario del reloj no está asociado a un colaborador de RicoSoft. */
  cargo: string;
  area: string;
  jornadas: Jornada[];
  /** Marcas crudas dentro del rango pedido. */
  marcas: Marca[];
}

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

// Excel cuenta días desde 1899-12-30; las horas ya son "hora de pared" en UTC.
const serialExcel = (d: Date) => d.getTime() / 86_400_000 + 25569;
const serialDia = (fecha: string) => serialExcel(new Date(`${fecha}T00:00:00Z`));
const fechaCorta = (fecha: string) => fecha.split("-").reverse().join("/");

const t = (valor: string, estilo: Estilo = "texto"): Celda => ({ valor, estilo });
const n = (valor: number, estilo: Estilo = "numero"): Celda => ({ valor, estilo });
const duracion = (minutos: number, estilo: Estilo = "duracion"): Celda => ({
  valor: minutos / 1440,
  estilo,
});
const hora = (d: Date | null): Celda => ({
  valor: d ? serialExcel(d) % 1 : "",
  estilo: "hora",
});

export interface Totales {
  dias: number;
  trabajado: number;
  debe: number;
  diasConDeuda: number;
  tiempoDeMas: number;
  incompletos: number;
}

export function sumarJornadas(jornadas: Jornada[]): Totales {
  const completas = jornadas.filter((j) => j.completa);
  const suma = (campo: "trabajado" | "debe" | "tiempoDeMas") =>
    completas.reduce((total, j) => total + j[campo], 0);
  return {
    dias: completas.length,
    trabajado: suma("trabajado"),
    debe: suma("debe"),
    diasConDeuda: completas.filter((j) => j.debe > 0).length,
    tiempoDeMas: suma("tiempoDeMas"),
    incompletos: jornadas.length - completas.length,
  };
}

function encabezado(titulo: string, periodo: string, columnas: string[]): Celda[][] {
  return [[t(titulo, "titulo")], [{ valor: periodo }], [], columnas.map((c) => t(c, "encabezado"))];
}

function hojaResumen(personas: PersonaReporte[], periodo: string): Hoja {
  const filas = encabezado("Resumen de asistencia por colaborador", periodo, [
    "ID reloj",
    "Colaborador",
    "Cargo",
    "Área",
    "Días completos",
    "Horas trabajadas",
    "Tiempo que debe",
    "Días que quedó debiendo",
    "Días sin entrada o salida",
  ]);
  for (const p of personas) {
    const s = sumarJornadas(p.jornadas);
    filas.push([
      t(p.externalUserId),
      t(p.nombre),
      t(p.cargo),
      t(p.area),
      n(s.dias),
      duracion(s.trabajado),
      duracion(s.debe, s.debe > 0 ? "duracionDeuda" : "duracion"),
      n(s.diasConDeuda),
      n(s.incompletos),
    ]);
  }
  return {
    nombre: "Resumen",
    anchos: [10, 34, 22, 20, 15, 17, 17, 23, 25],
    filas,
    filaEncabezado: 4,
  };
}

function hojaDiaPorDia(personas: PersonaReporte[], periodo: string): Hoja {
  const filas = encabezado("Diagnóstico día por día", periodo, [
    "Colaborador",
    "Cargo",
    "Área",
    "Fecha",
    "Día",
    "Turno",
    "Entró",
    "Salió",
    "Llegó tarde",
    "Salió antes",
    "Tiempo de más",
    "Debe",
    "Horas trabajadas",
    "Diagnóstico",
  ]);
  for (const p of personas) {
    for (const j of p.jornadas) {
      const textoDiagnostico: Estilo = !j.completa
        ? "textoRevisar"
        : j.debe > 0
          ? "textoDeuda"
          : "texto";
      filas.push([
        t(p.nombre),
        t(p.cargo),
        t(p.area),
        n(serialDia(j.fecha), "fecha"),
        t(DIAS[new Date(`${j.fecha}T00:00:00Z`).getUTCDay()]),
        t(j.turno?.nombre ?? ""),
        hora(j.entrada),
        hora(j.salida),
        duracion(j.llegoTarde),
        duracion(j.salioAntes),
        duracion(j.tiempoDeMas),
        duracion(j.debe, j.debe > 0 ? "duracionDeuda" : "duracion"),
        duracion(j.trabajado),
        t(j.diagnostico, textoDiagnostico),
      ]);
    }
    const s = sumarJornadas(p.jornadas);
    const vacia = t("", "totalTexto");
    filas.push([
      t(`TOTAL ${p.nombre}`, "totalTexto"),
      vacia,
      vacia,
      vacia,
      vacia,
      vacia,
      vacia,
      vacia,
      vacia,
      vacia,
      vacia,
      duracion(s.debe, "totalDuracion"),
      duracion(s.trabajado, "totalDuracion"),
      t(
        `${s.dias} días completos. Trabajó ${formatoDuracion(s.trabajado)}. Debe ${formatoDuracion(s.debe)}.` +
          (s.incompletos ? ` ${s.incompletos} día(s) por revisar.` : ""),
        "totalTexto",
      ),
    ]);
  }
  return {
    nombre: "Día por día",
    anchos: [32, 18, 16, 12, 11, 25, 8, 8, 12, 12, 15, 9, 17, 70],
    filas,
    filaEncabezado: 4,
  };
}

function hojaMarcaciones(personas: PersonaReporte[], periodo: string): Hoja {
  const filas = encabezado("Marcaciones tal como las registró el reloj", periodo, [
    "ID reloj",
    "Colaborador",
    "Cargo",
    "Área",
    "Fecha",
    "Hora",
    "Botón marcado",
  ]);
  const botones: Record<number, string> = { 0: "Entrada", 2: "Break", 3: "Salida" };
  for (const p of personas) {
    for (const m of p.marcas) {
      filas.push([
        t(p.externalUserId),
        t(p.nombre),
        t(p.cargo),
        t(p.area),
        n(Math.floor(serialExcel(m.hora)), "fecha"),
        hora(m.hora),
        t(botones[m.checkType] ?? "Otro"),
      ]);
    }
  }
  return {
    nombre: "Marcaciones",
    anchos: [10, 34, 22, 20, 12, 8, 16],
    filas,
    filaEncabezado: 4,
  };
}

function hojaReglas(): Hoja {
  const lineas = [
    "El turno de cada día se detecta por la hora de entrada: se usa el horario que empieza más cerca.",
    `Turnos que se reconocen: ${TURNOS.map((x) => x.nombre).join(" · ")}.`,
    "Debe = lo que llegó tarde + lo que salió antes − el tiempo de más de ese mismo día (llegar antes o salir después). Nunca es menor que cero.",
    "El tiempo de más de un día no descuenta lo que se debe de otro día.",
    "Horas trabajadas = tiempo entre la entrada y la salida, menos 1 hora de almuerzo.",
    "Los días sin entrada o sin salida no suman horas ni deuda: aparecen en amarillo para revisarlos.",
    "No se tienen en cuenta festivos, permisos, vacaciones ni incapacidades.",
    "Cargo y área solo aparecen si el usuario del reloj está asociado a un colaborador en Gestión Humana.",
  ];
  return {
    nombre: "Cómo se calcula",
    anchos: [150],
    filas: [[t("Cómo se calcula", "titulo")], [], ...lineas.map((l) => [t(l)])],
  };
}

export function construirReporteAsistencia(
  personas: PersonaReporte[],
  desde: string,
  hasta: string,
): Buffer {
  const periodo = `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
  return crearXlsx([
    hojaResumen(personas, periodo),
    hojaDiaPorDia(personas, periodo),
    hojaMarcaciones(personas, periodo),
    hojaReglas(),
  ]);
}
