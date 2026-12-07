# Diagnóstico de productividad — Importaciones (parte verificable en código)

Fecha: 2026-11-30 · Rama: `feat/importaciones-correos-leidos-gmail`
Script de consultas: [`DIAGNOSTICO_PRODUCTIVIDAD_IMPORTACIONES_2026-11-30.sql`](DIAGNOSTICO_PRODUCTIVIDAD_IMPORTACIONES_2026-11-30.sql)

## 0. Alcance y método

Este documento separa lo que se pudo **verificar en el código/esquema** de lo que solo se puede
saber con **datos de producción**. No contiene cifras de uso: la única base a la que se tuvo
acceso fue `saas_dev` (datos de prueba y 3 correos del piloto), que no sirve para KPIs.

Etiquetas usadas en cada afirmación:

- **[V]** verificado en código/esquema (se indica el archivo).
- **[D]** documentado en otro informe, no contrastado con el código.
- **[P]** decisión de negocio/producto pendiente.
- **NO VERIFICADO EN EL REPOSITORIO** cuando no se pudo comprobar.

Qué se hizo: lectura de `server/prisma/schema.prisma`, `domain/importaciones/*`, los jobs de
ingesta/procesamiento/tracking y las configuraciones. El script `.sql` se ejecutó **completo contra
`saas_dev` solo para validar sintaxis y nombres** (devolvió 0 filas con un tenant ficticio); esos
resultados no se usan.

## 1. Bloque 2 — Inventario de marcas de tiempo (qué se puede medir)

| Etapa / dato | Campo | ¿Automático o manual? | Medible hoy |
|---|---|---|---|
| Orden pactada | `OrdenCompraIntl.fechaOrden` **[V]** | Manual, editable (default hoy) | Sí |
| Registro de la orden | `createdAt` **[V]** | Automático | Sí |
| Confirmación (Borrador→Confirmada) | **ninguno propio**; `updatedAt` se sobrescribe **[V]** | — | **No** (¿queda en `ImportacionHistorial`? NO VERIFICADO) |
| Fecha requerida / estimada de cierre | `fechaRequeridaLlegada`, `fechaEstimadaCierre` **[V]** | Manual | Sí (si se llenan) |
| Cierre | `fechaCierre` **[V]** | Al cerrar (`cerrarOrdenCompraIntl`, según comentario del esquema) | Sí |
| Embarque (proveedor) | `LoteImportacion.fechaEmbarque` **[V]** | Manual / Bandeja | Sí |
| ETA proveedor / ETA tracking | `fechaLlegadaEstimada` / `etaTrackingActual` **[V]** | Manual / tracking (hoy bloqueado si es simulado) | ETA proveedor sí; tracking no |
| Llegada real | `fechaLlegadaReal` **[V]** | Solo la escribe `recibirPreCompraPlanta` (importaciones.controller.ts:499) | Sí, pero equivale a recepción en planta |
| Hitos reales | `LoteImportacionHito.fecha`: `EMBARQUE_REAL`, `LLEGADA_PUERTO`, `INSPECCION_ADUANERA`, `RECEPCION_PLANTA` **[V]** (`domain/importaciones/hitos-lote.ts`) | Manual o Sistema (`origen`) | Sí, es la mejor fuente de tiempos por etapa |
| Cambio de estado del lote | **ninguno propio** | — | **No** |
| DIM / levante | `ExpedienteAduanero.fechaDIM`, `fechaLevante` **[V]** | Manual | Sí |
| Visto bueno | `VistoBuenoAduanero.fecha` **[V]** | Manual | Sí |
| Costeo | `CosteoImportacionDetalle.fechaLiquidacion` (default now), `esProvisional` **[V]** | Automático | Sí |
| Pago | `fechaVencimiento`, `fechaPago`, `createdAt` **[V]** | Manual | Sí |
| Actividad / novedad | `fechaPlanificada/Limite/Real`; `fechaDeteccion/Limite/Resolucion` **[V]** | Mixto | Sí |
| Correo / excepción | `fechaRecibido`, `createdAt`; `resueltoEn` **[V]** | Automático | Sí |

