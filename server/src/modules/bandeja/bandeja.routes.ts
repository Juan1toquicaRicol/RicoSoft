import { crearRouterAsync } from "../../lib/async-handler";
import { exigirParametrosGuid } from "../../lib/params-guid";
import { authenticateJWT } from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import { contarPendientes, listarBandeja, tomarItem } from "./bandeja.controller";

const router = crearRouterAsync();

router.use(authenticateJWT);
router.use(attachTenantPrisma);
exigirParametrosGuid(router, ["id"]);

// Autoservicio: la visibilidad la determina la asignación (usuario o permiso),
// no un permiso administrativo adicional.
router.get("/", listarBandeja);
router.get("/pendientes/contador", contarPendientes);
router.patch("/:id/tomar", tomarItem);

export default router;
