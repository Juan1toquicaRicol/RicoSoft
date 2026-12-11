# MEMORY.md — RicoSoft Enterprise

Este archivo contiene memoria técnica y decisiones permanentes del proyecto.
No es un diario de conversaciones. Solo deben registrarse decisiones, reglas,
arquitectura, contratos, integraciones, hallazgos importantes y cambios que deban
sobrevivir a nuevas sesiones de Claude Code.

Última actualización de referencia: 2026-09-23.

## 1. Identidad del proyecto

Proyecto: RicoSoft Enterprise (V1.0)
Organización: Grupo Ricol
Tipo: ERP/SaaS multiempresa y multi-tenant.

Objetivo: administrar en una sola plataforma procesos administrativos, financieros,
operativos, comerciales, inventarios, compras, importaciones, contabilidad, RRHH,
integraciones y otras áreas empresariales.

Principios permanentes:

- Seguridad primero.
- Aislamiento multi-tenant.
- Reutilización antes que duplicación.
- Cambios incrementales.
- Compatibilidad con lo existente.
- Trazabilidad.
- Calidad verificable.
- Valor empresarial.
- No inventar requisitos.

## 2. Responsabilidad de Claude Code

Claude Code es copiloto de arquitectura/implementación, no autoridad autónoma de
producto.

Debe investigar primero, proponer cuando haya ambigüedad y ejecutar únicamente dentro
del alcance aprobado.

El responsable del proyecto toma las decisiones funcionales y arquitectónicas que
cambien reglas, contratos o arquitectura.

## 3. Autenticación y sesiones

Arquitectura vigente conocida:

- Email + contraseña.
- bcrypt.
- JWT.
- tokenVersion para invalidar sesiones después de cambios de contraseña.
- Usuarios con tenant principal.
- Membresías para acceso adicional a otros tenants.
- Selección de tenant antes del token final cuando el usuario tiene más de un tenant.
- /auth/me y SessionContext.
- Rate limiting en endpoints sensibles.
- Route guard con cache local existente.

JWT conocido:

{sub, tv, tenantId}

No crear una segunda capa de autenticación.

## 4. Multi-tenancy

User.tenantId representa el tenant principal.

Membresia representa acceso adicional y puede tener rol propio, isSuperadmin y activo.

Todo acceso a datos empresariales debe estar limitado al tenant autenticado.

Hallazgo histórico crítico: el módulo de notificaciones tuvo consultas que filtraban
solo por usuarioId y no por tenantId, permitiendo potencialmente exposición entre
tenants para usuarios con múltiples membresías. Este caso debe considerarse patrón
de regresión: toda consulta similar debe revisar tenantId explícitamente.

## 5. Permisos

Existe catálogo canónico jerárquico:

src/.../catalogo-permisos.ts

El catálogo ha tenido 124 códigos y dependencias derivadas mediante exigeVer.

No inventar permisos.

La autorización debe reutilizar helpers existentes.

En Comercial, gestionar implica ver cuando así lo define el catálogo.

Reglas conocidas:

- Proforma: cotizaciones.gestionar + proformas.gestionar en el endpoint correspondiente.
- Crear pedido desde proforma: proformas.ver + pedidos_comerciales.gestionar.
- PEDIDOS_COMERCIALES_GESTIONAR controla la vinculación ERP del PedidoComercial.
- PEDIDOS_COMERCIALES_CONFIRMAR controla el paso a LISTO_PARA_ERP.
- PERMISOS_LEGACY existe para compatibilidad donde todavía sea necesario.

El área Sistemas debe disponer de "Configuración y administración" para usuarios,
permisos, roles y datos de usuarios según el diseño funcional existente.

## 6. PedidoComercial ↔ SIESA

PedidoComercial ya contiene:

- erpTipoDocumento
- erpRowId
- erpNumero
- erpFechaSincronizacion
- erpEstadoSincronizacion

SIESA PDV:

t430_cm_pv_docto.f430_rowid = identidad técnica del documento PDV.

Endpoint aprobado:

POST /api/comercial/pedidos/:id/asignar-erp

Body:

{ "erpRowId": number }

Solo permite vincular cuando el PedidoComercial está en:

LISTO_PARA_ERP

La vinculación:

- resuelve siesaCiaId desde el tenant autenticado;
- lee el PDV desde SIESA;
- valida que exista;
- valida que el cliente del PDV corresponda al cliente del pedido;
- no cambia el estado comercial;
- permite idempotencia cuando se vuelve a vincular el mismo rowId;
- rechaza un rowId diferente si ya existe vínculo;
- usa índice único filtrado SQL Server para tenantId + erpRowId cuando erpRowId no es NULL;
- actualiza documento + auditoría dentro de una transacción;
- no escribe en SIESA.

Estados de integración conocidos:

NO_VINCULADO
VINCULADO
ERROR_VINCULACION

Estado comercial:

BORRADOR -> CONFIRMADO -> LISTO_PARA_ERP -> ANULADO

No inventar SINCRONIZADO/ERROR_SINCRONIZACION como estados comerciales.

## 7. SIESA: identidades verificadas

Identidades conocidas de UnoEE:

- t200_mm_terceros.f200_rowid: tercero.
- t201: relación tercero/compañía.
- t430_cm_pv_docto.f430_rowid: documento PDV.
- t431_cm_pv_movto.f431_rowid: línea PDV.
- t460: remisión.
- t470: movimientos/remisión.
- t461: facturas.

Datos de crédito conocidos:

- t201.f201_cupo_credito.
- t9896: snapshot.
- t353: saldo vivo.

No asumir que estos datos significan exactamente lo mismo en otra consulta sin verificar
la consulta y el contexto de compañía.

## 8. Proveedores SIESA

Sincronización existente:

POST /api/integraciones/siesa/proveedores/sincronizar

Permiso:

integracion_siesa.sincronizar

Proveedor tiene unicidad:

[tenantId, nit]

Conteos históricos auditados:

- Ricol: 2.952.
- Flexipack: 2.383.
- Green Solutions: 496.
- Total SIESA sincronizado: 5.831.
- Demo manual: 6.

Compañías conocidas:

- UnoEE_Ricol_Real -> id_cia 1.
- Flexipack -> id_cia 2.
- Green -> id_cia 3.

El sync históricamente fue síncrono, sin progreso/cancelación/reintento/auditoría
completa. No asumir que esas limitaciones siguen intactas sin auditar el código actual.

## 9. Proformas corporativas

El formato corporativo se resuelve por tenant.

Empresas contempladas:

- Ricol.
- Flexipack.
- Green Solutions.

Existe lógica compartida para:

- LogoEmpresa.
- POSICION_Y_LOGO_EMPRESA.
- Encabezados corporativos.
- Resolver encabezado según tenant.

Ricol debe conservar su formato.

Flexipack y Green no deben recibir automáticamente datos de Ricol.

Los campos corporativos sin información real deben ocultarse; no inventar teléfonos,
direcciones, correos, ICA, régimen fiscal u otros datos.

## 10. Green Solutions: plocks y paquetes

Regla vigente:

cantidad solicitada
-> 1% desperdicio de construcción
-> paquetes completos de 32
-> cantidad documentada.

Constantes aprobadas:

PLOCKS_POR_PAQUETE = 32
DESPERDICIO_CONSTRUCCION_PCT = 0.01

Fórmula:

cantidadConDesperdicio = cantidadSolicitada * 1.01
paquetes = Math.ceil(cantidadConDesperdicio / 32)
cantidadDocumentada = paquetes * 32

Ejemplos aprobados:

1 -> 1.01 -> 1 -> 32
31 -> 31.31 -> 1 -> 32
32 -> 32.32 -> 2 -> 64
64 -> 64.64 -> 3 -> 96
1000 -> 1010 -> 32 -> 1024
1025 -> 1035.25 -> 33 -> 1056
2000 -> 2020 -> 64 -> 2048

La regla es exclusiva de Green Solutions.

Ricol y Flexipack no deben cambiar por esta regla.

En Green, la cantidad económica debe ser consistente con la cantidad documentada según
la implementación vigente.

## 11. CrossChex

Contexto conocido:

- Windows 11.
- CrossChex Standard.
- Base MDB:
  C:\Program Files (x86)\Anviz\CrossChex Standard\DB\CrossChex.mdb
- ODBC Access 64-bit funcionó.
- Tablas conocidas:
  Checkinout, Userinfo, UserFinger.

Se prefiere integración directa al MDB si es estable y compatible con la arquitectura,
en lugar de introducir API/agent innecesario.

No asumir que todos los usuarios de CrossChex son empleados que marcan asistencia;
existen gerentes, jefes y coordinadores sin marcaciones.

Cadena real de datos (verificada 2026-11-20):

reloj Anviz (TCP/IP en la LAN, configurado en la tabla FingerClient del MDB)
-> CrossChex Standard (aplicación de escritorio) -> CrossChex.mdb -> RicoSoft (ODBC, cada minuto).

- RicoSoft NO se comunica con el reloj. Si CrossChex Standard está cerrado, o abierto
  sin "control en tiempo real" activo para el dispositivo, las marcaciones se quedan en
  el reloj y RicoSoft reporta corridas COMPLETADO con 0 leídas (no es un fallo de RicoSoft).
- CrossChex no está en el inicio automático de Windows; tras cada reinicio (actualizaciones
  de Windows) hay que abrirlo y activar el tiempo real. Antes del 2026-11-20 las descargas
  eran manuales (tabla OPLog: "Descargar nuevos registros"), por eso llegaban en ráfagas
  con días de retraso.
- Mientras CrossChex descarga del reloj puede bloquear el MDB en exclusiva unos minutos;
  RicoSoft registra FALLIDO ("bloqueado exclusivamente") y se recupera solo.
- Las marcaciones pueden llegar al MDB días después de su CheckTime y fuera de orden
  cronológico; por eso el cursor es Logid y nunca CheckTime. Los Logid tienen huecos
  (~36 %), compatibles con descargas repetidas de "todos los registros".
- Catálogo oficial del MDB (tabla Status): 0=Entrada, 1=Salida, 2=Break, 3=FueraTiempo.
  En el uso real, 3 se marca al final de los turnos. El mapper de RicoSoft sigue mapeando
  1 como "OTRO"; cualquier cambio de interpretación requiere decisión explícita.
- Decisión 2026-11-20: el responsable NO quiere una alerta automática por "sin
  marcaciones nuevas"; no implementarla sin nueva solicitud.

## 12. Auditoría y seguridad histórica

Auditoría previa del sistema encontró:

- backend grande y modular;
- frontend con múltiples rutas;
- Prisma/SQL Server;
- buen baseline de helmet, CORS de producción, rate limiting, bcrypt y validaciones;
- JWT almacenado en localStorage como deuda de seguridad;
- ausencia de CSP explícita como deuda;
- dependencias con vulnerabilidades reportadas que deben revisarse periódicamente;
- logs console.log en backend;
- falta histórica de request-id/logging estructurado;
- algunos archivos muy grandes;
- pruebas agregadas con comportamiento intermitente;
- módulos con cobertura pendiente.

Estos puntos son contexto de auditoría, no autorización para modificar todo de una vez.
Cada deuda debe abordarse incrementalmente.

## 13. Migraciones

Una migración reciente agregó metadatos de catálogos y parámetros de negocio de forma
aditiva.

PedidoComercial utiliza un índice único filtrado de SQL Server para:

tenantId + erpRowId

solo cuando erpRowId IS NOT NULL.

No sustituir esta solución por @@unique de Prisma sin verificar semántica SQL Server:
los NULL y los índices únicos requieren tratamiento específico.

## 14. Estado de calidad conocido

En el trabajo reciente se alcanzaron, según los reportes de implementación:

- Backend: 627 tests pasando en una etapa de validación previa.
- Luego, con el trabajo de PedidoComercial: 629 pasando y 45 skipped en una ejecución
  amplia reportada.
- Frontend: suites pasando en las validaciones recientes.
- TypeScript y build limpios en los cambios recientes.
- Prisma validate/generate ejecutados con éxito tras resolver un EPERM de Windows.

Estos números son históricos. Antes de declarar estado actual, ejecutar la suite real.

## 15. Decisiones permanentes de trabajo

1. Auditar antes de implementar.
2. Cambiar lo mínimo necesario.
3. No duplicar funcionalidades.
4. Mantener aislamiento tenant.
5. No inventar datos.
6. No inventar estados, permisos, endpoints o tablas.
7. Separar estado de negocio de estado de integración.
8. Mantener trazabilidad.
9. Probar backend y frontend según el alcance.
10. Documentar decisiones permanentes aquí.
11. No hacer cambios destructivos sin autorización.
12. No hacer commits/push/operaciones Git destructivas sin autorización.

## 16. Registro de decisiones

### 2026-09-22 — Gobernanza de Claude Code

Se establecen tres archivos raíz:

- AGENTS.md: reglas permanentes.
- MEMORY.md: memoria de decisiones.
- SKILL.md: procedimientos repetibles.

AGENTS.md debe referenciar los otros dos y Claude debe consultarlos antes de tareas
relevantes.

### 2026-09-22 — PedidoComercial ERP

Se aprobó vinculación de PedidoComercial con PDV SIESA existente por f430_rowid,
sin escritura en SIESA y sin cambiar el estado comercial al vincular.

### 2026-09-22 — Proforma Green

Se aprobó el cálculo:

solicitado + 1% desperdicio -> paquetes de 32 -> cantidad documentada.

La regla aplica solo a Green Solutions.

### 2026-09-22 — Proformas corporativas

Se aprobó resolución del encabezado corporativo por tenant para Ricol, Flexipack y
Green Solutions, evitando herencia accidental de datos de Ricol.

### 2026-09-22 — Consecutivo de Proforma/Cotización

Decisión: el número interno (numero) de Proforma y Cotización se calcula siempre
como MAX(numero)+1 dentro del tenant autenticado, calculado fresco contra la base
de datos en el momento de crear (dentro de la misma transacción de escritura), no
a partir de un valor cacheado en frontend. Si el usuario edita explícitamente el
número mediante el botón "Editar" del diálogo (hoy solo expuesto en el diálogo de
Proforma; el backend de Cotización también lo admite pero su diálogo actual no
tiene ese botón), el backend respeta el valor recibido tal cual.

Verificado en el código (sin modificar nada) el 2026-09-22:

- server/src/modules/proformas/proformas.controller.ts: crearProforma usa
  `numeroSolicitado ?? (await siguienteNumeroProforma(tx, tenantId))`, y
  siguienteNumeroProforma consulta `tx.proforma.findFirst({ where: { tenantId },
orderBy: { numero: "desc" } })` fresco dentro de la transacción.
- server/src/modules/comercial/cotizaciones.controller.ts: crearCotizacion sigue
  exactamente el mismo patrón con siguienteNumeroCotizacion.
- src/components/proforma-dialog.tsx: el campo "Número de proforma" está
  bloqueado (disabled/readOnly) por defecto y muestra el sugerido de
  GET /proformas/siguiente-numero; el botón "Editar" (ícono Pencil) alterna
  `editandoNumero` y habilita el input; el valor que quede ahí se envía tal
  cual en `numero` al crear, sin importar si fue editado o no.
- Prisma: Proforma, Cotizacion y PedidoComercial tienen `@@unique([tenantId,
numero])` — la unicidad y el aislamiento por tenant están garantizados a
  nivel de base de datos, no solo por la consulta MAX().
- Confirmado también con la suite de integración real
  (proformas.integration.test.ts, describe "Consecutivo"): número manual
  respetado, duplicado del mismo tenant → 409, mismo número en tenants
  distintos no colisiona, creaciones concurrentes sin número manual nunca
  terminan en el mismo consecutivo.

Motivo: evitar que dos empresas/tenants interfieran entre sí en su numeración, y
permitir una corrección manual deliberada (p. ej. continuar una numeración legada)
sin que eso rompa el cálculo automático de la siguiente proforma/cotización.

Impacto: cualquier proforma o cotización nueva sin edición manual siempre continúa
el consecutivo real más alto de su propio tenant; una edición manual se vuelve la
nueva base para el siguiente cálculo automático, sin necesidad de un contador
separado.

Restricciones: no remover el botón "Editar" ni el fallback automático sin una
decisión explícita. No inferir número de otro tenant. No asumir que Cotización
tiene el mismo botón de edición en su diálogo — hoy no lo tiene, aunque el backend
lo soporte.

