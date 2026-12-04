// Debe mantenerse en sincronía con server/src/lib/password.ts (backend). El
// backend es siempre la autoridad final; esta copia solo da feedback
// inmediato en el formulario antes de enviar la petición.
const MIN_LARGO = 8;

// Palabras base y contraseñas demasiado comunes (misma lista que el backend).
const PALABRAS_BASE = new Set([
  "password",
  "contrasena",
  "clave",
  "qwerty",
  "qwertyuiop",
  "asdfgh",
  "asdfghjkl",
  "zxcvbnm",
  "admin",
  "administrador",
  "administrator",
  "root",
  "usuario",
  "user",
  "login",
  "welcome",
  "bienvenido",
  "bienvenida",
  "letmein",
  "iloveyou",
  "teamo",
  "tequiero",
  "abcdef",
  "abcdefgh",
  "colombia",
  "medellin",
  "bogota",
  "cali",
  "barranquilla",
  "ricol",
  "ricosoft",
  "flexipack",
  "greensolutions",
  "green",
  "grupo",
  "gruporicol",
  "empresa",
  "siesa",
  "unoee",
  "cambiame",
  "cambiar",
  "temporal",
  "provisional",
  "secreto",
  "secret",
  "master",
  "monkey",
  "dragon",
  "football",
  "futbol",
  "nacional",
  "millonarios",
  "america",
  "junior",
  "santafe",
]);

const CONTRASENAS_COMUNES = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "11111111",
  "00000000",
  "87654321",
  "123123123",
  "1q2w3e4r",
  "1qaz2wsx",
  "q1w2e3r4",
  "abc12345",
  "abcd1234",
  "a1b2c3d4",
]);

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** true si la contraseña es una de las demasiado comunes o previsibles. */
export function esContrasenaComun(password: string): boolean {
  const n = normalizar(password);
  if (CONTRASENAS_COMUNES.has(n)) return true;
  if (PALABRAS_BASE.has(n.replace(/[^a-z]/g, ""))) return true;
  return /^(.)\1+$/.test(n.replace(/[^a-z0-9]/g, ""));
}

/** Devuelve un mensaje de error, o null si la contraseña es válida. */
export function validarPasswordSegura(password: string): string | null {
  if (password.length < MIN_LARGO) {
    return `La contraseña debe tener al menos ${MIN_LARGO} caracteres.`;
  }
  if (!/[a-z]/.test(password)) {
    return "La contraseña debe incluir al menos una letra minúscula.";
  }
  if (!/[A-Z]/.test(password)) {
    return "La contraseña debe incluir al menos una letra mayúscula.";
  }
  if (!/[0-9]/.test(password)) {
    return "La contraseña debe incluir al menos un número.";
  }
  if (esContrasenaComun(password)) {
    return "La contraseña es demasiado común o previsible. Elige una menos obvia.";
  }
  return null;
}
