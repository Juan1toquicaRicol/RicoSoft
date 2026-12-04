/**
 * Bloqueo temporal de login POR CUENTA (complementa el límite por IP de auth.routes.ts).
 *
 * Tras MAX_FALLOS contraseñas incorrectas para el mismo correo dentro de la ventana, ese
 * correo no puede iniciar sesión hasta que venza la ventana, aunque llegue desde otra IP.
 * Se cuenta por el correo escrito, exista o no: así la respuesta de bloqueo es idéntica
 * para cuentas reales e inexistentes y no permite enumerarlas.
 *
 * Vive en memoria: el backend corre como un solo proceso (PM2, instances: 1), por lo que no
 * hace falta almacén compartido. Un reinicio del proceso reinicia los contadores.
 * Contrapartida conocida: quien conozca un correo puede bloquearlo temporalmente (15 min).
 */
export const MAX_FALLOS_LOGIN = 5;
export const VENTANA_BLOQUEO_LOGIN_MS = 15 * 60 * 1000;
/** Tope de correos distintos recordados, para que un atacante no pueda agotar la memoria. */
const MAX_CORREOS_RECORDADOS = 10_000;

const fallos = new Map<string, number[]>();

const vigentes = (marcas: number[], ahora: number) =>
  marcas.filter((t) => ahora - t < VENTANA_BLOQUEO_LOGIN_MS);

function purgar(ahora: number) {
  for (const [clave, marcas] of fallos) {
    const v = vigentes(marcas, ahora);
    if (v.length === 0) fallos.delete(clave);
    else fallos.set(clave, v);
  }
  // Si aun así supera el tope, se descartan los más antiguos (el Map conserva el orden de alta).
  while (fallos.size > MAX_CORREOS_RECORDADOS) {
    const primero = fallos.keys().next().value;
    if (primero === undefined) break;
    fallos.delete(primero);
  }
}

/** true si el correo ya acumuló MAX_FALLOS dentro de la ventana. */
export function loginBloqueado(correo: string, ahora = Date.now()): boolean {
  const marcas = fallos.get(correo);
  if (!marcas) return false;
  return vigentes(marcas, ahora).length >= MAX_FALLOS_LOGIN;
}

/** Registra un fallo. Devuelve true si con este fallo la cuenta ACABA de quedar bloqueada. */
export function registrarFalloLogin(correo: string, ahora = Date.now()): boolean {
  if (fallos.size >= MAX_CORREOS_RECORDADOS) purgar(ahora);
  const previos = vigentes(fallos.get(correo) ?? [], ahora);
  const nuevas = [...previos, ahora];
  fallos.set(correo, nuevas);
  return previos.length < MAX_FALLOS_LOGIN && nuevas.length >= MAX_FALLOS_LOGIN;
}

/** Un login correcto borra el historial de fallos del correo. */
export function limpiarFallosLogin(correo: string): void {
  fallos.delete(correo);
}

/** Solo para pruebas. */
export function reiniciarBloqueoLogin(): void {
  fallos.clear();
}
