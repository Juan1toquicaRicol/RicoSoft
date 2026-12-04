import crypto from "crypto";

/**
 * TOTP (RFC 6238, HMAC-SHA1, 6 dígitos, 30 s) para el segundo factor del login. Implementado con
 * `crypto` de Node (sin dependencias nuevas). Compatible con Google Authenticator, Microsoft
 * Authenticator, Authy, 1Password, etc.
 */

export const PERIODO_TOTP_S = 30;
export const DIGITOS_TOTP = 6;
/** Pasos de tolerancia hacia cada lado (±30 s) por desfase de reloj del teléfono. */
export const VENTANA_TOTP = 1;

const ALFABETO_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function codificarBase32(buffer: Buffer): string {
  let bits = 0;
  let valor = 0;
  let salida = "";
  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  return salida;
}

export function decodificarBase32(texto: string): Buffer {
  const limpio = texto.replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (const c of limpio) {
    const indice = ALFABETO_BASE32.indexOf(c);
    if (indice === -1) throw new Error("Secreto base32 inválido.");
    valor = (valor << 5) | indice;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Secreto aleatorio de 160 bits (el tamaño de la clave HMAC-SHA1), en base32. */
export function generarSecretoTotp(): string {
  return codificarBase32(crypto.randomBytes(20));
}

export function pasoTotp(ahoraMs: number = Date.now()): number {
  return Math.floor(ahoraMs / 1000 / PERIODO_TOTP_S);
}

export function codigoTotp(secretoBase32: string, paso: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const hmac = crypto
    .createHmac("sha1", decodificarBase32(secretoBase32))
    .update(contador)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binario =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return (binario % 10 ** DIGITOS_TOTP).toString().padStart(DIGITOS_TOTP, "0");
}

/**
 * Devuelve el paso (ventana de 30 s) cuyo código coincide, o null. Comparación en tiempo
 * constante. El llamador debe rechazar pasos <= al último usado para impedir reutilizar un código.
 */
export function verificarCodigoTotp(
  secretoBase32: string,
  codigo: string,
  ahoraMs: number = Date.now(),
): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const actual = pasoTotp(ahoraMs);
  let coincidencia: number | null = null;
  // Se recorren SIEMPRE todas las ventanas (sin cortar al primer acierto) para no filtrar por
  // tiempo cuál coincidió.
  for (let delta = -VENTANA_TOTP; delta <= VENTANA_TOTP; delta++) {
    const paso = actual + delta;
    const esperado = Buffer.from(codigoTotp(secretoBase32, paso));
    const recibido = Buffer.from(codigo);
    if (crypto.timingSafeEqual(esperado, recibido)) coincidencia = paso;
  }
  return coincidencia;
}

export function uriOtpauth(secretoBase32: string, cuenta: string, emisor = "RicoSoft"): string {
  const etiqueta = encodeURIComponent(`${emisor}:${cuenta}`);
  const params = new URLSearchParams({
    secret: secretoBase32,
    issuer: emisor,
    algorithm: "SHA1",
    digits: String(DIGITOS_TOTP),
    period: String(PERIODO_TOTP_S),
  });
  return `otpauth://totp/${etiqueta}?${params.toString()}`;
}

// --- Cifrado del secreto en reposo (AES-256-GCM, llave derivada del JWT_SECRET) ---
// Un volcado de la base de datos por sí solo no permite generar códigos. Contrapartida: rotar
// JWT_SECRET deja ilegibles los secretos guardados (habría que reconfigurar el segundo factor).

function llaveDeCifrado(): Buffer {
  const secreto = process.env.JWT_SECRET;
  if (!secreto) throw new Error("JWT_SECRET no está configurado.");
  return Buffer.from(
    crypto.hkdfSync("sha256", secreto, Buffer.alloc(0), "ricosoft:totp-secret:v1", 32),
  );
}

export function cifrarSecretoTotp(secretoBase32: string): string {
  const iv = crypto.randomBytes(12);
  const cifrador = crypto.createCipheriv("aes-256-gcm", llaveDeCifrado(), iv);
  const cifrado = Buffer.concat([cifrador.update(secretoBase32, "utf8"), cifrador.final()]);
  return [
    "v1",
    iv.toString("base64"),
    cifrador.getAuthTag().toString("base64"),
    cifrado.toString("base64"),
  ].join(":");
}

export function descifrarSecretoTotp(guardado: string): string {
  const [version, iv, tag, cifrado] = guardado.split(":");
  if (version !== "v1" || !iv || !tag || !cifrado)
    throw new Error("Secreto TOTP con formato inválido.");
  const descifrador = crypto.createDecipheriv(
    "aes-256-gcm",
    llaveDeCifrado(),
    Buffer.from(iv, "base64"),
  );
  descifrador.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    descifrador.update(Buffer.from(cifrado, "base64")),
    descifrador.final(),
  ]).toString("utf8");
}
