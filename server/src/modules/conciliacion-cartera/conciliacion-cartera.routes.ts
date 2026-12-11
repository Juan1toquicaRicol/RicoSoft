import { Router } from "express";
import { limitarConsultasPesadas } from "../../middleware/rate-limit-usuario";
import { authenticateJWT, requirePermission } from "../../middleware/auth.middleware";
import { attachTenantPrisma } from "../../middleware/tenant-prisma.middleware";
import { validarBody } from "../../middleware/validate.middleware";
import { uploadExtractoBancario } from "../../middleware/upload.middleware";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { listarFacturas, sincronizarCartera } from "./conciliacion-cartera.controller";
import { listarClientes } from "./clientes.controller";
import { generarArchivoSiesa } from "./archivo-siesa.controller";
import {
  clasificarDebito,
  descargarArchivoExtracto,
  eliminarExtracto,
  eliminarMovimiento,
  listarExtractos,
  listarMovimientos,
  obtenerExtracto,
  subirExtracto,
  sugerenciasMovimiento,
  verificarAbono,
} from "./extractos.controller";
import {
  anularAplicacion,
  confirmarAplicaciones,
  devolverALista,
  eliminarAplicacion,
  listarAplicaciones,
  marcarAplicadaSiesa,
  marcarEnviadas,
  verificarReflejo,
} from "./aplicaciones.controller";
import {
  confirmarAplicacionesSchema,
  marcarEnviadasSchema,
  motivoSchema,
  verificarReflejoSchema,
} from "./conciliacion-cartera.schemas";

/**
 * Conciliación bancaria de cartera. Router propio, separado de /api/creditos,
 * para no tocar sus rutas ni chocar con su /:id.
 *
 * Permisos: leer exige creditos.ver. TODA mutación exige creditos.conciliar, que
 * por el catálogo (sección "creditos_conciliacion", exigeVer) EXIGE TAMBIÉN
 * creditos.ver: requirePermission expande el prerrequisito, así que quien solo
 * tenga creditos.conciliar recibe 403. En la carga del extracto el permiso se
 * comprueba ANTES de multer: sin permiso no se escribe nada en disco.
 */
const router = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Un :id que no es UUID se rechaza antes de llegar a la base de datos (evita
// errores de conversión de UNIQUEIDENTIFIER y cualquier ruta construida con él).
router.param("id", (_req, res, next, valor) => {
  if (!UUID.test(String(valor)))
    return res.status(400).json({ message: "Identificador no válido." });
  next();
});

router.use(authenticateJWT);
router.use(attachTenantPrisma);
// Tope por usuario (no por IP) para frenar bucles/scripts que saturarían SIESA.
router.use(limitarConsultasPesadas);

const ver = requirePermission(PERMISOS_SISTEMA.CREDITOS_VER);
const conciliar = requirePermission(PERMISOS_SISTEMA.CREDITOS_CONCILIAR);

// Copia de trabajo de la cartera
router.get("/clientes", ver, listarClientes);
router.get("/facturas", ver, listarFacturas);
router.post("/sincronizar", conciliar, sincronizarCartera);

// Extractos bancarios (solo PDF con texto; solo se procesan abonos)
router.get("/extractos", ver, listarExtractos);
router.post("/extractos", conciliar, uploadExtractoBancario, subirExtracto);
router.get("/extractos/:id", ver, obtenerExtracto);
router.get("/extractos/:id/archivo", ver, descargarArchivoExtracto);
router.get("/extractos/:id/movimientos", ver, listarMovimientos);
router.delete("/extractos/:id", conciliar, validarBody(motivoSchema), eliminarExtracto);

// Movimientos: verificar los no clasificables, sugerencias y relacionar con facturas
router.post("/movimientos/:id/verificar-abono", conciliar, verificarAbono);
router.post("/movimientos/:id/clasificar-debito", conciliar, clasificarDebito);
router.get("/movimientos/:id/sugerencias", ver, sugerenciasMovimiento);
router.delete("/movimientos/:id", conciliar, validarBody(motivoSchema), eliminarMovimiento);
router.post(
  "/movimientos/:id/confirmar",
  conciliar,
  validarBody(confirmarAplicacionesSchema),
  confirmarAplicaciones,
);

// Aplicaciones (hoja de trabajo previa al registro manual en SIESA)
router.get("/aplicaciones", ver, listarAplicaciones);
router.post("/aplicaciones/archivo-siesa", conciliar, generarArchivoSiesa);
router.post(
  "/aplicaciones/marcar-enviadas",
  conciliar,
  validarBody(marcarEnviadasSchema),
  marcarEnviadas,
);
router.post("/aplicaciones/:id/marcar-aplicada-siesa", conciliar, marcarAplicadaSiesa);
router.post("/aplicaciones/:id/devolver-a-lista", conciliar, devolverALista);
router.post(
  "/aplicaciones/:id/verificar-reflejo",
  conciliar,
  validarBody(verificarReflejoSchema),
  verificarReflejo,
);
router.post("/aplicaciones/:id/anular", conciliar, validarBody(motivoSchema), anularAplicacion);
router.delete("/aplicaciones/:id", conciliar, validarBody(motivoSchema), eliminarAplicacion);

export default router;