Conclusión **[V]**: las duraciones calculables son orden→cierre, orden→llegada real, embarque→llegada,
hito embarque→puerto→recepción, DIM→levante y llegada→costeo definitivo (consultas del bloque 2 del
`.sql`). **No** se puede medir cuánto estuvo una orden en Borrador ni cuánto tardó cada cambio de
estado del lote.

## 2. Bloque 7 — Variables de entorno y configuración (desde código)

| Variable | Efecto | Valor por defecto |
|---|---|---|
| `IMPORTACIONES_EMAIL_SYNC_ENABLED` | Activa la ingesta de Gmail | `false` (solo es `true` si vale exactamente `"true"`) **[V]** `integrations/email/config.ts:33` |
| `IMPORTACIONES_PROCESSING_ENABLED` | Activa clasificación/extracción/matching | `false` **[V]** `config.ts:46` |
| `IMPORTACIONES_EMAIL_SYNC_CRON` / `IMPORTACIONES_PROCESSING_CRON` | Programación | `*/5 * * * *` **[V]** `config.ts:47-52` |
| `IMPORTACIONES_EMAIL_SERVICE_ACCOUNT_JSON` | Credencial de la cuenta de servicio | sin valor (secreto: no registrar) **[V]** |
| `IMPORTACIONES_SISTEMAS_TENANT_ID`, `IMPORTACIONES_SISTEMAS_USUARIOS` | Triage "sin asignar" | defaults NO VERIFICADOS (`bandeja-operacion.ts:42-55`) |
| `TRACKING_MARITIMO_SYNC_ENABLED` | Activa el ciclo de tracking | `false` **[V]** `maritime-tracking/config.ts:27` |
| `TRACKING_MARITIMO_PERMITIR_SIMULADO` | Permite que el mock escriba datos | `false` **[V]** `config.ts:32` |
| `TRACKING_MARITIMO_PROVIDER` | **Sin efecto**: se lee pero el job fija `MockMaritimeTrackingProvider` | `mock` **[V]** `embarques-tracking.job.ts:32` |
| `TRACKING_MARITIMO_SYNC_CRON`, `..._DIAS_SIN_ACTUALIZACION`, `..._UMBRAL_VARIACION_ETA_DIAS` | Programación y umbrales | `*/30 * * * *`, `3`, `1` **[V]** |

**Hallazgo importante [V]:** `leerConfigEmailImportaciones` y `leerConfigProcesamientoImportaciones`
usan primero un objeto `piloto` en memoria y solo si es `null` leen las variables de entorno
(`integrations/email/config.ts:33,46-52`). Por tanto, **revisar solo las variables no basta** para
saber si la ingesta está activa.

De dónde sale `piloto` **[V]** (`modules/importaciones/bandeja-operacion.ts:52-67`, invocado al
arrancar en `index.ts:156` y tras cada guardado de la pantalla de operación):

1. Si existe la fila `id = 1` de la tabla `ConfigCorreoImportaciones` (columnas `lectura`,
   `procesamiento`, `minutos`, `correos`, `adjuntos`, `etiqueta`), **esa fila manda** y las
   variables `IMPORTACIONES_EMAIL_SYNC_ENABLED`, `IMPORTACIONES_PROCESSING_ENABLED` y los `..._CRON`
   quedan ignorados. El cron pasa a ser `*/<minutos> * * * *` para ingesta y procesamiento.
2. Si **no** hay fila pero `IMPORTACIONES_SISTEMAS_TENANT_ID` tiene valor, se usa `pilotoInicial`
   (`lectura=false`, `procesamiento=false`, `minutos=5`): la ingesta queda **apagada** aunque
   `IMPORTACIONES_EMAIL_SYNC_ENABLED=true`.
