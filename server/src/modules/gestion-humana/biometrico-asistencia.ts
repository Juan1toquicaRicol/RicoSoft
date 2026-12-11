/**
 * Análisis de asistencia a partir de las marcaciones crudas del reloj. Funciones
 * puras: no leen base de datos ni modifican las marcaciones.
 *
 * Las horas son "hora de pared" guardadas como UTC (ver crosschex.mapper), por
 * eso se leen siempre con los métodos getUTC*.
 *
 * Reglas aprobadas por el responsable (2026-12-10):
 *  - El turno de cada día se detecta por la hora de entrada.
 *  - Se descuenta 1 hora de almuerzo a todos.
 *  - El tiempo de más del mismo día compensa lo que se debe.
 */

export const MINUTOS_ALMUERZO = 60;

export interface Turno {
  nombre: string;
  /** Minutos desde medianoche. Si `fin` <= `inicio`, termina al día siguiente. */
  inicio: number;
  fin: number;
}

const hm = (h: number, m = 0) => h * 60 + m;

/**
 * Turnos de la tabla `TimeTable` del reloj. El de oficina que empieza 7:30 usa
 * salida 17:00 (indicado por el responsable), no las 18:00 que tiene el reloj.
 */
export const TURNOS: readonly Turno[] = [
  { nombre: "Mañana 6:00 a 14:00", inicio: hm(6), fin: hm(14) },
  { nombre: "Mañana 12h 6:00 a 18:00", inicio: hm(6), fin: hm(18) },
  { nombre: "Oficina 7:00 a 17:00", inicio: hm(7), fin: hm(17) },
  { nombre: "Oficina 7:30 a 17:00", inicio: hm(7, 30), fin: hm(17) },
  { nombre: "Tarde 14:00 a 22:00", inicio: hm(14), fin: hm(22) },
  { nombre: "Noche 12h 18:00 a 6:00", inicio: hm(18), fin: hm(6) },
  { nombre: "Noche 22:00 a 6:00", inicio: hm(22), fin: hm(6) },
];

export interface Marca {
  hora: Date;
  /** CheckType del reloj: 0 = entrada, 3 = salida. */
  checkType: number;
}

export interface Jornada {
  /** AAAA-MM-DD del día en que empezó (un turno de noche cuenta en ese día). */
  fecha: string;
  entrada: Date | null;
  salida: Date | null;
  turno: Turno | null;
  llegoTarde: number;
  salioAntes: number;
  tiempoDeMas: number;
  debe: number;
  trabajado: number;
  completa: boolean;
  diagnostico: string;
}

const MIN = 60_000;
const HORA = 60 * MIN;
const ENTRADA = 0;
const SALIDA = 3;

/**
 * Agrupa las marcas de UNA persona en jornadas. No se agrupa por día calendario
 * porque los turnos de noche cruzan la medianoche. El botón pulsado en el reloj
 * (entrada/salida) solo se usa como pista, porque a veces se equivocan.
 */
export function agruparJornadas(marcas: Marca[]): Marca[][] {
  const ordenadas = [...marcas].sort((a, b) => a.hora.getTime() - b.hora.getTime());
  const grupos: Marca[][] = [];
  for (const marca of ordenadas) {
    const grupo = grupos[grupos.length - 1];
    if (!grupo) {
      grupos.push([marca]);
      continue;
    }
    const primera = grupo[0];
    const ultima = grupo[grupo.length - 1];
    const desdePrimera = marca.hora.getTime() - primera.hora.getTime();
    const desdeUltima = marca.hora.getTime() - ultima.hora.getTime();
    const esEntrada = marca.checkType === ENTRADA;
    // La jornada ya tiene salida si abarca al menos una hora (un doble toque no cuenta).
    const tieneSalida = ultima.hora.getTime() - primera.hora.getTime() >= HORA;
    const nueva =
      desdePrimera > 16 * HORA ||
      (esEntrada && desdeUltima >= 7 * HORA && (tieneSalida || desdePrimera >= 13 * HORA)) ||
      (esEntrada && !tieneSalida && primera.checkType === SALIDA && desdeUltima >= 4 * HORA);
    if (nueva) grupos.push([marca]);
    else grupo.push(marca);
  }
  return grupos;
}

const minutoDelDia = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();
const sinSegundos = (d: Date) => Math.floor(d.getTime() / MIN);