### 2026-09-23 — Hardening Fase 1-2 (unicidad, gate CI, resiliencia Siesa)

Decisión:

- **Cotizacion.erpRowId**: unicidad por tenant con índice único FILTRADO
  `Cotizacion_tenantId_erpRowId_filtered_uq` (WHERE erpRowId IS NOT NULL), por SQL
  manual — NO `@@unique` (SQL Server trata NULL como comparable; la 2ª cotización sin
  vincular ya lo violaría). Misma técnica que PedidoComercial. `asignarErpCotizacion`:
  mismo erpRowId ya vinculado → 200 idempotente (sin Siesa ni auditoría duplicada);
  erpRowId distinto o CDV ya usado por otra cotización del tenant → 409; P2002 → 409;
  update condicional (`erpRowId IS NULL`) + auditoría en UNA `$transaction`;
  cotización de otro tenant → 404 (nunca revela existencia ajena).
- **Despacho**: `@@unique([tenantId, siesaDocRowId])` plano (campo NOT NULL). `crearDespacho`
  crea despacho+líneas+auditoría en una `$transaction` (cliente base `prisma`, no
  `tenantPrisma`, fijando tenantId); P2002 bajo carrera → 409, nunca 500. El
  `findFirst` previo es solo atajo, no la garantía.
- **Gate de integración obligatorio en CI**: job `backend-integration` (SQL Server
  efímero) corre `npm run test:integration:ci` = `--maxWorkers=1 --no-file-parallelism`
  (evita deadlocks P2034/P2028) + reporte JSON; `test:integration:gate`
  (scripts/verificar-integracion-sin-omisiones.mjs) falla con 0 tests, fallos u
  omitidos (`describe.skipIf(!RUN)` dejaría todo verde sin ejecutar). Job `CI gate`
  exige success de frontend/backend/integración; debe ser _required check_ en main
  (ajuste manual en GitHub).
- **Pool Siesa** (config/siesa.ts): un fallo de transporte o timeout de CONEXIÓN
  invalida el pool (`invalidarSiesaPool`: descarta la instancia memoizada y cierra
  best-effort) para reconectar en la siguiente petición; también ante evento `error`
  del pool (sin listener tumbaría el proceso) o `connected=false`. Un error tardío de
  un pool viejo no invalida al nuevo. Se instrumenta `request().query/batch/execute`
  desde getSiesaPool, así los servicios siesa-*.service.ts no cambian.
- **Timeout de conexión ≠ timeout de consulta**: `connectionTimeout` 15 s vs
  `requestTimeout` 60 s. mssql usa ETIMEOUT para ambos: `ConnectionError`→invalida pool;
  `RequestError`→NO invalida (el pool está sano).
- **502 uniforme**: solo errores MARCADOS como de Siesa (Symbol `ricosoft.siesa.error`,
  `marcarErrorSiesa`, aplicado a errores de conexión y de query del cliente Siesa) se
  traducen en el manejador global a 502 con mensaje fijo. Un ECONNRESET/ETIMEDOUT de
  otra librería sigue siendo 500 genérico, nunca "Siesa no disponible".
  Motivo: cerrar carreras de integridad y hacer verificable/estable la CI.
  Restricciones: no usar `@@unique` sobre columnas nullable en SQL Server; no bajar el
  paralelismo del gate ni permitir tests omitidos; no clasificar errores de red por
  código sin la marca de origen Siesa.

### 2026-09-23 — Consecutivo MONOTÓNICO de Proforma en ConfiguracionComercial (inicio 3890)

Decisión: regla de negocio confirmada — el valor histórico inicial sigue siendo 3890.
`ConfiguracionComercial.siguienteConsecutivoProforma Int @default(3890)` es un contador
por tenant que NUNCA retrocede. Siguiente número efectivo =
max(contador, MAX(Proforma.numero)+1), calculado solo en
server/src/modules/proformas/proformas-consecutivo.ts (siguienteNumeroProforma), con
ambas consultas acotadas a `where: { tenantId }`; lo usan GET /proformas/siguiente-numero,
GET/PUT configuracion-comercial (informativos) y la creación automática. Esto REEMPLAZA la
regla del 2026-09-22 (MAX+1 puro) y la de un commit intermedio (piso solo si no hay
proformas): un manual bajo (p. ej. 5) ya NO mueve la secuencia, sigue 3890.

- crearProforma: en la misma $transaction llama avanzarContadorProforma →
  UPDATE condicional `contador < numero+1` (atómico, jamás baja; manual menor no lo toca;
  crea la fila si el tenant no tiene). Reintenta (máx. 8) ante P2002 de número AUTOMÁTICO,
  P2002 de la fila ConfiguracionComercial (carrera benigna) y P2034; manual duplicado → 409.
- GET configuracion-comercial devuelve `siguienteConsecutivoProforma` = siguiente EFECTIVO.
  PUT lo acepta opcional (sin él, contador intacto): valor < efectivo vigente → 400; solo
  sube (UPDATE condicional). Update + Auditoría (CONFIGURACION_COMERCIAL_ACTUALIZADA con
  datosAnteriores/datosNuevos) en una $transaction: si la auditoría falla, todo revierte.
- Frontend: campo "Siguiente consecutivo de Proforma" (min 3890) en
  configuracion.negocio.tsx > ConfiguracionComercialSection, muestra el 400 inline y exige
  el permiso configuracion.editar (solo lectura sin él).
- actualizarProforma (editar el número de un borrador) no avanza el contador; el MAX(numero)
  del cálculo evita igualmente reusar un número.
  Restricciones: no calcular el consecutivo fuera del helper; no bajar el contador (ni por
  PUT ni por números manuales); migración 20260923140000 (aditiva, default 3890).

### 2026-09-23 — Trazabilidad de Compromiso de Inventario Siesa en Pedidos Comerciales

Decisión (dictamen Lead Architect): el Comprometido de Inventario NO se traslada ni
elimina: sigue en /inventario/comprometidos, ahora rotulado "Comprometido en Siesa".
Gestión Comercial → Pedidos gana trazabilidad de SOLO LECTURA vinculando
`PedidoComercial.erpRowId = t430_cm_pv_docto.f430_rowid` (documento PDV).

- Servicio: server/src/modules/comercial/pedidos-compromiso.service.ts. Une ÚNICAMENTE por
  erpRowId = f430_rowid (+ f430_id_cia = cia del tenant y f430_id_tipo_docto = 'PDV'); nunca
  por número visible ni cliente. Las Proformas jamás cuentan como comprometidas (no se
  consultan). Siesa se lee EN LOTE (1 consulta por cada 500 pedidos vinculados, `IN` con
  parámetros; sin N+1). siesaCiaId sale solo del Tenant autenticado (resolverCiaSiesa);
  ciaId/tenantId del querystring se ignoran. Todo acotado por tenantId.
- DTO por pedido: separa estadoComercial (RicoSoft), estadoSincronizacion (NO_VINCULADO si
  no hay erpRowId) y `siesa.estadoOperativo` (determinarEstadoPedidoVentaSiesa sobre flags
  reales), más cantidades pedida/comprometida/remisionada/facturada. `compromiso` ∈
  SIN_VINCULO_ERP | SIESA_NO_ENCONTRADO | NO_COMPROMETIDO (cant. comprometida = 0) |
  COMPROMETIDO (> 0).
- Endpoints (permiso pedidos_comerciales.ver): GET /comercial/pedidos/:id/compromiso-inventario
  (404 si es de otro tenant; 400 si el tenant no tiene siesaCiaId y hay vínculo; 502 con mensaje
  fijo si Siesa falla) y GET /comercial/pedidos?incluirCompromiso=true (enriquece la página en
  un solo lote; si Siesa falla el listado responde 200 con compromisoDisponible=false).
- Frontend: panel "Compromiso de Inventario" (components/panel-compromiso-inventario.tsx,
  textos en lib/compromiso-inventario.ts) en comercial.pedidos.$id.tsx: "Sin vínculo ERP",
  "No comprometido" y enlace a /inventario/comprometidos?pedido=<PDV> (solo con analitica.ver).
  Restricciones: no unir por número/cliente; no contar proformas; no consultar Siesa por pedido;
  no aceptar ciaId/tenantId del cliente; RicoSoft nunca escribe hacia Siesa.

### 2026-09-24 — Máquina de estados de Proforma y consecutivo de Pedido Comercial

Decisión (dictamen Lead Architect):

- **Proforma.estado** (String VARCHAR(20), default "ENVIADA"): ENVIADA → ACEPTADA →
  PEDIDO_CREADO; ANULADA desde ENVIADA/ACEPTADA. Sustituye a "activa"/"anulada" (la migración
  20260924100000 convierte los datos; además pasa a PEDIDO_CREADO las "activa" que ya tenían
  pedido). PEDIDO_CREADO y ANULADA son INMUTABLES: no admiten edición (PATCH), vincular ERP,
  aceptar ni anular → 409. Fuente única: modules/proformas/proformas-estados.ts (espejo front:
  src/lib/proforma-estados.ts). Las reglas "cotización ya tiene proforma activa" ahora son
  `estado != ANULADA` (una PEDIDO_CREADO sigue bloqueando otra proforma de la misma cotización).
- **POST /api/proformas/:id/aceptar** (PROFORMAS_GESTIONAR): solo ENVIADA → ACEPTADA; UPDATE
  condicional + auditoría PROFORMA_ACEPTADA (antes/después) en una $transaction (dos aceptaciones
  simultáneas: un 200, un 409). anular también es condicional y transaccional.
- **POST /api/comercial/proformas/:id/pedido**: solo con proforma ACEPTADA (si no, 409). En UNA
  $transaction: crea el pedido, pasa la proforma a PEDIDO_CREADO con `updateMany WHERE estado =
'ACEPTADA'` (count 0 → rollback + 409), avanza el contador y audita. Máximo UN pedido por
  proforma: índice único FILTRADO `PedidoComercial_tenantId_proformaId_filtered_uq` (WHERE
  proformaId IS NOT NULL, SQL manual como los de erpRowId; NO @@unique); su P2002 → 409.
- **Consecutivo de pedido**: `ConfiguracionComercial.siguienteConsecutivoPedidoComercial Int
@default(1)`, monotónico por tenant. Siguiente = max(contador, MAX(PedidoComercial.numero)+1)
  (modules/comercial/pedidos-consecutivo.ts), avance por UPDATE condicional dentro de la
  transacción de creación; reintenta P2002 de número/fila del contador y P2034 (máx. 5).
- Handlers con $transaction deben capturar errores (Express 4 no maneja rechazos async: sin
  try/catch la petición se cuelga). aceptar/anular ya devuelven 500 controlado.
- Frontend: Gestión Comercial ya no muestra las columnas "Documento relacionado" ni "ERP";
  detalle de proforma: "Aceptar Proforma" solo en ENVIADA, "Crear Pedido" solo en ACEPTADA, sin
  acciones en PEDIDO_CREADO/ANULADA; "Nuevo pedido" lista proformas ACEPTADA.
  Restricciones: no reintroducir "activa"/"anulada"; no permitir crear pedido fuera de ACEPTADA; no
  declarar @@unique sobre proformaId (NULLs); la transición a PEDIDO_CREADO siempre condicional.

### 2026-09-24 — Gestión Comercial: pestaña Pedidos con "Estado del Pedido UnoEE"

Decisión (sustituye la pestaña "Comprometido en Siesa" del mismo día): NO existe pestaña aparte;
todo vive en la pestaña **Pedidos** de Gestión Comercial (`/comercial/gestion?tab=pedidos`).

- **Bandeja de Pedidos**: GET /comercial/documentos?tipo=pedido&incluirCompromiso=true enriquece
  SOLO la página con el estado en Siesa (una consulta en lote; si Siesa falla, 200 con
  compromisoDisponible=false y se muestra el estado comercial). Por fila: con PDV vinculado →
  estado operativo UnoEE (Comprometido / No comprometido / Facturado / Retenido...,
  `etiquetaEstadoUnoee`); sin documento ERP → "Pendiente de envío a ERP"
  (src/lib/estado-pedido-bandeja.ts).
- **Detalle de pedido**: GET /comercial/pedidos/:id/estado-unoee (permiso pedidos_comerciales.ver;
  pedidos-estado-unoee.service.ts). Caso A (vinculado): cabecera {consecutivo PDV-########, estado,
  valorTotal, descuentos, impuestos} + ítems {referencia, itemRowId, descripción, cantidad, precio
  unitario, subtotal, descuentos, estado, cantidad remisionada, cantidad pendiente}. Caso B (sin
  erpRowId): banner rojo "⚠️ El pedido no ha sido enviado", sin consultar Siesa. Misma regla de
  unión (solo erpRowId = f430_rowid, cia del tenant, tipo 'PDV'). Mapeo de importes (verificar
  contra un PDV real en UnoEE): valorTotal = Σ f431_vlr_neto; descuentos = Σ (dscto_linea +
  dscto_global); impuestos = Σ f431_vlr_imp; subtotal de ítem = cantidad × precio unitario base.
- Inventario: la tarjeta "Comprometido en Siesa" se mantiene y enlaza a la pestaña Pedidos (solo
  con pedidos_comerciales.ver); `/inventario/comprometidos` solo redirige. Se retiraron la tabla
  global por ítem/PDV y el panel "Compromiso de Inventario" anterior.
  Restricciones: no volver a crear pestaña independiente; no unir por número visible ni cliente.

### 2026-09-24 — Semáforo OFICIAL de estado operativo (design system)

Decisión (dictamen de auditoría visual): el flujo comercial y la integración ERP Siesa usan UN
semáforo de cinco tonos, definido como tokens en src/styles.css (`--estado-<tono>-bg|fg|border`,
expuestos a Tailwind como `bg-estado-<tono>-bg`, `text-estado-<tono>-fg`, `border-estado-<tono>-border`):

| Tono    | Fondo / Texto     | Uso                                                                             |
| ------- | ----------------- | ------------------------------------------------------------------------------- |
| success | #ECFDF3 / #166534 | Comprometido, Facturado/Remisionado, Aprobado, Aceptada, Pedido creado          |
| warning | #FFFAEB / #92400E | Pendiente de envío a ERP, Retenido, Backorder, Pendiente de aprobación, Enviada |
| danger  | #FEF3F2 / #B42318 | Error, "El pedido no ha sido enviado", No encontrado en Siesa, Anulada          |
| info    | #EFF6FF / #1D4ED8 | Vinculado, Parcialmente remisionado/facturado                                   |
| neutral | #F1F5F9 / #475569 | Sin vínculo, No comprometido, estados sin semántica                             |

- Fuente única del mapeo estado→tono: src/lib/estado-tono.ts (`tonoDeEstado`); `EstadoBadge`
  (components/ui/badge.tsx) y las variantes `success|warning|danger|info|neutral` de `Badge` lo usan.
  Ninguna vista define colores de estado por su cuenta (nada de `bg-amber-50` suelto).
- Reemplaza la regla anterior "los estados no se codifican por color". Las ACCIONES (botones,
  `--success/--destructive/--warning`) siguen monocromas: los tokens de estado son adicionales.
  El color nunca es el único canal: ícono + texto.
- Accesibilidad: cada par bg/fg cumple WCAG AA (≥ 4.5:1) — lo verifica src/lib/contraste.test.ts
  leyendo styles.css. Texto secundario: slate-500 (AA) — NO usar slate-400 para texto (2.5:1).
- Tablas: `<Table density="compact">` (cabecera h-9, celdas px-3 py-1.5 text-xs) para bandejas y
  detalle de ítems; `numeric` en TableHead/TableCell (text-right + tabular-nums); estados de
  carga/error/vacío con `TableMessageRow` y `EstadoCarga`/`EmptyState` (ui/empty-state.tsx).
  Default "normal" = densidad histórica (las tablas existentes no cambian).
  Restricciones: un estado nuevo se registra en estado-tono.ts (no en la vista); no modificar los
  hex del semáforo sin actualizar contraste.test.ts y esta entrada.

### 2026-09-24 — Auditoría de seguridad y RBAC (P1/P2)

Decisión:

- **Autorregistro**: la cuenta nace `activo=false` (pendiente de aprobación de un administrador);
  no puede iniciar sesión hasta ser activada. Revierte el comportamiento "ACTIVA de una" del commit
  0f41bc7. Mensaje del registro (backend y login.tsx) alineado.