3. Si no hay fila y esa variable no está definida, `piloto = null` y mandan las variables de entorno.

Se cambia desde la pantalla de operación (solo el operador definido por
`IMPORTACIONES_SISTEMAS_TENANT_ID` + `IMPORTACIONES_SISTEMAS_USUARIOS`, permiso
`importaciones.correos_configurar`), con registro en `Auditoria` (acción `CONFIG_CORREO_IMPORTACIONES`).

Para tracking no existe esa capa: ahí sí manda el entorno.

Valores fijos en código **[V]**: tope de 20 lotes por corrida de tracking (`LIMITE_LOTES_POR_CORRIDA`),
dominio de buzones `ricol.com.co`, límites por buzón (`correosPorCiclo` 1–100 default 25,
`adjuntosPorCiclo` 1–200 default 50, `timeoutSegundos` 10–600 default 120;
`buzones-importaciones.reglas.ts:17-21`).

Verificación de producción que **debe hacer usted** (cierra el riesgo del tracking): que
`TRACKING_MARITIMO_PERMITIR_SIMULADO` no sea `true` y que `TRACKING_MARITIMO_SYNC_ENABLED` sea
`false` mientras no exista un proveedor real. Quedó además `TRACKING_MARITIMO_PROVIDER=mock` en
`server/.env.example`, que aparenta ser configurable y no lo es.

## 3. Bloque 8 — Deuda técnica y decisiones pendientes

- Cálculo de PESO y VOLUMEN existe pero **no se puede invocar**: `METODOS_PRORRATEO_APROBADOS = ["FOB"]`
  (`domain/importaciones/prorrateo-gastos.ts:30`) **[V]**; la decisión contable #3 sigue pendiente **[P]**.
- Condiciones de cierre "configurables por diseño, sin regla única confirmada"
  (`condiciones-cierre.ts`, `OrdenCompraIntl.estado` en el esquema) **[V]** **[P]**.
- `VistoBuenoAduanero.estado` y `ExpedienteAduanero.estado` son texto libre ("En trámite",
  "Pendiente"): el único estado de expediente que el esquema muestra es el default **[V]**.
- `ESTADOS_CORREO_VALIDOS` y `MATCHEADO` **[V]** (historial git de `server/`):
  - El comentario del esquema que cita `ESTADOS_CORREO_VALIDOS` en el controlador entró en el commit
    `11618d0` (2026-09-08). Esa constante **nunca existió como código** en ese historial: es una
    referencia a algo que no se llegó a crear, no a algo que se eliminó.
  - `MATCHEADO` sí fue un estado real: el código lo asignaba desde `11618d0` y se dejó de asignar en
    `c0e56a6` (2026-11-24, "completar bandeja"). Quedó como resto en el comentario del esquema y en el
    filtro del frontend. Hoy no lo asigna nada.
  - Corrección recomendada: no "restaurar" una constante inexistente; **crear** una constante
    `ESTADOS_PROCESAMIENTO_CORREO` con los 6 estados que el backend realmente asigna (`PENDIENTE`,
    `CLASIFICADO`, `EXTRAIDO`, `REQUIERE_REVISION`, `RESUELTO`, `ERROR`), usarla en la validación del
    filtro `estado` y corregir el comentario del esquema (solo comentario, sin migración).
- `ImportacionExcepcion.tipo` documenta 7 tipos; el código crea 4 (`ORDEN_NO_IDENTIFICADA`,
  `PROVEEDOR_NO_IDENTIFICADO`, `REQUISITO_FALTANTE`, `OTRO`) **[V]**.
