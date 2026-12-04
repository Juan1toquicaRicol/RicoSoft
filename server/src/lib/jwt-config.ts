/**
 * Configuración común de los JWT de RicoSoft. El algoritmo se fija en la firma Y en la
 * verificación: sin `algorithms`, jsonwebtoken aceptaría cualquiera de la familia HS*.
 */
export const ALGORITMO_JWT = "HS256" as const;

/** Largo mínimo del secreto: HS256 pide al menos 256 bits (32 bytes) para no ser adivinable. */
export const LARGO_MINIMO_JWT_SECRET = 32;

/** Lanza si el secreto falta o es demasiado corto. Se llama al arrancar el servidor. */
export function validarJwtSecret(secreto: string | undefined): void {
  if (!secreto) {
    throw new Error(
      "JWT_SECRET no está definido. Configúralo en server/.env antes de iniciar el servidor.",
    );
  }
  if (secreto.length < LARGO_MINIMO_JWT_SECRET) {
    throw new Error(
      `JWT_SECRET es demasiado corto (mínimo ${LARGO_MINIMO_JWT_SECRET} caracteres). Genera uno aleatorio largo para este entorno.`,
    );
  }
}
