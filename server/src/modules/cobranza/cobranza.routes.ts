import { crearRouterAsync } from "../../lib/async-handler";
import { exigirParametrosGuid } from "../../lib/params-guid";
import { authenticateJWT, requirePermission } from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import {
  crearGestion,
  listarGestionesCliente,
  obtenerHistorialCliente,
  obtenerPendientes,
  obtenerTendencia,
  resolverPromesa,
  tomarSnapshotManual,
} from "./cobranza.controller";

const router = crearRouterAsync();

router.use(authenticateJWT);
router.use(attachTenantPrisma);
exigirParametrosGuid(router, ["id"]);

// Reutiliza los permisos de Cartera (creditos.*): no se crea un catálogo paralelo.
router.get("/pendientes", requirePermission("creditos.ver"), obtenerPendientes);
router.get("/tendencia", requirePermission("creditos.ver"), obtenerTendencia);
router.post("/snapshot", requirePermission("creditos.gestionar"), tomarSnapshotManual);
router.patch("/gestiones/:id/promesa", requirePermission("creditos.gestionar"), resolverPromesa);
router.get(
  "/clientes/:clienteRowId/gestiones",
  requirePermission("creditos.ver"),
  listarGestionesCliente,
);
router.post(
  "/clientes/:clienteRowId/gestiones",
  requirePermission("creditos.gestionar"),
  crearGestion,
);
router.get(
  "/clientes/:clienteRowId/historial",
  requirePermission("creditos.ver"),
  obtenerHistorialCliente,
);

export default router;