- `Reportes/ARCHITECTURAL_DECISIONS_PENDING.md` está **parcialmente desactualizado [V]**: dice que no
  hay modelo de pago para órdenes (#11), pero existe `ImportacionPago`; y que no hay cantidad
  recibida (#14), pero `ImportacionAsignacionEmbarque` tiene `recibida` y `conciliada`. No usarlo
  como fuente sin contrastar.
- Búsqueda de `TODO/FIXME`: solo se barrieron archivos con "importacion" en el nombre, sin hallazgos
  relevantes. No se barrió `domain/importaciones/` ni el resto de `src/`. Cobertura de pruebas y fecha
  del último commit por archivo: **no medidos** (NO VERIFICADO).

## 4. Memo de verificación de campos (Bloques 5 y 6)

### Bloque 5 — costeo

- `CosteoImportacionDetalle` guarda una fila **provisional** (`esProvisional=true`, la crea
  `recibirPreCompraPlanta`) y **agrega** una fila definitiva al liquidar, sin sobrescribir **[V]**. Por
  eso la comparación provisional vs. definitivo es posible **solo** donde hubo recepción previa.
- Método de prorrateo: `metodoProrrateoGastos` es `NULL` en provisionales y en liquidaciones previas
  al campo (todas por FOB) **[V]**. Arancel, IVA y CIF se reparten siempre por FOB **[V]**.
- Se puede calcular: desviación del costo unitario definitivo vs. provisional; TRM de liquidación vs.
  `OrdenCompraIntl.trmPactada`; lotes `Nacionalizado` sin costeo definitivo y viceversa.
- **No** se puede calcular: "landed cost real vs. **presupuestado**". No existe un campo de
  presupuesto de landed cost; `valorEstimadoTotal` es el valor de la orden en su moneda, no un
  presupuesto de costo puesto en planta **[V]**.
- `agenciamientoCop` y `fletesNacionalesCop` son números del costeo; la factura de la agencia o el
  anticipo al agente no están modelados como documentos **[V]**.

### Bloque 6 — recepción y Siesa

- La tabla relevante es `ImportacionAsignacionEmbarque` (`loteId`, `itemId`, `cantidad`, `recibida`,
  `conciliada`, `documentoSiesa`, `fechaDisponibilidad`, `evidenciaFecha`, `actualizadoEn`) **[V]**.
- Regla en código: la cantidad `conciliada` > 0 exige `documentoSiesa` y se cumple
  `conciliada ≤ recibida ≤ cantidad` (`importaciones-disponibilidad.ts:29-36`) **[V]**.
- **Seguridad multi-tenant:** esa tabla **no tiene `tenantId`**; el aislamiento depende de unir con
  `LoteImportacion` **[V]**. El script ya filtra así. Es un punto a tener presente en cualquier
  consulta o endpoint futuro.
- `documentoSiesa` es texto libre (`NVarChar(255)`) y `fechaDisponibilidad` es `Char(10)` con formato
  NO VERIFICADO **[V]**.
- **No hay marca de tiempo de "registrado en Siesa"**. `actualizadoEn` solo dice cuándo cambió la
  fila por última vez: la métrica "tiempo entre recepción y registro" **no es calculable** con
  rigor; el script entrega únicamente conteos.
- ¿Existe cola o archivo de salida hacia Siesa? En el esquema no hay ninguna tabla de cola **[V]**;
  el código de exportación no se rastreó (NO VERIFICADO). Las reglas del proyecto prohíben escribir en
  SIESA sin decisión explícita.

## 5. Mapa del script SQL

Ejecutar **primero el bloque 0** (migraciones aplicadas y estado de `ConfigCorreoImportaciones`) y
después **bloque por bloque**, no el archivo completo. Cada bloque depende de una migración; si el
bloque 0 muestra que falta, ese bloque queda NO VERIFICADO y no se incluye en los resultados:

| Bloque | Migración de la que depende |
|---|---|
| 0B | `20261124160000_config_correo_importaciones` |
| 2 (hitos), 3E, 3F, 5A | `20261026120000_importaciones_hitos_documentos_prorrateo` |
| 6 | `20261124180000_disponibilidad_importaciones` |
| 7A | `20261125120000_buzones_importaciones` |
| 4F | `20261125150000_ingesta_segura_buzones` |
| 4G | `20261130120000_correo_leido_gmail` (**no aplicada en producción hasta desplegar el PR #3**) |

Aislamiento por tenant en tablas sin `tenantId` propio **[V]**: `ImportacionAsignacionEmbarque`
(consultas 6A y 6B, unidas con `LoteImportacion` filtrado por tenant), `ItemOrdenCompraIntl` (unida a la
orden), `VistoBuenoAduanero` (unida al expediente), `ImportacionCorreoAdjunto` (unida al correo) e
`ImportacionHistorial` (unida a la orden). Se revisó cada una; la 6B y la 5C se endurecieron para unir
también con el lote.

| Bloque del `.sql` | Qué responde | Requiere |
|---|---|---|
| 0 | Migraciones aplicadas y estado del piloto de la Bandeja | Producción |
| 1 | Conteos mensuales, estados de órdenes y lotes, primer/último registro | Producción |
| 2 | Mediana/P90/mín/máx de 7 duraciones (días) | Producción |
| 3 | % de campos críticos llenos (órdenes, ítems, lotes, expedientes, documentos, vistos buenos) | Producción |
| 4 | Excepciones por tipo/estado, tiempo de resolución, correos por estado, proxy de resolución sin intervención | Producción |
| 5 | Método de prorrateo, desviación provisional→definitivo, TRM, consistencia de estado | Producción |
| 6 | Recepción y conciliación con documento Siesa (por lote, sin `tenantId` propio) | Producción |
| 7 | Buzones por estado, adjuntos, tracking por proveedor, rastros `[SIMULADO]`, novedades, actividades, pagos | Producción |

Garantías del script **[V]**: solo `SELECT` (se comprobó por texto antes de ejecutar), todo filtra por
`@tenantId`, rango de fechas acotado, **sin datos personales** (no devuelve correos, nombres, NIT, números
de orden ni montos individuales; las direcciones de buzón no se seleccionan). Reemplazar `@tenantId`.
Ejecutarlo fuera de horario pico y, si existe, sobre una réplica.

Limitaciones de lectura:

- 4D es una **aproximación** (correos `RESUELTO` sin ninguna excepción); no mide intervención humana.
- No hay contador de reprocesamientos: solo la bandera `reprocesoHistorico`.
- `leidoEnGmail` es una foto del momento de la ingesta; los históricos quedan en `NULL`.
- Actividad por usuario/rol y por módulo: **no incluida**; requiere verificar el modelo de auditoría
  (NO VERIFICADO EN EL REPOSITORIO).

## 6. Bloque 9 — Lo que el sistema no puede medir hoy

| Indicador | Qué falta | Fuente posible |
|---|---|---|
| Días reales en puerto, demurrage / free time | No hay campo de free time ni de contenedor devuelto; `LLEGADA_PUERTO` depende de captura manual | Naviera / agente de carga |
| ETA real del carrier, contenedor sin movimiento | Solo existe el proveedor simulado | Proveedor real de tracking (hoy fuera de alcance) |
| Canal DIAN, selectividad, tiempos DIAN | No modelados (solo `fechaDIM` y `fechaLevante`) **[P]** | Agente de aduanas / DIAN |
| Costo real del agente de aduanas (factura) | Solo el número `agenciamientoCop` | Facturas del agente |
| Landed cost presupuestado | No existe campo de presupuesto | Decisión de negocio **[P]** |
| Tiempo recepción → registro en Siesa | No hay marca de tiempo | Auditoría / Siesa |
| % de correos resueltos sin intervención | No se registra quién resolvió | Auditoría **[D]** |
| Tiempo de confirmación de orden y de cambios de estado de lote | Sin timestamp propio | Historial, si lo registra (NO VERIFICADO) |

## 7. Limitaciones del diagnóstico

Qué no se pudo medir y por qué, para quien lea este informe:

1. **Marcas de tiempo inexistentes [V].** El esquema no guarda fecha de la confirmación de una orden
   (Borrador→Confirmada), ni de cada cambio de estado del lote, ni de "registrado en Siesa".
   Consecuencias, dichas de forma explícita:
   - **El tiempo recepción → registro en Siesa NO es calculable con rigor.** No existe ninguna marca
     de tiempo de ese registro; `ImportacionAsignacionEmbarque.actualizadoEn` solo indica la última
     modificación de la fila (se sobrescribe), no cuándo se registró en Siesa.
   - **El lead time de confirmación de orden NO es calculable.** La transición Borrador→Confirmada no
     tiene fecha propia; `OrdenCompraIntl.updatedAt` se sobrescribe con cualquier edición.
   - **Los tiempos de cada cambio de estado del lote NO son calculables** (En tránsito → En puerto →
     En inspección → Liberado pre-compra → Nacionalizado): el estado se guarda sin fecha de cambio.
     Si `ImportacionHistorial` registra esos cambios es NO VERIFICADO EN EL REPOSITORIO.
   - Los tiempos por etapa se limitan a los hitos reales, DIM→levante y las fechas de costeo
     (sección 1).
2. **Referencia rota [V].** El comentario del esquema cita `ESTADOS_CORREO_VALIDOS`, constante que
   nunca existió en el código, y el filtro `MATCHEADO` corresponde a un estado que dejó de asignarse
   el 2026-11-24. Cualquier métrica por "estado MATCHEADO" daría siempre cero y no debe
   interpretarse como "ningún correo cruzado" (sección 3).
3. **Estado real de producción desconocido.** No se verificó qué migraciones están aplicadas en
   producción ni el valor de `ConfigCorreoImportaciones`. El bloque 0 del `.sql` lo resuelve; los bloques
   dependientes de una migración ausente quedan **NO VERIFICADOS**.
4. **Sin presupuesto de landed cost, sin tracking real, sin canal DIAN** (sección 6).
5. **Resolución "sin intervención" solo aproximada** (4D) y sin contador de reprocesos.
6. **Cuerpo del correo en la búsqueda** (mejora futura): `cuerpoTexto` se guarda pero sin índice de
   texto completo; un `LIKE '%…%'` degrada con el volumen. Requiere full-text search o un índice
   dedicado y queda fuera del MVP de búsqueda de la Bandeja.

## 8. Qué necesito de usted para cerrar el diagnóstico

1. Confirmar en producción, **antes de correr nada**:
   - `TRACKING_MARITIMO_PERMITIR_SIMULADO` y `TRACKING_MARITIMO_SYNC_ENABLED` (el entorno es
     suficiente para tracking);
   - para la Bandeja, **ambas cosas**: variables `IMPORTACIONES_EMAIL_SYNC_ENABLED`,
     `IMPORTACIONES_PROCESSING_ENABLED`, `IMPORTACIONES_SISTEMAS_TENANT_ID`, y el resultado del bloque
     0B (fila `ConfigCorreoImportaciones` con `lectura`, `procesamiento`, `minutos`). Con eso se
     sabe si la ingesta está activa y por qué.
2. Ejecutar el `.sql` en modo lectura, bloque 0 primero y luego bloque por bloque, y pasar **solo los
   resultados agregados** (nada con datos
   personales). Indicar el tenant evaluado y el rango de fechas usado.
3. Datos de Comercio Exterior que el sistema no captura (días en puerto, fechas de levante reales,
   costo real del agente), si existen en Excel o correos.
4. Decisiones **[P]** pendientes: tipos de excepción (implementar o recortar), cuerpo del correo en la
   búsqueda de la Bandeja, y si se quiere un presupuesto de landed cost.