- **Errores en rutas de auth**: `AuthError` (auth.service.ts) = error controlado con mensaje para el
  usuario; cualquier otra excepción (Prisma/infra) → log interno + 500 genérico
  ("No fue posible procesar la autenticación. Por favor, intente más tarde."). Aplica a registro,
  login, seleccionar tenant y cambiar de empresa. Todo `throw` nuevo en auth.service debe ser AuthError.
- **Notificaciones**: `marcarLeida` = un solo `updateMany where { id, usuarioId, tenantId }` (count 0 → 404).
- **Analítica**: `GET /api/analitica/dashboard` exige `analitica.ver` (antes solo sesión); cada sección
  del resumen sigue filtrada por el "ver" de su módulo. analitica.test.ts verifica además que ninguna
  ruta del router quede sin permiso.
- **Permiso `comercial.proformas.aceptar`** (3 segmentos, PERMISOS_SISTEMA.PROFORMAS_ACEPTAR, backend y
  frontend): exigido por `POST /proformas/:id/aceptar` (proformas.gestionar ya NO basta). El catálogo lo
  resuelve en la sección "Aceptación de proformas" del módulo Comercial (`SeccionDef.verDe` permite que
  dependa de `proformas.ver`). Crear el pedido desde una proforma ACEPTADA conserva sus permisos actuales.
  DESPLIEGUE: los roles existentes NO lo tienen; un administrador debe otorgarlo a quien acepte proformas.
- **Config. de negocio**: la pantalla es accesible para quien EDITE alguna sección
  (`inventario.configurar` o `configuracion.editar`, src/lib/config-negocio-permisos.ts, usado por el guard,
  el menú y la página) y cada sección se muestra según su permiso. Backend: GET /inventario/configuracion
  acepta analitica.ver O inventario.configurar; GET /proformas/configuracion-comercial acepta
  proformas.ver O configuracion.editar (quien edita puede leer).
  Restricciones: no exponer error.message crudo en rutas públicas; permisos nuevos de acción se declaran en
  los dos catálogos (backend/frontend) y en catalogo-permisos.ts.

### 2026-09-24 — Ingesta de Cotizaciones desde Siesa CRM (CDV → Cotizacion)

Decisión:

- Fuente: t430_cm_pv_docto con f430_id_tipo_docto = 'CDV' (+ t431 líneas, t120 ítem), compañía = siesaCiaId
  del tenant; identidad = f430_rowid (`Cotizacion.erpRowId`, índice único filtrado por tenant). Lectura en
  lote (encabezados + líneas de a 500), servicio en modules/comercial/cotizaciones-siesa.service.ts.
- **Columnas reales de Siesa** (Reportes/INSPECCION-ESQUEMA-SIESA-2026-09-24.md + verificación en vivo del
  SQL): t430 → `f430_id_moneda_docto` (NO existe f430_id_moneda), `f430_fecha_vcto_cotizacion` (NO existe
  f430_fecha_vto; si viene NULL → fecha + 15 días, `vencimientoEstimado`), `f430_id_cond_pago` (+ descripción
  t208), `f430_tasa_dscto_global_cap` (expuesta en el DTO pero NO aplicada: semántica "cap" sin validar con
  UnoEE); t431_cm_pv_movto (t431_cm_pv_docto_linea NO existe) → `f431_id_unidad_medida`,
  `f431_id_lista_precio`, `f431_rowid_bodega`; IVA = `t433_cm_pv_movto_imp.f433_tasa` (porcentaje 16/19, base
  100, un impuesto por línea CDV; join por f433_rowid_pv_movto = f431_rowid + f433_id_cia, agregado con SUM).
  Moneda vacía → 'COP'. Las CDV reales están en la compañía 1 (Ricol); la 3 (Green) no tiene.
- Endpoint `POST /api/comercial/cotizaciones/siesa/sincronizar` (asyncHandler + cotizaciones.gestionar),
  body `{ desde?, limite? (1-200), guardar? }`. Sin `guardar` solo SIMULA. Con `guardar: true`, cada documento
  en su PROPIA $transaction (cotización + ítems + Auditoría COTIZACION_SIESA_CREADA/ACTUALIZADA): NUEVA →
  crea BORRADOR (numero = consecutivo interno de RicoSoft, `erpNumero` = "COT-CDV-<consec Siesa, mín. 5 dígitos>" (decisión 2026-09-25; antes COT-<consec>),
  erpTipoDocumento CDV, VINCULADO); YA_VINCULADA → se actualiza SOLO si sigue en BORRADOR (UPDATE condicional)
  y se reemplazan los ítems; otro estado → omitida. Un error de un documento no revierte los demás;
  la carrera entre sincronizaciones (P2002 del índice por erpRowId) se reporta como omitida.
- `lib/async-handler.ts` (asyncHandler): obligatorio en handlers async nuevos (Express 4 no maneja rechazos).
- UI: botón "Sincronizar desde Siesa CRM" (solo cotizaciones.gestionar) en la pestaña Cotizaciones de Gestión
  Comercial; diálogo con `desde`, "Simular" y "Sincronizar y guardar", resumen Nuevas creadas / Ya vinculadas.
  Restricciones: no aceptar ciaId/tenantId del cliente; no pisar cotizaciones que ya no son BORRADOR; RicoSoft
  nunca escribe hacia Siesa.

### 2026-09-25 — Auditoría inmutable (ISO 27001 A.12.4)

Decisión: se eliminó la FK `Auditoria_usuarioId_fkey` (migración `20260925150000_rbac_auditoria_inmutable_fk`,
que además crea el índice `Auditoria_usuarioId_idx`) y la relación Prisma `Auditoria.usuario` /
`User.auditoriasHechas`. `Auditoria.usuarioId` queda como columna sin FK. `eliminarUsuario` ya no hace
`auditoria.updateMany`, y el evento `USUARIO_ELIMINADO` se escribe DENTRO de la misma `$transaction` que el borrado
(si falla la auditoría, se revierte todo).
Motivo: impedir la mutación indirecta de filas históricas (antes, borrar un usuario forzaba
`UPDATE Auditoria SET usuarioId = NULL`).
Impacto: el actor (vigente o eliminado) se resuelve EN LECTURA con `adjuntarActores` (`server/src/lib/auditoria-usuarios.ts`):
usuario vigente o, si fue eliminado, el snapshot `{nombre,email}` de su evento `USUARIO_ELIMINADO` (mismo tenant).
Todo lector de Auditoria que necesite el nombre del actor debe usarlo (ya no existe `include: { usuario }`).
`scripts/purgar-auditoria.ts` es solo CLI: exige `--dry-run` previo (vigencia 24 h) antes de `--confirm` y anexa a
`server/logs/purga-auditoria.log` (hash encadenado); ningún controlador HTTP lo invoca.
Restricciones: queda PROHIBIDA cualquier mutación (`UPDATE`/`DELETE`) sobre la tabla `Auditoria` desde código de
aplicación; la única excepción es la purga por retención del script anterior. Solo `INSERT`.

### 2026-12-04 — Endurecimiento de autenticación y seguridad (rama fix/seguridad-login)

Decisión: (1) Login: bloqueo temporal por CUENTA (5 fallos en 15 min -> 429; en memoria del proceso, se reinicia al reiniciar PM2; `lib/login-bloqueo.ts`), JWT fijado a HS256 al firmar y verificar, `JWT_SECRET` >= 32 caracteres al arrancar, `POST /auth/logout` real (incrementa `tokenVersion`: cierra TODAS las sesiones del usuario) y sesión vencida detectada en el cliente. (2) Contraseñas: bcrypt costo 12 (`BCRYPT_COST`; los hashes con costo menor se actualizan al siguiente login correcto) y filtro de contraseñas comunes (lista en `lib/password.ts`, espejo en `src/lib/password.ts`). (3) `cambiarEmailUsuario`: solo un superadmin cambia el correo de otro superadmin y el cambio cierra las sesiones del afectado. (4) Frontend: cabeceras de seguridad (CSP, nosniff, Referrer-Policy, X-Frame-Options, HSTS solo sobre HTTPS) en `src/server.ts` vía `src/lib/security-headers.ts`; redirección a HTTPS opt-in con `FORCE_HTTPS=true` (la CSP lleva 'unsafe-inline' en scripts porque Start inyecta el script de hidratación sin nonce). (5) Límite de 240 peticiones/minuto POR USUARIO y empresa (`middleware/rate-limit-usuario.ts`) en analitica, gerencial, ventas, creditos, conciliacion-cartera, inventario y comercial; el umbral es criterio del asistente, no del responsable. (6) "Olvidé mi contraseña": código de 6 dígitos por correo (tabla `CodigoRecuperacionPassword`, solo HMAC, 30 min, un solo uso, 5 intentos, solicitar 5/15 min por IP), respuesta uniforme, excluye superadmin y cuentas inactivas, sube `tokenVersion`. Usa código y no enlace porque no existe una URL pública del frontend configurada en el backend. (7) Segundo factor TOTP OPCIONAL por usuario (`lib/totp.ts`, sin dependencias nuevas; secreto cifrado AES-256-GCM con llave derivada de `JWT_SECRET`, de modo que ROTAR `JWT_SECRET` obliga a reconfigurar el segundo factor): con él activo la contraseña solo entrega un token `mfa` de 5 min; el código no se reutiliza (`totpUltimoPaso`); un administrador con `usuarios.reset_password` puede quitarlo (anti-escalación sobre superadmins). SIN códigos de respaldo y SIN obligatoriedad por empresa (decisión del asistente para evitar bloqueos; pendiente de decisión del responsable).
Impacto: migraciones aditivas `20261204160000_recuperacion_password` y `20261204170000_segundo_factor_totp`; dependencia nueva solo en el frontend: `qrcode` (+ `@types/qrcode`). El despliegue exige reiniciar el backend y aplicar migraciones.
Restricciones: el 2FA no cubre SIESA ni integraciones; el proveedor de correo saliente (`CORREO_SALIENTE_*`) debe estar configurado para que funcione "olvidé mi contraseña" (si no, 503). Pendientes: actualización mayor de zod en ambos lados, `tar` vía odbc (solo instalación), valor real de `CORS_ORIGIN` en producción NO VERIFICADO.

## 17. Cómo mantener esta memoria

Añadir una entrada cuando exista:

- una decisión arquitectónica;
- una regla de negocio aprobada;
- un contrato API importante;
- una decisión de seguridad;
- una integración externa confirmada;
- una migración relevante;
- una corrección de un bug crítico;
- una restricción que deba evitar regresiones.

No registrar:

- cada archivo tocado;
- cada test ejecutado;
- conversaciones triviales;
- hipótesis no confirmadas;
- información temporal sin valor futuro.

Formato recomendado:

### YYYY-MM-DD — Título

Decisión:
Motivo:
Impacto:
Restricciones:

### 2026-09-28 — Endurecimiento de Bandeja de Importaciones y Tracking Marítimo

