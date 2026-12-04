import { Router } from "express";
import {
  authenticateJWT,
  requireAnyPermission,
  requirePermission,
} from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import {
  obtenerInventarioGerencial,
  obtenerPronosticoDemandaGerencial,
  obtenerProduccionRecomendadaGerencial,
  obtenerOportunidadComercialGerencial,
  obtenerCoberturaGerencial,
  obtenerAbastecimientoGerencial,
  obtenerConfiguracionInventario,
  actualizarConfiguracionInventario,
  obtenerDecisionesPlaneacion,
  obtenerPedidosComprometidosItem,
  obtenerPedidosComprometidosTodos,
} from "./inventario.controller";

import { limitarConsultasPesadas } from "../../middleware/rate-limit-usuario";

const router = Router();

router.use(authenticateJWT);
router.use(attachTenantPrisma);
// Tope por usuario (no por IP) para frenar bucles/scripts que saturarían SIESA.
router.use(limitarConsultasPesadas);

// Lectura: inventario.ver (permiso propio) o analitica.ver (compatibilidad: quien ya
// veía Inventario por analitica.ver conserva el acceso sin migrar roles).
// /oportunidad-comercial alimenta la pantalla Oportunidades y sigue con analitica.ver.
const VER_INVENTARIO = ["inventario.ver", "analitica.ver"];
router.get("/resumen", requireAnyPermission(VER_INVENTARIO), obtenerInventarioGerencial);
router.get(
  "/productos/:itemRowId/comprometidos",
  requireAnyPermission(VER_INVENTARIO),
  obtenerPedidosComprometidosItem,
);
// Sin filtro de ítem — alimenta la pantalla de detalle completo a la que
// navega el clic en la tarjeta "Comprometido (estimado)" (agregado de todo
// el inventario, no de un producto puntual).
router.get(
  "/comprometidos",
  requireAnyPermission(VER_INVENTARIO),
  obtenerPedidosComprometidosTodos,
);
router.get("/demanda", requireAnyPermission(VER_INVENTARIO), obtenerPronosticoDemandaGerencial);
router.get(
  "/produccion-recomendada",
  requireAnyPermission(VER_INVENTARIO),
  obtenerProduccionRecomendadaGerencial,
);
router.get(
  "/oportunidad-comercial",
  requirePermission("analitica.ver"),
  obtenerOportunidadComercialGerencial,
);
router.get("/cobertura", requireAnyPermission(VER_INVENTARIO), obtenerCoberturaGerencial);
router.get("/abastecimiento", requireAnyPermission(VER_INVENTARIO), obtenerAbastecimientoGerencial);
router.get("/decisiones", requireAnyPermission(VER_INVENTARIO), obtenerDecisionesPlaneacion);
// Quien puede EDITAR la configuración (inventario.configurar) debe poder LEERLA: sin esto entraba
// a la pantalla y recibía 403 al cargar sus propios valores.
router.get(
  "/configuracion",
  requireAnyPermission([...VER_INVENTARIO, "inventario.configurar"]),
  obtenerConfiguracionInventario,
);
router.put(
  "/configuracion",
  requirePermission("inventario.configurar"),
  actualizarConfiguracionInventario,
);

export default router;
