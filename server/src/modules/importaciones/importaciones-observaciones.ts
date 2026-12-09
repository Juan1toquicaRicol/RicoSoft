/**
 * Referencias de seguimiento que Siesa deja en las observaciones de una orden
 * importada ("Creada desde el documento IMP-423 de Siesa ... IMPTA 452 FACT
 * 2261021 ... BL 100GX21391 CONT FYCU7123098-WHSU0367625-...").
 * Se usan SOLO para buscar y reconocer correos de esa orden; nunca se aplican
 * solas a un embarque.
 */
export interface ReferenciasObservaciones {
  bls: string[];
  /** Contenedores con formato válido (4 letras + 7 dígitos). */
  contenedores: string[];
  /** Tokens tipo contenedor que no tienen formato válido (probable error de digitación). */
  contenedoresInvalidos: string[];
  facturas: string[];
  /** Referencia corta del pedido ante la agencia, ej. "IMP P452". */
  referenciasImp: string[];
}

const unicos = (xs: string[]) => [...new Set(xs)];
const PATRON_CONT_VALIDO = /^[A-Z]{4}\d{7}$/;

export function extraerReferenciasObservaciones(
  observaciones: string | null | undefined,
): ReferenciasObservaciones {
  const texto = (observaciones ?? "").toUpperCase();
  const vacio: ReferenciasObservaciones = {
    bls: [],
    contenedores: [],
    contenedoresInvalidos: [],
    facturas: [],
    referenciasImp: [],
  };
  if (!texto.trim()) return vacio;

  const bls = [...texto.matchAll(/\bBL\s*[:#-]?\s*([A-Z0-9]{6,25})\b/g)]
    .map((m) => m[1])
    .filter((v) => /\d/.test(v));

  const contenedores: string[] = [];
  const invalidos: string[] = [];
  for (const m of texto.matchAll(/\bCONT(?:ENEDORES?)?\.?\s*[:#]?\s*([A-Z0-9 ,;/-]{8,200})/g)) {
    for (const token of m[1].split(/[\s,;/-]+/)) {
      if (!/^[A-Z]{4}\d{5,8}$/.test(token)) continue;
      (PATRON_CONT_VALIDO.test(token) ? contenedores : invalidos).push(token);
    }
  }

  const facturas = [...texto.matchAll(/\bFACT(?:URA)?\.?\s*[:#]?\s*([A-Z0-9-]{5,25})\b/g)]
    .map((m) => m[1])
    .filter((v) => /\d/.test(v));

  const referenciasImp = [...texto.matchAll(/\bIMPTA\s+(\d{2,6})\b/g)].map((m) => `IMP P${m[1]}`);

  return {
    bls: unicos(bls),
    contenedores: unicos(contenedores),
    contenedoresInvalidos: unicos(invalidos),
    facturas: unicos(facturas),
    referenciasImp: unicos(referenciasImp),
  };
}
