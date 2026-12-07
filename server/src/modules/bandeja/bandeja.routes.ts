import { crearRouterAsync } from "../../lib/async-handler";
import { exigirParametrosGuid } from "../../lib/params-guid";
import { authenticateJWT } from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import {
  archivarItem,
  contarPendientes,
  desarchivarItem,
  eliminarItem,
  listarBandeja,
  marcarItemLeido,
  marcarItemNoLeido,
  tomarItem,
} from "./bandeja.controller";

const router = crearRouterAsync();

router.use(authenticateJWT);
router.use(attachTenantPrisma);
exigirParametrosGuid(router, ["id"]);

// Autoservicio: la visibilidad la determina la asignación (usuario o permiso),
// no un permiso administrativo adicional.
router.get("/", listarBandeja);
router.get("/pendientes/contador", contarPendientes);
router.patch("/:id/tomar", tomarItem);
router.patch("/:id/leido", marcarItemLeido);
router.patch("/:id/no-leido", marcarItemNoLeido);
router.patch("/:id/archivar", archivarItem);
router.patch("/:id/desarchivar", desarchivarItem);
// Oculta el ítem solo para el usuario; no borra trabajo compartido.
router.delete("/:id", eliminarItem);

export default router;
