import { defineConfig, configDefaults } from "vitest/config";

// Config explícita y aislada: sin esto, vitest sube de directorio y termina
// resolviendo el vite.config.ts de la raíz del monorepo (el del frontend,
// con el plugin de TanStack Start), que no aplica a este servidor Express.
//
// Excluye *.integration.test.ts a propósito: esos tests requieren una base
// de datos SQL Server real (ver vitest.integration.config.mts) y no deben
// correr con el DATABASE_URL placeholder que usa `npm test`/el job "backend"
// de CI.
// Windows: si el shell entrega la ruta con la unidad en minúscula (c:/…), vitest carga
// dos identidades del mismo módulo (c:/ vs C:/), los vi.mock dejan de aplicar y las
// suites fallan al azar con "Cannot read properties of undefined (reading 'config')".
// Se normaliza la letra de unidad a mayúscula.
const raiz = process.cwd().replace(/^[a-z]:/, (unidad) => unidad.toUpperCase());

export default defineConfig({
  root: raiz,
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "src/**/*.integration.test.ts"],
  },
});