Decisión: (1) El tracking marítimo con proveedor `mock` queda bloqueado (ciclo periódico y "Sincronizar ahora" → 409) salvo `TRACKING_MARITIMO_PERMITIR_SIMULADO=true`. (2) La ingesta trae los mensajes más antiguos primero, pagina Gmail, aplica `IMPORTACIONES_MAX_ATTACHMENTS_PER_RUN` por corrida sin truncar correos y deja en ERROR (con detalle) el correo cuyo adjunto no se pudo descargar. (3) El procesamiento respeta proveedor/orden fijados por una persona y reprocesar es idempotente (reemplaza extracciones y excepciones ABIERTAS). (4) Un adjunto con error de extracción genera excepción `OTRO` y el correo no queda RESUELTO. (5) `pdf-text.ts` copia el Buffer a un `Uint8Array` propio (pdf.js ignora `byteOffset`).
Motivo: auditoría del módulo (2026-09-28): riesgo de datos simulados registrados como reales, pérdida silenciosa de adjuntos/correos y estados que dejaban correos detenidos.
Impacto: server/src/modules/importaciones/*, integrations/email, integrations/maritime-tracking, integrations/document-extraction.
Restricciones: PENDIENTES sin decisión — triage `/sin-asignar` sigue usando `isSuperadmin` de sesión (que puede venir de una membresía de tenant); requisitos cumplidos por clasificación de asunto/archivo; búsqueda de producto usa el número de orden; consecutivos `IMP-año-n` sin restricción única; aprobación previa a pagos.

### 2026-10-05 — Importaciones: novedades automáticas, triage y atomicidad (implementación acotada aprobada por Codex)

Decisión: (1) Una novedad AUTOMÁTICA representa la condición observada y solo la resuelve el SISTEMA cuando la condición deja de cumplirse: `resolverNovedadImportacion` responde 409 para `automatica=true` y la UI oculta el botón Resolver. Su ciclo de vida vive en un solo helper (`importaciones-novedades-automaticas.ts`, usado por el motor de seguimiento y el job de tracking): una fila por (orden, regla); condición vigente y fila Resuelta → se REABRE, sin importar quién la resolvió. Una fila heredada resuelta manualmente con la condición vigente NO se suprime: se vuelve a mostrar y el evento `Novedad automática reabierta` registra solo datos ciertos de la fila anterior (id de la novedad, `responsableResolucionId`, nombre y fecha) e indica que el comentario original permanece en el evento `Novedad resuelta` del historial de la orden, que nunca se borra (no se copia por proximidad temporal: ese evento no guarda el id de la novedad). Cada resolución/reapertura automática se escribe en `ImportacionHistorial` en la misma transacción; cambios condicionales (`updateMany`) y P2002 de carrera tolerado. (2) Toda alerta automática (actividad vencida/bloqueada, variación de ETA, falta de actualización) nace con `origen = PorDeterminar`; el responsable de la actividad es contexto, nunca causa; el proveedor de datos de tracking no se asigna como responsable. (3) Rutas `/api/importaciones/bandeja/sin-asignar*` DENEGADAS (403) para todos: `isSuperadmin` es por tenant (usuario hogar o Membresia), no identidad de plataforma; los correos sin tenant quedan en REQUIERE_REVISION hasta que se apruebe una identidad de plataforma. (4) Se eliminó la búsqueda de productos SIESA con el número de orden (no hay matching de producto). (5) Atómicos: crear lote + historial + actividades (+ confirmar orden), crear novedad + historial, cambio de estado/embarque del lote + historial. (6) Con tracking `mock` habilitado explícitamente, novedad/historial/notificación/inbox llevan el prefijo `[SIMULADO]`; el bloqueo por defecto se mantiene.
Motivo: auditoría 2026-10-05 (GET del detalle devolvía 500 al resolver a mano una novedad automática vigente; atribución automática sin evidencia; triage cross-tenant por flag de tenant).
Restricciones: no volver a crear una novedad automática si ya existe la fila de su regla; no suprimir una novedad automática vigente por resolución manual; no atribuir causa en alertas; no reactivar `/sin-asignar` con `requireSuperadmin`. Pendientes sin decisión de negocio: flujo explícito para declarar una alerta automática "no aplicable" (lo definirá Comercio Exterior; hasta entonces no existe); identidad de plataforma para el triage; sincronización dentro del GET; requisitos por evidencia real; fechas originales; consecutivos concurrentes; correcciones post-cierre; aprobación de pagos; reglas de cierre.

### 2026-10-05 — Importaciones: consecutivo anual IMP-año-n asignado en el servidor (implementación solicitada)

Decisión: (1) `codigo` y `numeroOrden` de una orden internacional nueva son SIEMPRE el mismo valor `IMP-<año>-<n>` (n con mínimo 3 dígitos), asignado en el servidor DENTRO de la transacción que crea la orden; un `numeroOrden`/`codigo` enviado por el cliente se ignora. Serie por tenant y por AÑO calendario de Colombia (`America/Bogota`, no UTC); al cambiar de año empieza una serie nueva en 1. (2) Tabla `ConsecutivoImportacion (tenantId, anio, siguienteConsecutivo)` con `@@unique(tenantId, anio)` y FK a Tenant `ON DELETE CASCADE` (migración aditiva `20261005130000_consecutivo_importacion_anual`; NO es la migración de alineación de Compras, que sigue solo como propuesta en `server/docs/`). Siguiente efectivo = max(contador, MAX(consecutivo de `codigo`/`numeroOrden` del año, incluidas órdenes anuladas y eliminadas) + 1): un número usado nunca se reutiliza y el mínimo se calcula desde los códigos existentes (tras IMP-2026-009 → ≥ IMP-2026-010). Código única fuente: `modules/importaciones/importaciones-consecutivo.ts`. (3) Concurrencia: compare-and-set sobre la fila del contador (`UPDATE … WHERE siguienteConsecutivo = <leído>`); perder la carrera (count 0), el P2002 de la primera creación de la fila y P2034 reintentan la transacción completa (máx. 10; después 409). (4) Configuración de negocio: `GET /importaciones/consecutivo` (importaciones.crear O configuracion.editar; es un ESTIMADO, no reserva) y `PUT /importaciones/consecutivo` (configuracion.editar; solo hacia arriba; 400 si es inferior al efectivo; actualización + `Auditoria` CONSECUTIVO_IMPORTACION_ACTUALIZADO en una transacción). (5) «Responsable de la importación»: solo usuarios ACTIVOS con permiso efectivo de crear o gestionar (importaciones.crear o importaciones.gestionar_transito, con sus prerrequisitos) en el tenant activo, calculado con el mismo cálculo de la sesión (rol, permisos directos con revocación, rol inactivo, superadmin, membresías) vía `listarUsuariosConAlgunConjuntoDePermisos` (lib/permissions.ts); la API valida la misma condición al recibir `responsableId` (400 si existe pero no es elegible; 404 si no existe en el tenant). (6) UI: el número se muestra como estimado, no editable, "se confirma al guardar"; tras crear se muestra el número devuelto por la API; listado/detalle no imprimen `numeroOrden` si es igual a `codigo`; se eliminó el panel «Preparación de la orden» (se conservan validación y diálogo de verificación final).
Motivo: la generación anterior (`count()+1`) podía duplicar códigos bajo concurrencia y `numeroOrden` era libre.
Restricciones: no volver a aceptar `numeroOrden` del cliente; no calcular el consecutivo fuera de `importaciones-consecutivo.ts`; no reutilizar números de órdenes anuladas; no editar identificadores históricos. Pendiente de decisión de negocio: la Bandeja Inteligente identifica la orden por `numeroOrden contains <PO del proveedor>`; con numeración IMP ese cruce ya no funciona para órdenes nuevas (cae a "una única orden abierta del proveedor" o excepción ORDEN_NO_IDENTIFICADA) — hace falta un campo propio para la PO del proveedor. Sin índice único de BD sobre `OrdenCompraIntl.codigo/numeroOrden` (puede haber duplicados históricos por el método anterior): la unicidad la garantiza el contador.

### 2026-10-06 — Gestión Humana: catálogo de cargos y "Detalles" del colaborador

Decisión: (1) "Colaborador" en Gestión Humana = modelo `Empleado` (no `Colaborador`, que es de usuarios/departamento). Catálogo `CargoColaborador` por tenant (tenantId NOT NULL, sin cargos GENERALES), `@@unique(tenantId, nombreNormalizado)` (sin tildes/mayúsculas/espacios; el nombre visible se conserva), flags `activo` y `correoCorporativoRequerido` (default true). Nunca se borra: se desactiva. `Empleado.cargoId` nullable + `Empleado.cargo` texto se conserva como snapshot (renombrar un cargo NO reescribe el texto histórico). Departamento (`Empleado.area`) sigue en su flujo, sin vincularse al cargo. (2) `Empleado.correo` pasó a NULL-able. Regla única en `server/src/lib/cargos.ts` (espejo de UI en `src/lib/cargos.ts`): cargo con correo requerido, o sin cargo del catálogo (histórico) → obligatorio; cargo opcional → vacío = null; si se diligencia siempre debe ser corporativo. Se revalida al crear y en `PATCH /gestion-humana/empleados/:id` (cargoId/correo); un cargo inactivo no se puede asignar a nuevos ni cambiar hacia él, pero se conserva si ya lo tenía. `cargoId` es opcional al crear (sin cargo = regla histórica). (3) Detalles: `EmpleadoDetalle` (EPS, ARL, dirección, 2 teléfonos; todo opcional), `EmpleadoFamiliar` (solo nombre y parentesco), `EmpleadoEstudio` (título, institución), `EmpleadoDocumento` (CERTIFICADO_BANCARIO único por colaborador | SOPORTE_ESTUDIO). Sin datos bancarios ni de terceros más allá de lo anterior (agregar cualquier otro requiere aprobación). (4) Soportes: reutilizan `crearUploadArchivo` (PDF/PNG/JPG/WEBP, 10 MB, magic bytes, temp → `moverArchivoDefinitivo` solo tras validar tenant) en `uploads/empleados-documentos/<empleadoId>/`; descarga solo por `GET /empleados/:id/documentos/:documentoId/archivo` (attachment, nosniff, no-store, auditada ANTES de entregar; `archivoRuta` nunca sale al cliente). (5) Permisos nuevos (no se otorgan por backfill: son datos sensibles): `cargos.ver`, `cargos.gestionar` (sección "cargos", exigeVer), `empleados.editar`, `empleados.detalles_ver`, `empleados.detalles_editar`, `empleados.documentos_ver`, `empleados.documentos_gestionar`; las rutas de detalles exigen además `empleados.ver` (`requireAllPermissions`). `/cargos/opciones` (solo activos) acepta empleados.crear|editar o cargos.ver. (6) Auditoría en la misma `$transaction`; solo nombres de campos/tipo de documento, nunca valores ni nombres de archivo.
Motivo: requerimiento de Gestión Humana (cargos con correo configurable, detalles y soportes del colaborador).
Impacto: migración aditiva `20261006100000_cargos_detalles_colaborador`; `server/src/modules/gestion-humana/{cargos,empleado-detalles,empleados}.controller.ts`; `src/components/gestion-humana/*`.
Restricciones: no volver a hacer obligatorio el correo por defecto en cargos opcionales; no exponer rutas de archivos ni servirlos estáticamente; no eliminar cargos físicamente. PENDIENTES sin decisión: confirmación legal/retención de datos de salud y bancarios (Ley 1581/2012) — no se afirma cumplimiento automático; FK compuesta tenant-cargo (hoy la coherencia de tenant la impone la aplicación); la migración y las pruebas de integración no se ejecutaron contra una BD desechable (no hay una configurada).

### 2026-10-28 — Gate de integración en CI: catálogos, dobles de SIESA y sincronizador

Decisión: (1) El job `backend-integration` ejecuta `npm run catalogos:sincronizar` tras `prisma migrate deploy`: los catálogos GENERALES (CatalogoValor con tenantId null: INCOTERM, METODO_PAGO, MONEDA, PAIS_ORIGEN, FORMA_PAGO...) no los crea ninguna migración, y sin ellos la creación de órdenes y pagos responde 400. (2) `inventario-comprometidos.integration.test.ts` usa un doble de `config/siesa` (vi.mock) y su propio tenant con siesaCiaId ficticio; ninguna prueba de CI se conecta a SIESA real. (3) `auth-register.integration.test.ts` reutiliza el tenant `ricol.com.co` si existe y, si no, lo crea y lo borra solo si lo creó. (4) `sincronizarCatalogosGenerales` excluye por id la fila canónica recién creada al desactivar duplicados heredados: con la collation por defecto de SQL Server (sin distinguir mayúsculas) `Transferencia`/`TRANSFERENCIA` y `Cheque`/`CHEQUE` son la misma clave y la sincronización apagaba la fila que acababa de crear (pagos 400).
Motivo: PR #1 — Backend integration fallaba con 44 pruebas falladas y 52 omitidas; el gate anti-omisión se mantiene sin cambios.
Impacto: .github/workflows/ci.yml, server/src/lib/catalogos-generales.ts, pruebas de integración de auth, facturas-siesa e inventario.
Restricciones: no desactivar ni debilitar el gate; la limpieza de Auditoria en pruebas se acota al tenantId de los tenants creados por esa prueba, nunca global. PENDIENTES sin verificar: filas METODO_PAGO TRANSFERENCIA/CHEQUE en bases reales (QA/producción) donde el sincronizador corrió antes del arreglo; handlers de importaciones devuelven 400/500 (no 404) ante un id que no es UUID.

### 2026-11-18 — Verificación del correo en el autoregistro (código de 6 dígitos)

Decisión: (1) Alcance: solo el AUTOREGISTRO; el login, JWT, tokenVersion y selección de empresa no cambian (no hay 2FA en el login). (2) Al registrarse se envía un código de 6 dígitos al correo; la cuenta nace inactiva como antes y con `User.emailVerificacionPendiente=true` hasta escribirlo (`emailVerificadoAt` guarda cuándo). (3) Con la verificación activa, un administrador NO puede activar una cuenta con el correo sin verificar (409 en `cambiarEstadoUsuario`); desactivar no se bloquea. (4) Si alguien se registra con un correo que ya tiene un registro pendiente de verificar, se responde 409 y el frontend pasa a la pantalla del código para escribirlo o pedir otro; no se sobrescribe la cuenta. (5) Código: solo se guarda HMAC-SHA256 (secreto JWT_SECRET) en `CodigoVerificacionCorreo`, vence a los 10 min, un solo uso, máx. 5 intentos (contados atómicamente), solo vale el más reciente, reenvío cada 60 s; mensajes genéricos que no revelan si un correo existe. (6) Interruptor `REGISTRO_VERIFICACION_CORREO_ENABLED` (por defecto false = registro idéntico al anterior); encendido sin proveedor de correo, el registro se rechaza (503) ANTES de crear la cuenta. (7) Auditoría: `USUARIO_CORREO_VERIFICADO` y `USUARIO_CORREO_VERIFICACION_FALLIDA` (módulo "Usuarios y seguridad"). (8) CAMBIO decidido por el responsable tras la primera prueba real (2026-11-18): verificar el correo con el código ACTIVA la cuenta automáticamente (sustituye la aprobación del administrador para el autoregistro con la verificación activa). Sigue naciendo con rol USER y cero permisos, así que no accede a nada hasta que se le asigne un rol; se audita `USUARIO_ACTIVADO` además de `USUARIO_CORREO_VERIFICADO`. Riesgo aceptado por el responsable: un buzón compartido (info@, logistica@, admin@) o de un exempleado cuyo correo siga vivo puede autoactivarse. Con el interruptor apagado el registro sigue pendiente de aprobación manual. Las cuentas verificadas ANTES de este cambio quedaron inactivas y las activa un administrador.
Motivo: requerimiento del responsable del proyecto (verificar que el correo con el que se registra es real).
Impacto: migración aditiva `20261118120000_verificacion_correo_registro`; `server/src/lib/correo-saliente.ts`; `server/src/modules/auth/{auth.errors,verificacion-correo.service,auth.service,auth.controller,auth.routes,auth.schemas}.ts`; `server/src/modules/usuarios/usuarios.controller.ts`; `src/routes/login.tsx`.
Restricciones: no encender el interruptor sin un proveedor de correo saliente registrado; no registrar el código en logs ni auditoría. Proveedor de envío DECIDIDO (2026-11-18): Gmail API con gmail.send vía cuenta de servicio con Domain-Wide Delegation (`server/src/integrations/email/google-workspace-correo-saliente.ts`), con credencial APARTE de la de lectura de la Bandeja de Importaciones (gmail.readonly). Se registra al arrancar en `index.ts` si existen CORREO_SALIENTE_MAILBOX y CORREO_SALIENTE_SERVICE_ACCOUNT_JSON (CORREO_SALIENTE_FROM = remitente visible). Remitente definido por el responsable: no-reply@ricol.com.co (alias) sobre el buzón principal departamento.sistemas@ricol.com.co; proyecto de Google Cloud valid-dragon-510015-b6, cuenta de servicio ricosoft-correo-saliente. PENDIENTES: que un administrador de Workspace autorice el Client ID de esa cuenta para gmail.send (Delegación en todo el dominio) y cargar las variables en el .env del servidor; el envío real NO está probado. Migración generada pero NO aplicada a ninguna base. Si el administrador cambia el correo de un usuario (`cambiarEmailUsuario`), no se pide verificar el correo nuevo (fuera de alcance).

### 2026-11-24 — Control del buzón central de Importaciones

Sistemas controla el buzón central. El piloto usa una etiqueta Gmail y comienza pausado.
La administración requiere el permiso canónico de correo, la empresa administradora activa
y una cuenta designada en el servidor. El JSON delegado de solo lectura permanece en el servidor.

### 2026-11-24 — Bandeja de Importaciones y órdenes desde correo

- Se definieron dos acciones para la Bandeja: vincular un correo a una orden
  existente y crear una orden internacional desde el correo. La creación
  requiere revisión humana y conserva el formulario y el consecutivo
  `IMP` existentes. Implementados localmente el selector y la creación con
  vínculo y auditoría atómicos.
- Las sugerencias por razón social, identificador fiscal y remitente
  registran la evidencia y requieren confirmación humana. La referencia
  explícita que difiere o resulta ambigua mantiene el correo en revisión.
  El acceso a correos sin empresa sigue denegado. El permiso específico
  de RicoSoft para revisarlos queda como opción futura sin alcance aprobado.
- Cuando el correo exacto del remitente identifica a un proveedor, la
  razón social y el NIT que trae el documento se contrastan solo con los
  proveedores de la empresa de ese proveedor. Un homónimo de otra empresa no bloquea el
  correo ni queda como candidato. La regla vive en la función pura
  `hayConflictoIdentidadProveedor` del servicio de matching.
- `SELECCIONAR_ORDEN` registra `IMPORTACION_EXCEPCION_RESUELTA`, con el
  formato que usan los reportes, e `IMPORTACION_CORREO_ORDEN_VINCULADA`.
  Ambos eventos se escriben en la misma transacción que el vínculo.
- El piloto controlado por etiqueta validó conexión, ingesta y extracción
  de PDF en producción. La asociación positiva con una orden sigue pendiente.
  Ricol no tiene un ambiente de pruebas consolidado.
- Ruta de ejecución y criterios de aceptación en
  `server/docs/bandeja-importaciones.md`.

### 2026-11-25 — Varios buzones de Importaciones

- Ricol opera logistica@ricol.com.co, gisela.salazar@ricol.com.co y
  auxiliar.compras@ricol.com.co. Sistemas registra, aprueba, verifica y activa
  cada cuenta en Configuración → Monitoreo. Las direcciones y etiquetas quedan
  en RicoSoft. La credencial de Gmail de solo lectura se aprovisiona en servidor.
- El buzón define el tenant del correo desde el alta. La Bandeja de Ricol
  muestra todos los orígenes de cada caso. El responsable inicial es el del
  primer buzón que lo ingiere con éxito. Sistemas puede reasignar con auditoría.
- Un ciclo lee los buzones activos en secuencia con límites y cancelación por
  buzón. La omisión por conflicto de empresa se guarda por buzón e ID Gmail,
  sin exponer el caso del otro tenant. El procesador exige una ingesta completa.
- Los correos del piloto sin origen conservan su historial. Los pendientes,
  en revisión o con error de Ricol pueden reencolarse por acción explícita
  con permiso de procesamiento. Los históricos sin empresa conservan el
  aislamiento anterior.
- Migraciones aditivas: 20261125120000_buzones_importaciones y
  20261125150000_ingesta_segura_buzones. Aplicadas en ricosoft_integration local.
  Pendiente: verificar el UUID de Ricol y registrar los buzones en producción.

### 2026-11-20 — Gestión Humana: auditoría integral, Fase 1 y decisiones del responsable

Decisión (respuestas del responsable a la auditoría `Reportes/AUDITORIA_INTEGRAL_GESTION_HUMANA_2026-11-20.md`): (D-01) La fuente CrossChex debe tener un tenant PROPIETARIO definido en el servidor; si no está configurado o no coincide, la sincronización falla cerrada. Ningún tenant puede apropiarse de la fuente global por tener `biometrico.configurar`. Implementado como FALLO CERRADO (sin asignar propietario por suposición): el propietario se declara con la variable de entorno `CROSSCHEX_TENANT_PROPIETARIO_ID` (id del Tenant; helpers `leerTenantPropietarioCrossChex`/`esTenantPropietarioCrossChex` en `crosschex.config.ts`). Sin ella, o si la fuente es de otro tenant, `sincronizarFuenteBiometrica` y `dryRunImportacionHistorica` lanzan `FuenteBiometricaSinPropietarioError` antes de crear el log o abrir el .mdb (cubre job, sincronización manual —409— y CLI), y `usuariosDelBiometrico` no devuelve nombres. SEG-01 (decisión 2026-11-20): el script de diagnóstico `scripts/explore-crosschex.ts` también exige el propietario configurado y que sea un Tenant existente (`exigirPropietarioCrossChexConfigurado`); la consola no es una vía para saltarse D-01. Con la variable vacía la sincronización queda DETENIDA y Monitoreo lo muestra cada ciclo. Crear/activar fuentes no se bloqueó (no se pidió). Propietario confirmado el 2026-11-20: el responsable configuró en el `.env` del servidor `CROSSCHEX_TENANT_PROPIETARIO_ID` con el tenant de RICOL (`704858c1-3f56-467b-b658-7e7f2d77175c`), dueño de la única fuente ("CrossChex Principal") y la sincronización se reanudó. En QA/producción la variable debe configurarse por separado. (D-02) La empresa del colaborador (RC/FL/GR) se deriva del tenant autenticado en el SERVIDOR; el `empresaId` del cliente se ignora. Fuente de verdad: `Tenant.dominioCorporativo` cruzado con `DOMINIO_POR_EMPRESA` (`empresaIdDelTenant` en `server/src/lib/dominios.ts`); sin dominio o con uno ajeno al grupo, el alta responde 409 (sin empresa por defecto). La UI muestra la empresa del tenant en solo lectura. (D-03) Eliminar un estudio SIN soportes requiere `empleados.detalles_editar` (ruta); CON soportes exige además `empleados.documentos_gestionar` (con sus prerrequisitos), evaluado dentro de la `$transaction` sobre la misma lectura de soportes; sin él, 403 sin borrar nada. La auditoría `EMPLEADO_ESTUDIO_ELIMINADO` registra solo la CANTIDAD de soportes borrados, nunca sus nombres. La UI deja el botón visible pero deshabilitado, con la razón como tooltip en un contenedor (el `Button` deshabilitado tiene `pointer-events-none` y no mostraría su propio `title`). (D-04) Al liquidar o eliminar un colaborador se conservan sus datos e historial, pero sus vínculos `EmpleadoBiometrico` activos se desactivan en la misma `$transaction` que el cambio y la auditoría. No se aceptan permisos laborales, faltas ni asociaciones biométricas NUEVAS de un colaborador liquidado (409) o eliminado (404); REACTIVAR una asociación de un colaborador liquidado o eliminado responde 409 en ambos casos; y la importación no enlaza marcaciones a colaboradores eliminados o liquidados. Permisos `Pendiente` (subdecisión de D-04, 2026-11-20): no se aprueban permisos de colaboradores liquidados o eliminados. Al liquidar/eliminar, sus permisos `Pendiente` se cierran como `Rechazado` (estado YA existente; no se crean estados nuevos sin consultar) en la misma `$transaction`, sin borrarlos, y la auditoría del cambio registra cuántos se cerraron. Para pendientes anteriores, `actualizarEstadoPermisoLaboral` solo admite `Rechazado` si el colaborador está liquidado o eliminado (otro estado => 409). La lista de permisos devuelve `colaboradorVigente` y la UI muestra "Aprobar" deshabilitado con un aviso visible para esos permisos ("Rechazar" sigue disponible). (D-05) El departamento asociado al cargo debe autocompletarse en la UI al elegir el cargo, mostrando el cambio claramente; NO se reemplaza en silencio un departamento elegido por el usuario. Esto sustituye la frase de la decisión 2026-10-06 (1) "Departamento sigue en su flujo, sin vincularse al cargo": desde `ca64bd6` el cargo tiene `departamentoId` opcional. Pendiente de implementar (Fase 2). (D-12) Cada sección (colaboradores, permisos laborales, faltas, biométrico) exige su permiso de LECTURA para mostrarse o permitir acciones, además de validar crear/editar en el backend. Pendiente de implementar (Fase 4). (D-18) La migración `20261120160000_cargo_departamento` resolvió el error donde se validó; NO VERIFICADO si está aplicada en QA y producción.
Fase 1 implementada (sin despliegue): recuperación de candados biométricos `EN_CURSO` en cada ciclo del job (excluye las corridas vivas del proceso; una corrida liberada se detiene antes del siguiente lote y no reescribe su FALLIDO); el servicio de sincronización exige fuente activa y única también para el CLI; usuarios del reloj fallan cerrado con más de una fuente activa; mensajes genéricos hacia Monitoreo (sin nombre de fuente ni ruta del MDB); departamentos con cargos bloquean eliminar (409) y el paso GENERAL→TENANT si hay cargos de otros tenants.
Motivo: auditoría integral del módulo solicitada por el responsable (2026-11-20).
Impacto: `server/src/integrations/crosschex/{crosschex.config,index}.ts`; `server/.env.example`; `server/src/jobs/crosschex-{sync.job,recovery}.ts`; `server/src/modules/gestion-humana/{biometrico-import.service,biometrico-usuarios.service,biometrico-fuentes,biometrico-sincronizaciones,biometrico-asociaciones,empleados,empleado-detalles,permisos-laborales,faltas}.controller/service.ts`; `server/src/modules/departamentos/departamentos.controller.ts`; `server/src/lib/dominios.ts`; `src/lib/gestion-humana-alta.ts`; `src/routes/gestion-humana.tsx`. Sin cambios de schema ni migraciones.
Restricciones: antes de desplegar D-02, confirmar que los tenants Ricol, Flexipack y Green tienen `dominioCorporativo` (si falta, el alta de colaboradores responde 409). Los colaboradores ya guardados con un `empresaId` incorrecto (p. ej. "RC" en otro tenant) NO se corrigieron: la limpieza de datos requiere una decisión aparte. Pendiente sin decisión: D-06 a D-23 del reporte; el dominio corporativo del tenant Green Solutions está guardado como `greesolutions.com.co` y no coincide con `greensolutions.com.co` de `DOMINIO_POR_EMPRESA`: con D-02 el alta de colaboradores en Green responde 409 hasta corregirlo (NO VERIFICADO cuál es el dominio real). Fase 2 pendiente de autorización. Nota operativa: el backend de la oficina corre con `tsx watch` desde la carpeta de trabajo, así que los cambios sin commit quedan activos al guardarse.

### 2026-12-03 — Conciliación bancaria de cartera: copia de trabajo (Fase 2) y decisiones del responsable

Decisión: (1) La conciliación bancaria es una HOJA DE TRABAJO previa a la aplicación manual del pago en SIESA: RicoSoft nunca escribe en SIESA y la cartera en vivo (`/creditos/cartera-siesa`) no se modifica. La copia de trabajo vive en una pestaña nueva de Créditos y se sincroniza bajo demanda ("Traer de SIESA"). (2) La cartera de la copia es SOLO de clientes y de facturas de venta: filas abiertas de `t353` que cruzan con `t461` (por `f353_rowid_docto = f461_rowid_docto` y misma compañía) de terceros en `t201`, saldo > 0, en COP. `t201` por sí sola NO discrimina. Quedan fuera los comprobantes de egreso (`CE`), los anticipos sin tipo (tributos aduaneros), las notas y las `FV` de 2013-2014 sin `t461` (decisión del responsable). Una factura de exportación en USD entra con su saldo en COP marcada con su moneda. En Ricol, GREEN SOLUTIONS (NIT 901411539) y FLEXIPACK DE COLOMBIA (NIT 900215771) se EXCLUYEN de la copia; FLEXIBLES TOCANCIPA entra. La exclusión vive en `CarteraConciliacionTerceroExcluido` y se administra con `server/scripts/excluir-tercero-cartera-conciliacion.ts`. (3) De los extractos solo se procesan ABONOS; las sugerencias automáticas son SOLO por coincidencia exacta; los pagos parciales o repartidos son manuales y el sobrante queda pendiente. Un abono nunca se convierte en aplicación sin confirmación humana. Los abonos sin coincidencia, sin nombre o que no son de clientes PERMANECEN en revisión: no se descartan ni se cierran. Un movimiento no clasificable con certeza no recibe sugerencias ni se aplica hasta que una persona lo verifique como abono. (4) Saldo: una aplicación sigue descontada de la copia hasta que una persona verifica su reflejo en el saldo sincronizado; la sincronización solo OBSERVA (nunca libera el descuento ni marca el pago como reflejado). (5) Eliminar una aplicación es definitivo pero deja auditoría con foto de lo borrado y solo se permite si nunca se marcó como registrada en SIESA; si alguna vez se marcó, solo se anula (la fila se conserva). (6) Permiso `creditos.conciliar`: exige también `creditos.ver` mediante la sección `creditos_conciliacion` del catálogo (con `sufijos`/`verDe`); la sección `creditos` existente NO cambió (sus rutas siguen sin exigir ver).
Verificado en vivo (solo lectura, 2026-12-03, compañía 1): `f353_rowid` es la PK de `t353` (`PK_t353`); entre filas abiertas con saldo > 0 no hay claves documento+cuota repetidas; `t461` no repite `f461_rowid_docto`; `CE` = COMPROBANTE DE EGRESO (`t021`); el `total_db` de `t353` ya viene neto de retención (= `f461_vlr_cxc`); una factura saldada NO desaparece de `t353`: queda con `f353_fecha_cancelacion` y `total_db = total_cr`, por eso la sincronización consulta por clave las filas conocidas y distingue CANCELADA de NO_ENCONTRADA.
Motivo: requerimiento de Cartera (cruzar pagos de extractos con facturas con revisión humana) sin tocar la vista en vivo ni escribir en SIESA.
Impacto: migración aditiva `20261203120000_cartera_conciliacion_copia` (3 tablas nuevas: copia de facturas, terceros excluidos, registro de sincronizaciones); módulo `server/src/modules/conciliacion-cartera` (`/api/conciliacion-cartera`: `GET /facturas`, `POST /sincronizar`); lectura `siesa-cartera-conciliacion.service.ts`; planificador puro `domain/creditos/conciliacion-sincronizacion.ts`; pestaña "Conciliación bancaria" en `src/routes/creditos.tsx`.
Estado: la migración se aplicó en `saas_dev` el 2026-12-03 (QA y producción: NO VERIFICADO / pendiente). En `saas_dev` se cargaron las exclusiones de Ricol con `--todos` (cada NIT tiene DOS terceros en SIESA: Green rowid 25635 y 25647; Flexipack rowid 727 y 5094; el NIT no basta como identidad) y se hizo la primera sincronización: 1.272 facturas abiertas de 255 clientes por 12.254.102.684,45 COP, igual a una consulta independiente a SIESA; una segunda sincronización no cambió nada. Restricciones: en otro ambiente, cargar las exclusiones ANTES de la primera sincronización o se copiarán también Green y Flexipack. Fases 3 y 4 (extractos en PDF, cruce, aplicaciones) siguen pendientes: bloqueadas por PDFs reales de cada banco; cómo sugerir cruces con diferencias (retenciones distintas, comisiones, pagos consolidados) sigue sin decidir, como el editor de valor de una aplicación y las notas de investigación. NO VERIFICADO: qué cambia exactamente en `t353` al contabilizar un pago a mano, y las compañías 2 (Flexipack) y 3 (Green).

### 2026-12-03 — Conciliación bancaria de cartera: extractos en PDF y aplicaciones (Fases 3 y 4)

Decisión: (1) Los extractos se suben en PDF con texto (sin OCR) y SOLO se procesan los abonos; los débitos se leen para el cuadre pero nunca se sugieren ni se aplican. (2) El lector es GENÉRICO y no adivina: un movimiento es ABONO_CIERTO solo con evidencia explícita (columna de crédito identificada por su encabezado o marca "CR"); el débito, por columna de débito, marca "DB" o importe negativo; todo lo demás —p. ej. un importe positivo en una columna única de "Valor"— es NO_CLASIFICABLE y no recibe sugerencias ni se puede aplicar hasta que una persona lo verifique (acciones "Es abono" / "Es débito", con permiso, tenant y auditoría; "Es débito" reclasifica, no descarta). (3) Las sugerencias son SOLO por coincidencia exacta de valor (una factura, o la suma de TODAS las facturas abiertas de un cliente); un valor que coincide con varias facturas es AMBIGUO y no se elige; una diferencia de valor no sugiere; los pagos parciales o repartidos son manuales y el sobrante del abono queda pendiente. Los abonos sin coincidencia, sin nombre o que no son de clientes PERMANECEN en revisión: no existe acción de descarte. (4) El cuadre cuenta cada movimiento una sola vez, en valor absoluto y con aritmética exacta; el extracto avanza "con pendientes". NO se compara con los totales impresos por el banco (formato no verificado): la pantalla lo dice. (5) Aplicación: LISTA_PARA_SIESA → MARCADA_EN_SIESA → REFLEJADA, solo por acción de una persona; ambas primeras descuentan del saldo por conciliar hasta que una persona verifica el reflejo. La sincronización solo OBSERVA (COINCIDE, PARCIAL, SIN_BAJA, SALDO_SUBIO, BAJA_MAYOR, o el estado de la fila en SIESA): nunca libera el descuento ni marca nada; si no coincide, verificar exige nota. Mientras no se verifique puede verse el "efecto doble" (saldo de SIESA ya bajó y la aplicación aún descuenta); es deliberado y se muestra por separado. (6) ELIMINAR una aplicación es definitivo pero deja auditoría con una foto de lo borrado y solo vale si NUNCA se marcó (`primeraMarcaEn` nula, que no se borra ni se sobrescribe); si alguna vez se marcó, solo se ANULA (conserva la fila) y debe devolverse antes a la lista.
Verificado: con SQL Server real (saas_dev) en un tenant temporal, 31 comprobaciones con los controladores reales —incluida una carrera real de dos confirmaciones simultáneas (gana exactamente una) y el aislamiento entre tenants—. La limpieza del tenant temporal se hizo al terminar.
Impacto: migración aditiva `20261203180000_extractos_aplicaciones_conciliacion` (3 tablas: `ExtractoBancario`, `ExtractoMovimiento`, `CarteraConciliacionAplicacion`; relaciones secundarias con `NoAction` por la restricción de cascadas de SQL Server), aplicada en `saas_dev`; módulo `server/src/modules/conciliacion-cartera` (extractos, aplicaciones, clientes); lector `server/src/integrations/extractos-bancarios` (conserva posiciones X, que el extractor antiguo `pdf-text.ts` descarta); lógica pura en `server/src/domain/creditos/conciliacion-{saldo,matching,extracto}.ts`; PDFs en `server/uploads/extractos-bancarios/<id>/` (carpeta privada, no estática, ignorada por Git). Pantalla: la pestaña "Conciliación bancaria" repite la distribución de Cartera Siesa (KPIs, barra, filtros, clientes expandibles) y añade sub-pestañas Extractos y abonos, Listos para SIESA, Por verificar reflejo e Historial.
Restricciones: el lector SOLO se validó con PDFs SINTÉTICOS generados en las pruebas; NO HAY extractos reales de ningún banco en el repositorio y su comportamiento con los formatos reales NO ESTÁ VERIFICADO: ante la duda clasifica como NO_CLASIFICABLE o cuenta la línea como no interpretada. Supuestos documentados del lector: fechas con año completo y día primero salvo evidencia del propio extracto, separadores de miles/decimales deducidos del formato. Pendiente de decisión: cómo sugerir cruces con diferencias (retenciones distintas, comisiones, pagos consolidados), editor del valor de una aplicación, notas de investigación en abonos, motivo/permiso de eliminar más estrictos. Las fechas de SIESA llegan a medianoche UTC: mostrarlas con zona UTC (el desglose en vivo de Cartera Siesa, anterior a este trabajo, las muestra en hora local y puede verse un día antes en Colombia).

### 2026-12-04 — Retenciones de la proforma creada desde pedido: llaves de Siesa (rama fix/proforma-retenciones-siesa)

Decisión: al crear una proforma desde un pedido, las retenciones se calculan como la factura real de Siesa (no con los % fijos de ConfiguracionComercial). Por clase (renta=1, reteIVA=2, ICA=3/34) que el cliente tiene activa en t047 (sucursal de facturación del PDV, f430_id_sucursal_fact): la llave es la del cliente o, si no la fija, la del grupo impositivo del ítem (t120 → t115, preferida la regla sin geografía). Parámetros de la llave en t040 (tasa, porcentaje_base, base_minima). Se agrupa por llave; base = bruto (IVA para reteIVA) × %base; solo hay retención si la base ≥ base mínima (solo en COP). La Proforma conserva un % por clase: se guarda el % efectivo (retención/base de la clase, 4 decimales); por eso `retencionPct`, `retencionIvaPct` e `icaPct` pasaron a DECIMAL(7,4) (migración `20261204180000_proforma_retencion_pct_4_decimales`).
Código: `calcularRetencionesSiesa` (pedidos-proforma.ts, pura) y `leerConfiguracionRetencionSiesa` (pedidos-siesa.service.ts, solo lectura); reemplazan a `retencionesDeCliente` y `leerAplicaRetencionesCliente`. Sin llave resoluble: % de la configuración de la empresa + advertencia en log.
Validación: contra facturas reales de Siesa (cias 1-3) coincide ~94-97%. NO VERIFICADO: descuentos como base, moneda distinta de COP, ICA por municipio, reteIVA de la cia 3 sin regla t115. Editar la proforma después recalcula con el % efectivo guardado.

### 2026-12-04 — Auditoría comercial: pedido ANULADO sin proforma y endurecimientos

Decisión del responsable: un pedido ANULADO NO puede generar proforma (409 en `crearProformaDesdePedido`; la UI oculta "Crear proforma"). El borrado de pedidos NO tiene alcance definido: no se modificó. Anular un pedido ya vinculado a un PDV de Siesa, el permiso que gobierna el CRM/oportunidades, la inclusión de cotizaciones (CDV) en la lista de pedidos del cliente y las reglas de cantidades/estados terminales de Despachos siguen SIN DEFINIR (pendiente con logística/comercial).
Cambios: (1) `crearRouterAsync` (lib/async-handler.ts) en las rutas de comercial, proformas, despachos, ventas, oportunidades y objetivos: un error en un handler async llega al manejador global en vez de dejar la petición colgada (Express 4). (2) `actualizarProformaSchema` ya no acepta `cotizacionId`/`cotizacionIdExterno` (solo se fijan al crear; evitaba ligar una proforma a una cotización de otro tenant); la edición reclama la fila con `updateMany` condicionado por estado dentro de la transacción (409 si cambió). (3) `cambiarEstadoPedido`: transición condicional por estado + auditoría en una `$transaction`. (4) Objetivos: reactivar un CANCELADO valida el traslape; fechas inválidas -> 400. (5) Despachos: ids no GUID -> 400. (6) Tope `LIMITE_CONSECUTIVO` (2.000.000.000) en número/consecutivo de proforma. (7) Frontend: Enviar/Anular/Crear proforma de cotización con `cotizaciones.gestionar` (+ `proformas.gestionar`), Anular pedido con `pedidos_comerciales.gestionar`, fechas de la ficha 360 con `formatearFechaDocumento`, claves de caché de Auditoría con `tenantId`.
Ampliación (misma fecha): transición condicional + auditoría atómica también en cotizaciones (cambio de estado), despachos (estado, novedades), oportunidades (crear seguimiento, completar compromiso) y objetivos (crear/editar/eliminar); `crearPedidoDesdeProforma` reclama la proforma y lee encabezado/ítems DENTRO de la transacción; objetivos validan metas (>=0, <=999.999.999.999.999, al menos una meta) y fechas en el PATCH; filtro `hasta` de la bandeja cubre el día completo y el de facturas del cliente es inclusivo; el diálogo de proforma solo envía `numero` si se pulsó "Editar" y aplica las tasas de retención cuando la configuración carga. HECHO y aplicado a saas_dev (2026-12-04): migraciones `20261205100000_backfill_permiso_proformas_aceptar_usuarios` (respeta revocaciones, idempotente) y `20261205101000_proforma_cotizacion_activa_filtered_unique` (índices únicos filtrados; la constante del filtro debe ser VARCHAR 'ANULADA', no N'...'; un P2002 con target /cotizacion/ responde 409). PENDIENTE: tope de 500 de la bandeja, límite en listas de oportunidades.

## 2026-12-04 — Panel de Roles por Área, cobertura RBAC y vitest

Decisión técnica: `AREAS_PERMISO` (server/src/lib/catalogo-permisos.ts) agrupa cada módulo en UNA área/departamento solo para presentación (permisos.controller → `jerarquia.areaClave/areaNombre` → configuracion.roles.tsx agrupa Área → Módulo → Sección); no cambia códigos ni autorización. Mapa RATIFICADO por el responsable (2026-12-04), con Cartera y Contabilidad como áreas separadas (creditos→Cartera, facturacion→Contabilidad). Test `catalogo-areas.test.ts`. Cobertura RBAC dinámica: `rbac-cobertura-rutas.test.ts` monta la app real con un usuario sin permisos y exige 403 en toda ruta; las únicas excepciones viven en `rbac-excepciones.ts` con su razón (agregar una ruta sin permiso hace fallar el test). Permiso `objetivos.asignar` está declarado pero NO lo exige ninguna ruta (decorativo; sin decisión de eliminarlo). vitest: la letra de unidad en minúscula del cwd en Windows duplicaba módulos y rompía vi.mock (fallos intermitentes); `vitest.config.mts` normaliza `root`.

## 2026-12-04 — Navegación de Configuración

Decisión técnica: las secciones de /configuracion se definen UNA vez en `src/lib/configuracion-secciones.ts` (ruta, grupo, permiso) y alimentan el layout (barra lateral agrupada Acceso/Datos maestros/Negocio/Integraciones y control/Comunicación + buscador sin tildes), el redirector y el guard por sub-ruta; los permisos son los mismos de las pestañas anteriores. Nueva sección `Resumen` (alertas de roles/departamentos desde /roles y /departamentos, sin endpoints nuevos). Roles: buscador de permisos, áreas contraíbles y contador de activos por área. NO hecho: dividir pantallas grandes (Usuarios, Publicaciones) y unificar estados vacíos/errores.

## 2026-12-04 — Herramientas de administración de accesos

Nuevos endpoints de solo lectura: `GET /usuarios/:id/permisos-efectivos` (usuarios.ver; mismo cálculo que la autorización real vía `lib/permisos-detalle.ts`; usuario de otro tenant = 404), `GET /usuarios/resumen-acceso` (usuarios.ver) y `GET /roles/incoherencias` (roles.ver). UI: diálogo de permisos efectivos en Usuarios; en Roles, Duplicar, Comparar y Historial (auditoría filtrada por `entidadTipo`/`entidadId` vía search params); Resumen con alertas de usuarios sin rol/rol inactivo y roles incoherentes. `objetivos.asignar` queda como permiso RESERVADO (sin función que proteger; no eliminado): `permisos-huerfanos.test.ts` obliga a que todo permiso nuevo se use en el backend o se justifique en su lista. NO hecho: dividir Usuarios/Publicaciones, unificar estados vacíos/errores, y los pendientes de negocio que requieren decisión.

## 2026-12-05 — Importaciones: endurecimiento acotado

Decisión técnica: (1) Monitoreo → Procesos muestra un aviso del tracking marítimo cuando el proveedor es SIMULADO (hoy siempre: el job fija el adapter mock y `TRACKING_MARITIMO_PROVIDER` no tiene efecto; documentado en `.env.example`); con `TRACKING_MARITIMO_PERMITIR_SIMULADO=true` el aviso advierte que se registran datos inventados. (2) Los ids de ruta de importaciones y de su Bandeja que no son GUID responden 400 (`lib/params-guid.ts`). (3) Comentarios del esquema alineados con el código: estados de correo (`ESTADOS_PROCESAMIENTO_CORREO`, sin MATCHEADO) y tipos de excepción (4 en uso, 3 reservados). (4) Consecutivo `IMP`: NO se añadió índice único; `server/docs/diagnostico-duplicados-importaciones.sql` (solo lectura) debe correrse en QA/producción primero (saas_dev tiene 0 órdenes, no es evidencia). Pendientes sin decisión: campo de PO del proveedor, historial de transiciones, reglas de cierre, aprobación de pagos.

### 2026-12-06 — Despachos Fase 1 (decisiones del responsable)

Decisiones: (1) una REMISIÓN de Siesa significa que la mercancía sale o ya salió: un Despacho puede originarse desde una remisión de un pedido vinculado (`origenTipo` = REMISION, `siesaDocRowId` = f460_rowid_docto) además de la factura (`origenTipo` = FACTURA, f461_rowid_docto); unicidad `(tenantId, origenTipo, siesaDocRowId)`. (2) Nunca se prepara/despacha/entrega MÁS de lo solicitado; sí menos. (3) Un despacho ENTREGADO/ENTREGA_PARCIAL se puede corregir (líneas y encabezado) pero exige `motivo` (auditoría LINEA_CORREGIDA / ENCABEZADO_ACTUALIZADO); CANCELADO/DEVUELTO son inmutables (409). (4) Cartera es solo ALERTA INFORMATIVA en el detalle del despacho (IndicadorCreditoCliente vía el pedido; requiere `creditos.ver`); nunca bloquea. (5) Flota mixta: Vehículo/Conductor/Transportador como maestros propios queda para la Fase 2 (hoy texto libre).
Implementado: `Despacho.pedidoComercialId` (nullable, derivado en servidor: por la remisión elegida o factura→remisión→PDV→`PedidoComercial.erpRowId`; mejor esfuerzo, NO VERIFICADO EN VIVO que `f460_rowid_docto_factura` = `f461_rowid_docto`); `POST /despachos/desde-remision`, `PATCH /despachos/:id`, PREPARADO exige `cantidadPreparada` en cada línea (faltantes permitidos y auditados), filtros `atrasados`/`documentoSearch`/`pedidoComercialId`, `resumen.atrasados`, aviso al creador del pedido, tarjeta "Seguimiento logístico" en el pedido. Migración `20261206100000_despachos_origen_pedido_indices`. Tipo `EstadoDespacho` del servicio de pedidos renombrado a `EstadoRemisionadoPedido`. PENDIENTE: dirección de entrega sin prellenar (NO VERIFICADO dónde vive en el cliente); Fases 2-6 (maestros de flota, viajes/rutas, evidencia de entrega, OTIF "In Full", integraciones).
Ajuste (2026-12-06, mismo día): un despacho creado desde REMISIÓN nace en estado DESPACHADO (fechaDespacho = ahora; líneas preparada=despachada=cantidad remisionada; auditoría PEDIDO_RECIBIDO + ESTADO_DESPACHADO) y sigue EN_TRANSITO → ENTREGADO. En el pedido, "Parcialmente remisionado" se muestra como en despacho y "Remisionado completo" como despachado.
Ruteo de Despachos (2026-12-06): `despachos.tsx` es un layout con `<Outlet />` (guard `despachos.ver`), el listado vive en `despachos.index.tsx` y el detalle en `despachos.$id.tsx`. Sin el Outlet el detalle no se renderizaba. Gotcha: al mover una ruta con solo `despachos.index` + `despachos.$id`, el plugin del build generó un `routeTree.gen.ts` incoherente (parent inexistente → "página no encontrada"); la estructura layout + index + $id lo evita.
Eliminar despachos (2026-12-06, pedido del responsable): `DELETE /despachos/:id` (permiso `despachos.gestionar`, cualquier estado) exige `motivo`; borra despacho + líneas + novedades (cascada) y deja en Auditoría el evento `DESPACHO_ELIMINADO` con resumen (el historial previo del despacho se conserva). Libera el documento de origen para volver a crear el despacho. Botón "Eliminar" en el detalle.
Sincronización automática de despachos (2026-12-06, Fase A decidida por el responsable): SOLO desde la remisión. Cada remisión nueva de un pedido vinculado (`erpRowId`) crea su despacho DESPACHADO con actor "Sistema (sincronización con Siesa)" (`responsableId` = UUID nulo, auditoría `usuarioId` null); pedido ANULADO cancela los despachos que no salieron (≤ CARGADO) y deja una novedad en los que van en ruta; remisión anulada en Siesa con despacho vivo → una novedad (sin cancelar). ENTREGADO sigue MANUAL (Siesa no conoce la entrega). Idempotente por la unicidad (tenantId, origenTipo, siesaDocRowId). Disparadores: job `despachos-sync` cada minuto (`DESPACHOS_SYNC_ENABLED=true` para encenderlo; `DESPACHOS_SYNC_CRON`, por defecto `* * * * *`; una consulta Siesa por bloque de 500 PDV, ventana de pedidos de 120 días), `POST /despachos/pedido/:pedidoId/sincronizar` (despachos.ver; el panel del pedido lo llama al abrir) y la anulación del pedido. La Fase B (despacho de planificación antes de la remisión) queda pendiente.

## Cobranza: snapshots de cartera y gestión de cobro (2026-12-07)

- Prototipo para escalar: no hay requisitos validados por el área; se reutiliza `creditos.ver/gestionar` (sin permisos nuevos).
- Modelos `CarteraSnapshot` (foto diaria por cliente, única por tenant+día+cliente, idempotente) y `CobroGestion` (contacto + promesa de pago PENDIENTE/CUMPLIDA/INCUMPLIDA). Migración `20261207100000_cobranza_snapshots_gestion`.
- API `/api/cobranza` (pendientes, tendencia, snapshot manual, gestiones por cliente, resolver promesa, historial por cliente). Fuente: `t353` vía `leerSaldosAbiertosSiesa` (solo lectura).
- Job `cobranza-snapshot` (23:30 por defecto), apagado hasta `COBRANZA_SNAPSHOT_ENABLED=true`.
- UI: pestaña "Cobranza" en Cartera (`panel-cobranza.tsx`).
- Auditoría revisada: inventario/cobertura/quiebre, objetivos y actividad de clientes YA existían; no se duplicaron. Pendientes reales: inventario proyectado en el tiempo, clientes inactivos, calendario de pagos/scorecard de proveedores, prellenado de dirección en despachos, metas por margen.

## 2026-12-08 — Importaciones: "Consultar estado" de embarque por scraping (consulta en vivo)

Decisión: (1) Un embarque puede consultar en vivo dos páginas externas (fuentes "tracking" y "documentos") mediante scraping de HTML, sin API. (2) Las URLs salen de plantillas por variable de entorno (`IMPORTACIONES_ESTADO_TRACKING_URL`, `IMPORTACIONES_ESTADO_DOCUMENTOS_URL`, con `{bl}` y `{contenedor}`); sin plantilla la fuente queda NO_CONFIGURADA. Ninguna URL está codificada en el código. (3) Guardas: solo https, host exacto en `IMPORTACIONES_ESTADO_HOSTS`, sin credenciales en la URL, sin seguir redirecciones, timeout y tamaño máximo. (4) Solo lectura: no persiste nada, no cambia estados ni escribe en Siesa. (5) Sin dependencias nuevas (parser HTML propio en `integrations/estado-importacion/html-filas.ts`).
Impacto: server/src/integrations/estado-importacion/_, server/src/modules/importaciones/importaciones-estado-etapas_.ts, ruta GET /importaciones/lotes/:id/estado-etapas (permiso importaciones.ver), src/components/importaciones/panel-estado-etapas.tsx.
Restricciones: NO VERIFICADO — qué páginas concretas (tracking/documentos) se usarán y su estructura HTML; no hay login ni credenciales en esta versión (si una fuente exige login, queda fuera hasta una decisión aparte). Si la página renderiza con JavaScript, devolverá cero filas. No agregar historial en base de datos sin decisión (requeriría migración).

## 2026-12-08 — Importaciones: documentación de tracking desde los correos de la orden

Decisión (responsable del proyecto): (1) "Consultar estado" vive en el resumen de la orden (junto al Estado). (2) La primera interacción (cuando algún embarque no tiene contenedor) pide confirmar el correo del responsable de la orden (`OrdenCompraIntl.responsableId` → `User.email`) y busca documentación SOLO en correos que la Bandeja ya ingirió y vinculó a esa orden (`ImportacionCorreo.ordenCompraId`) en los que participa ese correo; no se lee Gmail ni buzones nuevos (los buzones siguen el flujo registrado→aprobado→activo de Sistemas). (3) Los datos se APLICAN solo si concuerdan con la orden/embarque: se completan campos vacíos (contenedor, naviera) con BL coincidente; un valor distinto, varios valores, formato inválido o BL que no coincide NO se aplican y quedan "en revisión". Nunca se sobrescribe un dato existente. ETA/ETD y puertos se muestran como informativos y no se aplican. (4) La aplicación es atómica con auditoría `IMPORTACION_LOTE_DATOS_CORREO_APLICADOS`; POST exige `importaciones.gestionar_transito`, GET `importaciones.ver`. Sin migración.
Impacto: server/src/modules/importaciones/importaciones-documentacion-correo*.ts, rutas `/:id/documentacion-correo`, src/components/importaciones/panel-estado-etapas.tsx.
Restricciones/pendientes: el extractor por reglas no reconoce booking ni buque (IMO); el "en revisión" se muestra al usuario pero no se persiste como excepción de la Bandeja; si la orden no tiene embarques no se crea uno automáticamente.

### 2026-12-08 (ajuste) — Correo de seguimiento elegido en la orden

Decisión (responsable del proyecto): el correo con el que "Consultar estado" busca la documentación se ELIGE en la propia orden (selector "Correo de seguimiento" junto al Estado) y se guarda en `OrdenCompraIntl.correoSeguimiento` (columna nullable; migración aditiva `20261211100000_orden_correo_seguimiento`). Solo se aceptan el correo del responsable o un buzón registrado del tenant (APROBADO/ACTIVO/PAUSADO), validado en servidor; null = usa el del responsable. La búsqueda exige confirmar ese correo y sigue limitada a correos ya vinculados a la orden. Rutas: GET/PUT `/importaciones/:id/correo-seguimiento` (PUT exige `importaciones.gestionar_transito`, con auditoría `IMPORTACION_ORDEN_CORREO_SEGUIMIENTO`). El diálogo muestra los correos vinculados y, aparte, los del correo sin vincular a ninguna orden (asunto/remitente solo con `importaciones.correos.ver`).

### 2026-12-08 (ajuste 2) — Búsqueda general en el buzón elegido (sin limitarse a etiquetas)

Decisión (responsable del proyecto): al "Consultar estado", si el correo de seguimiento de la orden es un buzón APROBADO/ACTIVO registrado por Sistemas, se busca en TODO el buzón con una consulta de Gmail (sin filtrar por etiqueta), además de los correos ya ingeridos. La consulta solo usa identificadores de la orden (código, número, proveedor, BL, booking, contenedor) y `after:` fecha de la orden −30 días; tope de 20 correos, 12 adjuntos PDF de ≤5 MB y 60 s. Un documento solo aporta datos si concuerda con la orden (BL/booking/contenedor de un embarque, o código/número de la orden en el texto); el proveedor por sí solo no basta. Los datos pasan por la misma regla de aplicar vs. revisión. No se guarda contenido de correos; cada búsqueda deja auditoría `IMPORTACION_ORDEN_BUSQUEDA_CORREO` (buzón y consulta). Si el correo no es buzón aprobado no se consulta Gmail (la aprobación de Sistemas sigue vigente). Asunto/remitente solo con `importaciones.correos.ver`.
Impacto: `GoogleWorkspaceEmailProvider.buscarMensajes` (nuevo, solo lectura), server/src/modules/importaciones/importaciones-documentacion-gmail.ts.
NO VERIFICADO: la búsqueda real contra Gmail (solo probada con proveedor simulado); que la cuenta de servicio con delegación pueda impersonar ese buzón en producción.

### 2026-12-08 (ajuste 3) — "Consultar estado" en órdenes sin embarques: propuesta y creación confirmada

Decisión (responsable del proyecto): si la orden no tiene embarques, el botón ya no se detiene: busca en los correos (ingeridos y, con buzón aprobado, en todo el buzón) y arma una PROPUESTA de embarque (BL/AWB, contenedor, naviera, puertos, ETD, ETA) con evidencia; para proponer basta que el documento sea del proveedor de la orden (en órdenes con embarques sigue exigiéndose BL/booking/contenedor o referencia de la orden). La creación NO es automática: el diálogo muestra un formulario prellenado y editable, y una persona confirma con "Crear embarque", que reutiliza `POST /importaciones/:id/lotes` (permiso `importaciones.crear`; si la orden está en Borrador pasa a Confirmada, comportamiento ya existente). Obligatorios para crear: BL/AWB, puerto de origen y de destino; datos con valores distintos o contenedor inválido se muestran en revisión y no se proponen.

### 2026-12-09 (ajuste 4) — Prueba real IMP-2026-016 y endurecimiento de la concordancia

Prueba (dev, buzón auxiliar.compras@ricol.com.co APROBADO, orden sin embarques): la búsqueda general funcionó (20 correos). Con solo "proveedor" como criterio, 5 correos de OTROS contratos del mismo proveedor pasaban y el extractor devolvía basura del texto libre (BL="cuenta", naviera="Gracias"). Decisión de ajuste: (1) sin embarques, un documento concuerda solo si es del proveedor Y menciona un código de los ítems de la orden (referencia, referencia del proveedor o tokens alfanuméricos de la descripción, ej. LLB1918); (2) los códigos de ítem también entran en la consulta de Gmail; (3) del asunto/cuerpo solo se extraen BL/AWB (con al menos un dígito), contenedor, ETA y ETD, nunca naviera ni puertos; (4) los hallazgos se agrupan por correo y la API devuelve `candidatosEmbarque` (uno por correo con BL, sin repetir BL): con un solo candidato se propone directo, con varios la persona elige antes de crear el embarque. Resultado real: 1 de 20 correos concordó (contrato SO 390588, 07-dic-2026) sin BL aún, coherente con una orden que no ha embarcado.

### 2026-12-09 — Fuente "Agecoldex" en Consultar estado

- Agecoldex envía a diario por correo un XLSX "Estado de DOrden" (columnas ETAPA, NUM_DOCTRANS=BL, PEDIDO, PROVEEDOR, ETA, FECHA_ETD, ULTIMAS_ACTIVIDADES, OBS_ANALISIS). Se lee del buzón de seguimiento de la orden (solo si Sistemas lo aprobó) con lector XLSX propio sin dependencias (`integrations/estado-importacion/xlsx-minimo.ts`; tolera prefijo `x:`).
- Cruce SOLO por BL exacto contra el embarque; filas del mismo proveedor sin BL coincidente salen como "En revisión" (`agecoldexCandidatas`), nunca se aplican. La columna PEDIDO de Agecoldex (`IMP 1646`) NO equivale al código IMP-AAAA-NNN de RicoSoft. Solo lectura, no escribe datos.
- Remitente configurable con IMPORTACIONES_ESTADO_AGECOLDEX_REMITENTE (por defecto agecoldex.com).

### 2026-12-09 — Alertas automáticas de importaciones

- Objetivo: vigilar embarques en camino y avisar a logística/comercio exterior (Producción y Comercial dependen de ello). Reglas: ETA oficial (fechaLlegadaEstimada) vencida ≥3 días; ETA del tracking corrida ≥3 días (retraso o adelanto). Canal: correo + notificación en la app. Job `importaciones-alertas` (IMPORTACIONES_ALERTAS_ENABLED, apagado por defecto, 7:00 a.m.).
- Destinatarios vía ReglaDestinatarios del evento IMPORTACION_ALERTA_ETA por tenant (Ricol: Gisela Salazar + perfil "Auxiliar de comercio exterior", sin usuarios aún). Dedupe por lote+tipo+fecha del ciclo; si el correo falla no se crea la notificación y se reintenta.
- Sin fechaLlegadaEstimada no hay alerta (limitación conocida). Probar con `npx tsx scripts/importaciones-alertas-simulacro.ts [fecha] [--aplicar]`.

### 2026-12-09 — Observaciones de Siesa alimentan "Consultar estado"

- Las órdenes importadas de Siesa traen en `observaciones` referencias (BL, FACT, CONT, "IMPTA 452" ↔ "IMP P452" en los asuntos de la agencia). `importaciones-observaciones.ts` las extrae; se usan en la consulta de Gmail y para que un correo CONCUERDE con la orden (BL/contenedor/"IMP Pnnn"; factura solo como token exacto).
- La propuesta de embarque se completa con las notas SOLO en campos vacíos y si el BL coincide (o hay un único BL); nunca pisa datos de correos ni crea embarques solo. Contenedores con formato inválido (ej. 6 dígitos) no se proponen.

### 2026-12-12 — Lectura de PDFs y adjuntos de correo a la importación

- "Consultar estado" ahora siempre revisa el buzón de seguimiento (antes solo si faltaban datos) y ADJUNTA a la orden los PDF/imágenes de los correos que pertenecen a la importación. Requiere IMPORTACIONES_CREAR (mismo permiso que subir a mano); sin él solo se informan como omitidos. Solo buzones aprobados por Sistemas.
- Pertenencia por adjunto (`importaciones-documentacion-gmail.ts`): el correo menciona BL/contenedor/"IMP Pnnn"/factura/código de la orden, o el propio PDF (nombre/texto) los trae. Un adjunto de un correo relacionado que no menciona la importación NO se adjunta (se informa). Tipos permitidos = política de subida (PDF/PNG/JPG/WEBP, 10 MB, magic bytes); xlsx/docx/html/eml se informan como omitidos. Imágenes <80 KB o `imageNNN.*` (firmas) se ignoran.
- Análisis determinístico sin IA (`integrations/document-extraction/analizador-documentos-importacion.ts`): clasifica y lee DIM, factura comercial (+packing/BL), certificado de fletes, nota de cobro naviera, factura electrónica y comprobantes de pago. PDFs sin texto (escaneados) se guardan sin leer: requieren OCR (no existe).
- Persistencia (`importaciones-adjuntos-correo.ts`): `OrdenCompraIntlDocumento` con tipo "Otros" + `origen="correo"`, hash SHA-256 (índice único filtrado por orden → idempotente), origen del correo y `datosExtraidos` JSON; historial + auditoría `IMPORTACION_DOCUMENTO_ADJUNTADO_CORREO` en la misma transacción. Migración 20261212100000. La pestaña Documentos muestra "Adjuntados desde correo" con los datos leídos.
- Si una persona elimina un documento adjuntado desde correo, la siguiente consulta lo volverá a adjuntar (no hay lista de descartados).
- Varios contenedores válidos de un mismo BL no son conflicto (se propone el primero y se listan); los puertos se comparan sin el país ("Haiphong, Vietnam" = "Haiphong").

### 2026-12-12 — Distribución automática de documentos de correo (decisión del responsable)

- Tras adjuntar a la orden (registro de lo recibido), `importaciones-distribucion-correo.ts` lleva cada documento a su lugar y alimenta estados. Decisiones aprobadas: (1) comprobantes de pago → Pagos ya como **Pagado** (marca Pagado la obligación pendiente del mismo valor/moneda en vez de duplicar; si ya hay un pago Pagado sin comprobante, solo adjunta; si no hay, crea "Pago a <destinatario>"); (2) **hitos y fechas reales con origen visible** "Documento de correo"; (3) tipos nuevos en los documentos del embarque: "Certificado de fletes", "Nota de cobro naviera", "Factura electrónica de venta" (slugs certificado-fletes, nota-cobro, factura-electronica).
- DIM y factura comercial → espacios del expediente aduanero del embarque (por BL, o el único embarque) SOLO si están vacíos; número/fecha de la DIM solo si vacíos. Nunca reemplaza lo cargado a mano.
- Hitos: llegada a puerto (arribo real del certificado de fletes) y embarque real (fecha "loaded on board" de la factura comercial); nunca pisa un hito existente y respeta `validarHito`. ETA oficial y fecha de embarque del lote SOLO si estaban vacías. NO se escribe `fechaLlegadaReal` (recepción en planta) ni el `estado` del lote.
- Permisos por paso: expediente/documentos del embarque/hitos/fechas exigen IMPORTACIONES_GESTIONAR_TRANSITO; pagos IMPORTACIONES_LIQUIDAR; el registro en la orden IMPORTACIONES_CREAR. Sin el permiso, el documento se informa como "sin archivar".
- Idempotencia: el registro del documento guarda `destinos` en `datosExtraidos`; lo ya distribuido no se repite. Comprobantes de pago en `uploads/importacion-pagos/<pagoId>/` (módulo `importaciones-uploads.ts`), visibles con GET /importaciones/pagos/:id/comprobante (IMPORTACIONES_VER). Solo COP (comprobantes bancarios colombianos); sin valor legible no se crea pago.
- Auditoría: IMPORTACION_EXPEDIENTE_DESDE_CORREO, IMPORTACION_PAGO_DESDE_CORREO, IMPORTACION_HITO_DESDE_CORREO, IMPORTACION_FECHAS_DESDE_CORREO. Además (decisión del responsable: "todo lo que digan los correos quede plasmado en la app"): los documentos registran solos los **contenedores** que listan (ContenedorLote, formato ISO 6346, idempotente por unique loteId+numero) y completan **contenedor principal, naviera y nombre del buque solo si están vacíos** (nunca pisan datos cargados por una persona), con historial y auditoría IMPORTACION_CONTENEDORES_DESDE_CORREO / IMPORTACION_DATOS_EMBARQUE_DESDE_CORREO; exige IMPORTACIONES_GESTIONAR_TRANSITO.

### 2026-12-12 — Progreso, pendientes y resumen de embarque derivados (criterio delegado por el responsable)

- El responsable delegó el criterio (no hay a quién consultar en comercio exterior): solo se muestran hechos verificables, sin reglas de negocio nuevas ni escritura de estados.
- `seguimiento-derivado.ts` (frontend, puro): el progreso de la orden ahora también avanza con el hito real LLEGADA_PUERTO y con el levante del expediente (antes solo con `lote.estado`). "Requiere atención" (acciones pendientes) junta alertas por embarque y pagos pendientes vencidos; cada embarque tiene `ResumenEmbarque` (embarque real, ETA oficial, ETA tracking, llegada real, alertas y documentos presentes).
- Alertas: ETA oficial vencida (≥3 días = alta), sin ETA, desvío del tracking ≥3 días (mismo umbral que el job de alertas), sin contenedor (en tránsito), y tras la llegada a puerto: falta DIM / factura comercial, DIM sin levante. El checklist de documentos es informativo: no declara obligatoriedad.
- `ResumenEmbarque` también muestra los contenedores del embarque (registrados + los leídos de documentos, marcados "sin registrar") y los costos leídos de sus documentos (flete, nota de cobro, arancel/IVA/total de la DIM, factura del agente de carga) con el resumen de pagos de la orden. Los valores se muestran tal cual se leyeron (los PDF usan formatos distintos); no se suman ni se comparan automáticamente. Los documentos se asocian al embarque por el BL leído o por el destino donde se archivaron.

- Tracking marítimo: adapter real `VesselFinderMaritimeTrackingProvider` (posición AIS por IMO/MMSI; API `vessels`). Se activa solo con TRACKING_MARITIMO_PROVIDER=vesselfinder + VESSELFINDER_API_KEY (solo en .env real); sin eso sigue el simulado bloqueado. No resuelve eventos de contenedor (pendiente: fuente de naviera WAN HAI, NO VERIFICADO EN EL REPOSITORIO). Decisión del responsable: usar ambas fuentes (AIS + naviera). Tests de servidor en Windows: ejecutar con unidad `C:` en mayúscula (PowerShell Set-Location C:...), si no vitest falla con "reading config".

- Revisión automática de correos de importaciones: job `importaciones-correos` (cada 10 min, `IMPORTACIONES_CORREOS_SYNC_ENABLED=true` para encender; apagado por defecto). Recorre órdenes Confirmadas no eliminadas (máx. 200 por ciclo) y ejecuta `aplicarDocumentacionOrden` con actor null / "Sistema" (transito y pagos habilitados); sigue exigiendo buzón aprobado por Sistemas. Estado de tránsito del embarque se deriva de los hitos (`sincronizarEstadoTransito`) y el vínculo con Siesa se hace solo si hay un único documento con todos los ítems y cantidades iguales (`importaciones-siesa-autovinculo.ts`). Decisión del responsable: sin botones manuales para estado de tránsito, cantidades/Siesa ni recepción en planta en la sección Embarques.
- Documentos de correo eliminados a mano: lápida en `auditoria` (`IMPORTACION_DOCUMENTO_CORREO_DESCARTADO`, SHA-256 en `datosAnteriores`, por orden+tenant); `adjuntarDocumentosDeCorreo` no los re-adjunta. Decisión del responsable: de correo se aceptan además .xlsx y .docx (sin análisis; validados por contenido; se rechazan con macros/OLE; se descargan como attachment); la subida manual no cambia. NO se agrega OCR por ahora; EML sigue sin aceptarse.

### 2026-12-09 — Extractor IA opcional (Gemini) para documentos de correo: solo propone

Decisión (responsable del proyecto): se añade un extractor con Gemini (`@google/genai`) como segunda lectura de los PDF de correo. (1) APAGADO por defecto: requiere `IMPORTACIONES_IA_EXTRACTOR_ENABLED=true` y `GEMINI_API_KEY`; sin ambas, el comportamiento es el de solo reglas. (2) Envía el PDF COMPLETO a Google. (3) Solo PROPONE: guarda `datosExtraidos.extraccion_ia` (estado, modelo, confianza, discrepancias con reglas); nunca escribe hitos, pagos, costos ni contenedores ni sobrescribe `clasificacion`/`datos`. (4) Los campos de atribución (quién tenía el turno, insumo a tiempo, fechas comprometidas) SIEMPRE quedan en revisión humana. (5) Discrepancias con las reglas o revisión pedida por la IA aparecen en "Para revisar". (6) Se ejecuta solo en el job de revisión de correos, para órdenes Confirmadas, con presupuesto por ciclo y tope de intentos.
Impacto: server/src/integrations/document-extraction/{ia-config,gemini-extractor-ia,extractor-ia-schema}.ts, server/src/modules/importaciones/importaciones-ia-enriquecimiento.ts, server/src/modules/importaciones/importaciones-documentacion-correo.ts (`revisarCorreosImportaciones`), src/components/importaciones/resumen-importacion.ts.
Restricciones: no activar en producción hasta confirmar plan de API y condiciones de uso de datos de Google; la clave nunca va al frontend. JSON Schema escrito a mano y verificado contra Zod por prueba.
NO VERIFICADO: llamadas reales a Gemini (no hechas); que `gemini-3.5-flash-lite` y `responseJsonSchema` sean aceptados por la API en uso.

## Importaciones: tabla de embarque del correo del proveedor (2026-12-10)

La tabla del cuerpo del correo (ETD/ETA/naviera/buque, anclada en el BL) completa solo campos
vacíos del embarque. Una ETA distinta a la registrada nunca sobrescribe: genera una novedad.
Detalle en `server/docs/bandeja-importaciones.md`.

## Importaciones: documentos escaneados reconocidos por IA (2026-12-10)

Gemini puede PROPONER el tipo de un documento que las reglas no reconocen (certificado de origen,
COA, factura comercial, lista de empaque, seguro, certificación de precios). Nunca se archiva sin
confirmación de una persona con permiso de gestionar tránsito. Detalle en
`server/docs/bandeja-importaciones.md`.

## Importaciones: un correo debe ser de ESTE pedido (2026-12-10)

Decisión del responsable: un correo o adjunto solo se asocia a una orden si coincide con un
identificador propio (número de pedido "IMP nnnn" de las observaciones de Siesa, BL, factura o
contenedor). Proveedor y producto nunca bastan cuando la orden tiene identificadores. Si menciona
otro pedido o un BL ajeno se rechaza, y la pantalla avisa si el BL del embarque no coincide con
el que registra Siesa. Detalle en `server/docs/bandeja-importaciones.md`.

## Importaciones: pagos compartidos y coherencia con el levante (2026-12-10)

Decisión del responsable: las correcciones las hace el sistema solo. SWIFT MT103 y recibo DIAN
sellado se registran como pagos. Un comprobante cuyo correo enumera varios pedidos no se carga a
ninguno: abre una novedad. Con fecha de levante el expediente queda "Levantado" y no puede haber
"En tránsito hacia Ricol" anterior (el leído por IA se retira; el manual no se toca). Detalle en
`server/docs/bandeja-importaciones.md`.

## Importaciones: anular una orden libera su IMP de Siesa (2026-12-10)

Una orden anulada no retiene el documento IMP: al anular se quita el vínculo de sus embarques (el
valor anterior queda en auditoría) y las consultas de documentos ocupados ignoran órdenes
eliminadas. Las anuladas antes de esta regla se liberan solas al volver a vincular el documento.

## Importaciones: sin carga manual de documentos (2026-12-10)

Decisión del responsable: la interfaz de Importaciones no permite subir documentos a mano (orden,
nueva orden, lote, expediente aduanero y vistos buenos); llegan desde el correo. Ver y eliminar se
mantienen. Los endpoints de carga del servidor siguen existiendo.

## Importaciones: Gemini lee el texto de los correos (2026-12-10)

Aprobado por el responsable: se envía a Gemini el texto de los correos de cada importación y las
novedades se muestran como avisos con su frase literal. No cambian estados. Requieren
`importaciones.correos_ver`. Pendiente confirmar los términos de datos de Google.

## Importaciones: Gemini lee el texto de los correos (2026-12-10)

Aprobado por el responsable: se envía a Gemini el texto de los correos de cada importación y las
novedades se muestran como avisos con su frase literal. No cambian estados. Requieren
`importaciones.correos_ver`. Pendiente confirmar los términos de datos de Google.

## Importaciones: mostrar por qué se retrasó (2026-12-10)

Decisión del responsable: cada importación retrasada muestra el porqué. El cuánto sale de las
fechas; la causa, solo de frases literales de los correos. Sin evidencia se dice que no hay.

## Importaciones: documentos «Por revisar» (2026-12-10)

- «Por revisar» es solo para lo que necesita que una persona lo abra (escaneados o formatos no
  reconocidos).
- Los soportes de pagos hechos por la agencia de aduanas se identifican pero no se registran como
  pagos de la orden (riesgo de doble conteo).
- Cuando las reglas aprenden un formato, el sistema corrige solo los documentos ya guardados.

## Archivos planos para Siesa UnoEE (2026-12-10)

- RicoSoft genera `.txt` de longitud fija que **Contabilidad importa a mano**; nunca escribe en Siesa. Módulo `server/src/modules/siesa-planos/`, pestaña "Cheques posfechados" en Créditos, permiso `creditos.conciliar`.
- Primer formato: cheque posfechado provisional (357-10/11/12, clase 150, documento RC, medio CHP). Columnas tomadas de las plantillas oficiales `Imp-UnoEE-*.xls`.
- Decisiones: consecutivo automático de Siesa, estado "en elaboración", cobrador = vendedor de la sucursal del cliente, caja por defecto CO 001 / 005.
- Pendiente: validar la primera importación en el ambiente de pruebas. CxC/CxP (`0350`/`0351`) quedan para después.

## Gestión Humana: reorganización de la pantalla y endurecimiento (2026-12-10)

- Decisión del responsable: se QUITAN de la interfaz "Actualizar salario" y "Liquidar" (los endpoints del backend siguen existiendo y endurecidos: 409 si ya está liquidado, salario con escritura condicional). También se quitó la pestaña "Comunicados" (era una maqueta sin envío real).
- La página `/gestion-humana` es un contenedor delgado: pestañas Colaboradores, Permisos, Faltas, Marcaciones y Gestión de información, cada una con su permiso de LECTURA (D-12 aplicado en la UI; el hook ya no consulta permisos/faltas sin permiso). Aprobar/Rechazar permisos exige `permisos_laborales.aprobar`. El alta vive en `components/gestion-humana/alta-colaborador.tsx` y el salario vacío ya no se guarda como 0.
- Backend: validaciones de entrada (400 en vez de 500) y auditoría atómica en empleados, permisos, faltas y biométrico; helpers compartidos en `server/src/modules/gestion-humana/validacion.ts`. Sin migraciones.
- Pendiente de decisión: fuente biométrica activa única (requiere índice/migración), transiciones de estado de permisos (hoy Aprobado→Pendiente es posible), si el salario debe verse solo con `empleados.ver`, y si la cédula debe ser única por tenant.

## Importaciones: lector de correos con contexto y segunda lectura (2026-12-10)

Aprobado por el responsable. El lector envía a Gemini, junto al correo, proveedor, pedido, BL y contenedores de la orden; extrae además contenedor/BL, buque y valor (solo si están en el texto); los correos difíciles se releen con un modelo más capaz del mismo proveedor. Sigue usando `generateContent` (no la API Interactions, que guarda las conversaciones). Al cambiar el prompt, medir con `server/scripts/evaluar-lector-correo.ts`. Pendiente: medir con correos reales revisados por una persona (hoy solo casos sintéticos). Detalle en `server/docs/bandeja-importaciones.md`.

## Importaciones: una sola secuencia tras leer los correos (2026-12-10)

La tarea automática y el botón "Consultar estado" usan `completarOrdenTrasCorreos` (`server/src/modules/importaciones/importaciones-pasos-correo.ts`): IA, avisos del correo, reconocer documentos guardados, conciliar aduana e hito de tránsito. Un paso nuevo se agrega ahí, no en los llamadores. Cada llamador pide solo lo que sus permisos permiten (documentos: `importaciones.crear`; aduana: `importaciones.gestionar_transito`). Desde la pantalla los avisos se leen de máximo 5 correos.

## Importaciones: los hitos se escriben en un solo módulo (2026-12-10)

Todo alta, corrección o retiro de un hito de embarque pasa por `registrarHito` / `retirarHito` (`server/src/modules/importaciones/importaciones-hitos.ts`), dentro de una transacción: guarda hito, historial, auditoría (si aplica) y el estado de tránsito derivado. No escribir `loteImportacionHito` desde otro archivo.

## Importaciones: una sola regla para asociar por BL (2026-12-10)

Aprobado por el responsable. Dos BL/AWB son el mismo si son idénticos (sin separadores) o si uno termina en el otro y el más corto tiene al menos 8 caracteres ("MAEU100GX21391" = "100GX21391"). Un embarque con BL idéntico gana sobre uno parcial; si quedan varios candidatos no se asigna ninguno. La regla vive en `server/src/domain/importaciones/bl.ts`, con copia en `src/lib/bl-importacion.ts` (una prueba verifica que coincidan). El cruce con el reporte de Agecoldex sigue exigiendo BL exacto.

## Proformas: una sola creación, sin HTTP (2026-12-10)

El formulario de proforma y la creación desde una cotización usan `registrarProforma` (`server/src/modules/proformas/proformas-creacion.ts`). No llamar el controlador con `req`/`res` simulados. La proforma desde un pedido sigue en su propio servicio (reglas distintas).

## Importaciones: pantallas de detalle y nueva orden por piezas (2026-12-10)

`importaciones.$id.tsx` reparte sus pestañas y diálogos en `src/components/importaciones/detalle/`; `importaciones.nueva.tsx` reparte sus etapas en `src/components/importaciones/nueva-orden/`. Las reglas de revisión antes de crear una orden están en `verificar-orden.ts`. Cambios de una pestaña o etapa van en su archivo, no en la ruta.

## Compañía de Siesa: una sola función (2026-12-10)

La compañía de Siesa del tenant autenticado se obtiene solo con `resolverCiaSiesa` (`server/src/lib/siesa-tenant.ts`); dentro de una transacción se le pasa `tx`. No consultar `siesaCiaId` del tenant desde los módulos.

## Conciliación bancaria: del pago recibido al recibo de caja en Siesa (2026-12-11)

Aprobado por el responsable. Objetivo: asignar las transferencias de clientes a sus facturas en Siesa. RicoSoft sigue sin escribir en Siesa: genera un archivo plano que una persona importa.

- "Listos para SIESA" → "Generar archivo" produce un recibo de caja por transferencia (plantilla `Imp-UnoEE-Recibo-Caja.xls`; `server/src/modules/siesa-planos/recibo-caja.ts`). Valores tomados de los RC reales de Ricol: CO 001, caja 005, medio CGS, UN 99. Solo Ricol (cía 1) y extractos Bancolombia. Un pago se omite con su motivo si no está repartido completo, la factura no tiene saldo, hay varios clientes o falta vendedor. Generar no cambia estados: la persona marca cada pago después. Sin retenciones ni ajustes.
- PENDIENTE de validar con la primera importación en Siesa de pruebas: clase de documento 14, estado 0 (en elaboración) y que la cuenta bancaria salga de la caja (la plantilla no tiene ese campo). El archivo nunca se ha importado.
- Reemplaza en parte la decisión del 2026-12-03: en Bancolombia (egresos en negativo) un valor positivo es ABONO_CIERTO al cargar el extracto; los ya cargados no cambian. En otros bancos sigue NO_CLASIFICABLE.
- Reemplaza en parte la decisión del 2026-12-03: las sugerencias también usan el NIT escrito en la descripción (combinación exacta de 2 a 4 facturas del cliente; si no hay valor exacto, se propone su factura más antigua). La persona siempre confirma.

## Conciliación bancaria: sugerencias con confianza y sin egresos en pantalla (2026-12-11)

Pedido por el responsable. Reemplaza las reglas de sugerencias anteriores (`conciliacion-matching.ts`).

- Sin reconocer al cliente solo vale el valor exacto (una factura, o todas las de un cliente). Reconocido por NIT o nombre: números de factura escritos en la descripción, combinaciones de 2 a 6 facturas (±1 peso), una factura hasta 2 % mayor que el pago (retención o descuento) y, si nada cuadra, abono a las más antiguas.
- Cada sugerencia trae reparto y confianza; la de confianza alta llega preseleccionada y una persona siempre confirma.
- Las palabras que escribe el banco ("PROV", "OESTE") no identifican clientes.
- Medido contra 28 pagos de Bancolombia ya registrados en Siesa (1 y 2 dic 2026): la primera sugerencia acierta en 24 (antes 15). Es una muestra pequeña y las reglas se ajustaron sobre ella.
- La pantalla del extracto no muestra los egresos; se siguen leyendo y guardando.

## Conciliación bancaria: sin botón "Marcar en SIESA" (2026-12-11)

Pedido por el responsable: "Listos para SIESA" ya no permite marcar. El endpoint de marcar sigue en el servidor sin uso en pantalla, así que las aplicaciones permanecen en la lista y vuelven a entrar en cada archivo que se genere. Pendiente decidir cómo salen de la lista.

## 2026-12-11 — Cartera: se quitó la pestaña «Cobranza»

Por solicitud del responsable, la página Cartera ya no muestra la pestaña «Cobranza». Solo cambió
`src/routes/creditos.tsx`; se conservan `panel-cobranza.tsx`, `use-cobranza.ts`, los endpoints
`/cobranza/*` y sus datos.

## 2026-12-11 — Conciliación bancaria: se quitó «Por verificar reflejo»

Por solicitud del responsable se quitaron la pestaña «Por verificar reflejo» y su contador en la
vista de cartera. Al hacerlo había 0 aplicaciones en `MARCADA_EN_SIESA`. El backend, los estados y
el modo `MARCADAS` de `vista-aplicaciones.tsx` se conservan.

## 2026-12-11 — Conciliación: enviados al descargar y confirmación automática

Decisión aprobada por el responsable. **Reemplaza** la regla anterior «la sincronización solo observa
y nunca verifica por sí sola».

- Al descargar el archivo de recibos, sus aplicaciones pasan a `MARCADA_EN_SIESA` («enviadas»),
  todas o ninguna (`POST /aplicaciones/marcar-enviadas`), con el saldo leído de SIESA en ese momento.
- «Traer de SIESA» pasa a `REFLEJADA` solo si el saldo de la factura bajó **exactamente** lo enviado,
  o si quedó saldada y lo enviado era todo su saldo (`reflejoConfirmado`). Evita restar el pago dos veces.
- Si no coincide, se queda en «Listos para SIESA», sección de enviados, para que una persona lo dé por
  registrado (con nota) o lo devuelva a la lista.

## 2026-12-11 — Cartera Siesa: solo facturas de venta

Por solicitud del responsable, `GET /creditos/cartera-siesa` usa `leerFacturasVentaAbiertasSiesa`
(cruce con t461 y tercero cliente), igual que Conciliación bancaria. No excluye terceros (conciliación
sí excluye algunos). La ficha del cliente, el informe de cupo, cobranza y analítica siguen usando
todos los saldos abiertos.

## 2026-12-11 — Color de marca azul en botones, pestañas y sombras

Por solicitud del responsable, reemplaza la regla «tema negro/blanco» (AGENTS.md §10):

- Azul de marca (`blue-800`, `#1e40af`) en botones, pestañas activas, selección, íconos destacados y
  sombras (tokens `--shadow-*` en `src/styles.css`). El negro queda para el texto.
- El menú lateral se queda como está (oscuro).
- Eliminar/rechazar usa rojo. Los colores de estado (rojo, ámbar, verde) no cambian.
- Los documentos impresos (factura, remisión, proforma) no cambian.
