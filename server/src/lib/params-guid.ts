import type { Router } from "express";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Responde 400 si un parámetro de ruta que es un id (uniqueidentifier) no tiene
 * forma de GUID. Sin esto, un id como "abc" llega a Prisma y termina en un 500
 * (o en una petición colgada) en vez de un error claro del cliente.
 */
export function exigirParametrosGuid(router: Router, nombres: readonly string[]): void {
  for (const nombre of nombres) {
    router.param(nombre, (_req, res, next, valor) => {
      if (!GUID.test(String(valor))) {
        return res.status(400).json({ message: "Identificador inválido." });
      }
      next();
    });
  }
}
