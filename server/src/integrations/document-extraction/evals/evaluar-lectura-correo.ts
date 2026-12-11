/** Califica lo que leyó la IA de un correo contra lo que debía leer. */
import type { AvisoLeido } from "../gemini-lector-correo";
import type { CasoCorreo } from "./casos-correo";

export interface NotaCaso {
  esperados: number;
  encontrados: number;
  falsos: number;
  fechasEsperadas: number;
  fechasBien: number;
  datosEsperados: number;
  datosBien: number;
  fallas: string[];
}

const plano = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function calificarCaso(caso: CasoCorreo, avisos: AvisoLeido[]): NotaCaso {
  const nota: NotaCaso = {
    esperados: caso.esperados.length,
    encontrados: 0,
    falsos: 0,
    fechasEsperadas: 0,
    fechasBien: 0,
    datosEsperados: 0,
    datosBien: 0,
    fallas: [],
  };
  for (const e of caso.esperados) {
    const delTipo = avisos.filter((a) => a.tipo === e.tipo);
    if (e.fecha) nota.fechasEsperadas += 1;
    nota.datosEsperados += Object.keys(e.datos ?? {}).length;
    if (delTipo.length === 0) {
      nota.fallas.push(`falta ${e.tipo}`);
      continue;
    }
    nota.encontrados += 1;
    if (e.fecha) {
      if (delTipo.some((a) => a.fecha === e.fecha)) nota.fechasBien += 1;
      else nota.fallas.push(`${e.tipo}: fecha ${delTipo[0].fecha ?? "null"} en vez de ${e.fecha}`);
    }
    for (const [campo, valor] of Object.entries(e.datos ?? {})) {
      const bien = delTipo.some((a) => {
        const leido = (a as unknown as Record<string, unknown>)[campo];
        return typeof leido === "string" && plano(leido).includes(plano(valor));
      });
      if (bien) nota.datosBien += 1;
      else nota.fallas.push(`${e.tipo}: no sacó ${campo}`);
    }
  }
  const permitidos = new Set([...caso.esperados.map((e) => e.tipo), ...(caso.tolerados ?? [])]);
  for (const a of avisos) {
    if (permitidos.has(a.tipo)) continue;
    nota.falsos += 1;
    nota.fallas.push(`falso ${a.tipo}`);
  }
  return nota;
}

export function sumarNotas(notas: NotaCaso[]): NotaCaso {
  return notas.reduce<NotaCaso>(
    (t, n) => ({
      esperados: t.esperados + n.esperados,
      encontrados: t.encontrados + n.encontrados,
      falsos: t.falsos + n.falsos,
      fechasEsperadas: t.fechasEsperadas + n.fechasEsperadas,
      fechasBien: t.fechasBien + n.fechasBien,
      datosEsperados: t.datosEsperados + n.datosEsperados,
      datosBien: t.datosBien + n.datosBien,
      fallas: [],
    }),
    {
      esperados: 0,
      encontrados: 0,
      falsos: 0,
      fechasEsperadas: 0,
      fechasBien: 0,
      datosEsperados: 0,
      datosBien: 0,
      fallas: [],
    },
  );
}
