import { Router } from "express";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { authenticateJWT, requirePermission } from "../../middleware/auth.middleware";
import { limitarConsultasPesadas } from "../../middleware/rate-limit-usuario";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import { validarBody } from "../../middleware/validate.middleware";
import {
  buscarClientesPlano,
  chequePosfechadoSchema,
  facturasClientePlano,
  generarPlanoCheque,
  opcionesPlano,
} from "./siesa-planos.controller";

/**
 * Archivos planos para importar manualmente en Siesa. Todo el módulo exige
 * creditos.conciliar (que por el catálogo exige también creditos.ver).
 */
const router = Router();

router.use(authenticateJWT);
router.use(attachTenantPrisma);
router.use(limitarConsultasPesadas);
router.use(requirePermission(PERMISOS_SISTEMA.CREDITOS_CONCILIAR));

router.get("/cheque-posfechado/opciones", opcionesPlano);
router.get("/cheque-posfechado/clientes", buscarClientesPlano);
router.get("/cheque-posfechado/clientes/:terceroRowId/facturas", facturasClientePlano);
router.post("/cheque-posfechado", validarBody(chequePosfechadoSchema), generarPlanoCheque);

export default router;
