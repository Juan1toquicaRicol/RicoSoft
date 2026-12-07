import { crearRouterAsync } from "../../lib/async-handler";
import { authenticateJWT, requirePermission } from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import {
  listarDocumentosVentaParaDespacho,
  crearDespacho,
  crearDespachoDesdeRemision,
  actualizarDespacho,
  eliminarDespacho,
  sincronizarDespachosPedido,
  listarDespachos,
  obtenerResumenDespachos,
  obtenerDespacho,
  actualizarEstadoDespacho,
  actualizarLineaDespacho,
  crearNovedad,
  resolverNovedad,
} from "./despachos.controller";

const router = crearRouterAsync();

router.use(authenticateJWT);
router.use(attachTenantPrisma);

// Los ids son UNIQUEIDENTIFIER: un valor que no sea GUID haría fallar la consulta
// de Prisma (500). Se rechaza aquí con 400 antes de llegar al controller.
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
for (const nombre of ["id", "lineaId", "novedadId", "pedidoId"]) {
  router.param(nombre, (_req, res, next, valor) => {
    if (!GUID.test(String(valor))) {
      return res.status(400).json({ message: "Identificador inválido." });
    }
    next();
  });
}

router.get(
  "/documentos-venta",
  requirePermission("despachos.gestionar"),
  listarDocumentosVentaParaDespacho,
);
router.post(
  "/pedido/:pedidoId/sincronizar",
  requirePermission("despachos.ver"),
  sincronizarDespachosPedido,
);
router.get("/resumen", requirePermission("despachos.ver"), obtenerResumenDespachos);
router.get("/", requirePermission("despachos.ver"), listarDespachos);
router.post("/", requirePermission("despachos.gestionar"), crearDespacho);
router.post(
  "/desde-remision",
  requirePermission("despachos.gestionar"),
  crearDespachoDesdeRemision,
);
router.get("/:id", requirePermission("despachos.ver"), obtenerDespacho);
router.patch("/:id", requirePermission("despachos.gestionar"), actualizarDespacho);
router.delete("/:id", requirePermission("despachos.gestionar"), eliminarDespacho);
router.patch("/:id/estado", requirePermission("despachos.gestionar"), actualizarEstadoDespacho);
router.patch(
  "/:id/lineas/:lineaId",
  requirePermission("despachos.gestionar"),
  actualizarLineaDespacho,
);
router.post("/:id/novedades", requirePermission("despachos.gestionar"), crearNovedad);
router.patch(
  "/:id/novedades/:novedadId/resolver",
  requirePermission("despachos.gestionar"),
  resolverNovedad,
);

export default router;