/** Diferencia con signo entre dos horas del día, por el camino más corto (±12 h). */
function diferencia(minuto: number, referencia: number): number {
  return ((((minuto - referencia + 720) % 1440) + 1440) % 1440) - 720;
}

const duracionTurno = (t: Turno) => (t.fin > t.inicio ? t.fin - t.inicio : t.fin + 1440 - t.inicio);

/**
 * Turno cuya hora de inicio está más cerca de la entrada; si dos turnos empiezan
 * a la misma hora (8 h y 12 h), gana el que termina más cerca de la salida.
 */
export function detectarTurno(entrada: Date, salida: Date | null): Turno {
  const distanciaInicio = (t: Turno) => Math.abs(diferencia(minutoDelDia(entrada), t.inicio));
  const distanciaFin = (t: Turno) =>
    salida ? Math.abs(diferencia(minutoDelDia(salida), t.fin)) : 0;
  return [...TURNOS].sort(
    (a, b) => distanciaInicio(a) - distanciaInicio(b) || distanciaFin(a) - distanciaFin(b),
  )[0];
}

export function formatoHora(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function formatoDuracion(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function analizarJornada(grupo: Marca[]): Jornada {
  const primera = grupo[0];
  const ultima = grupo[grupo.length - 1];
  const fecha = primera.hora.toISOString().slice(0, 10);
  const base = { fecha, llegoTarde: 0, salioAntes: 0, tiempoDeMas: 0, debe: 0, trabajado: 0 };

  // Menos de una hora entre la primera y la última marca = doble toque: solo hay
  // una marca útil y no se puede calcular el día.
  if (ultima.hora.getTime() - primera.hora.getTime() < HORA) {
    const soloSalida = primera.checkType === SALIDA;
    return {
      ...base,
      entrada: soloSalida ? null : primera.hora,
      salida: soloSalida ? primera.hora : null,
      turno: soloSalida ? null : detectarTurno(primera.hora, null),
      completa: false,
      diagnostico: soloSalida
        ? `Marcó salida a las ${formatoHora(primera.hora)} pero no marcó entrada. Revisar.`
        : `Entró a las ${formatoHora(primera.hora)} pero no marcó salida. Revisar.`,
    };
  }

  const entrada = primera.hora;
  const salida = ultima.hora;
  const turno = detectarTurno(entrada, salida);
  const presencia = sinSegundos(salida) - sinSegundos(entrada);
  // Minutos respecto al inicio programado: positivo = llegó tarde.
  const retrasoEntrada = diferencia(minutoDelDia(entrada), turno.inicio);
  const llegoTarde = Math.max(0, retrasoEntrada);
  // Salida medida desde la entrada programada, para que funcione cruzando medianoche.
  const finReal = retrasoEntrada + presencia;
  const extraSalida = finReal - duracionTurno(turno);
  const salioAntes = Math.max(0, -extraSalida);
  const tiempoDeMas = Math.max(0, -retrasoEntrada) + Math.max(0, extraSalida);
  const debe = Math.max(0, llegoTarde + salioAntes - tiempoDeMas);
  const trabajado = Math.max(0, presencia - MINUTOS_ALMUERZO);

  const partes = [
    llegoTarde > 0
      ? `Entró ${formatoHora(entrada)} (${formatoDuracion(llegoTarde)} tarde).`
      : `Entró ${formatoHora(entrada)} (a tiempo).`,
    salioAntes > 0
      ? `Salió ${formatoHora(salida)} (${formatoDuracion(salioAntes)} antes).`
      : `Salió ${formatoHora(salida)}.`,
  ];
  if (debe > 0) partes.push(`Debe ${formatoDuracion(debe)}.`);
  else if (llegoTarde + salioAntes > 0) partes.push("Compensó con tiempo de más.");
  else partes.push("Cumplió.");

  return {
    fecha,
    entrada,
    salida,
    turno,
    llegoTarde,
    salioAntes,
    tiempoDeMas,
    debe,
    trabajado,
    completa: true,
    diagnostico: partes.join(" "),
  };
}

/** Jornadas de una persona cuyo día de inicio cae entre `desde` y `hasta` (AAAA-MM-DD). */
export function analizarPersona(marcas: Marca[], desde: string, hasta: string): Jornada[] {
  return agruparJornadas(marcas)
    .map(analizarJornada)
    .filter((j) => j.fecha >= desde && j.fecha <= hasta);
}
