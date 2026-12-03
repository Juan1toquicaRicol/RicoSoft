import { Router } from "express";
import { authenticateJWT, requirePermission } from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { listarFacturas, sincronizarCartera } from "./conciliacion-cartera.controller";

/**
 * Conciliación bancaria de cartera (copia de trabajo). Router propio, separado
 * de /api/creditos, para no tocar sus rutas ni chocar con su /:id.
 *
 * Permisos: leer la copia exige creditos.ver. Toda mutación exige
 * creditos.conciliar, que por el catálogo (sección "creditos_conciliacion",
 * exigeVer) EXIGE TAMBIÉN creditos.ver: requirePermission expande el
 * prerrequisito, así que quien solo tenga creditos.conciliar recibe 403.
 */
const router = Router();

router.use(authenticateJWT);
router.use(attachTenantPrisma);

router.get("/facturas", requirePermission(PERMISOS_SISTEMA.CREDITOS_VER), listarFacturas);
router.post(
  "/sincronizar",
  requirePermission(PERMISOS_SISTEMA.CREDITOS_CONCILIAR),
  sincronizarCartera,
);

export default router;
