// Política de contraseñas del sistema. Se usa en registro, cambio propio,
// reset administrativo y creación de usuario, para que la regla viva en un
// solo lugar en vez de repetirse (y poder divergir) en cada controlador.
const MIN_LARGO = 8;

/**
 * Costo de bcrypt de TODOS los hashes de contraseña del sistema (registro, alta, cambio y
 * reset). Los hashes guardados con un costo menor se actualizan al siguiente login correcto
 * (ver loginUserService). El hash falso que iguala el tiempo de respuesta usa el mismo valor.
 */
export const BCRYPT_COST = 12;

/** Costo con el que se generó un hash bcrypt ("$2a$10$..." -> 10), o null si no se reconoce. */
export function costoDeHashBcrypt(hash: string): number | null {
  const m = /^\$2[abxy]\$(\d{2})\$/.exec(hash);
  return m ? Number(m[1]) : null;
}

// Palabras base demasiado comunes o previsibles (en minúsculas, sin tildes). Se rechaza la
// contraseña si, quitándole números y símbolos, queda una de estas palabras
// ("Password123!" -> "password"). Debe mantenerse en sincronía con src/lib/password.ts.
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

// Contraseñas completas (con números) que no tienen una palabra base pero son de las más usadas.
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
  // Un mismo carácter repetido ("aaaaaaa1") no aporta nada.
  return /^(.)\1+$/.test(n.replace(/[^a-z0-9]/g, ""));
}

/**
 * Valida la fortaleza de una contraseña. Devuelve un mensaje de error listo
 * para mostrar al usuario, o null si la contraseña es válida.
 */
export function validarPasswordSegura(password: unknown): string | null {
  if (typeof password !== "string") {
    return "La contraseña es obligatoria.";
  }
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
