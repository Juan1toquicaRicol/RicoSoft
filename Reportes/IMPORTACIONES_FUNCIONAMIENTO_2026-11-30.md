# Cómo funciona el módulo de Importaciones

Fecha: 2026-11-30. Basado en la lectura del código del repositorio (backend `server/`, frontend `src/`).
Lo que no se pudo comprobar está marcado como **NO VERIFICADO EN EL REPOSITORIO**.

---

## 1. Visión general

Importaciones tiene dos partes que se conectan:

| Parte | Para qué sirve | Dónde se usa |
|---|---|---|
| **Órdenes de compra internacionales** | Seguir una compra al exterior desde el pedido al proveedor hasta el costeo y el cierre | Menú → Importaciones |
| **Bandeja de Correos** | Leer los correos de los proveedores, clasificarlos, sacar datos de los PDF y relacionarlos con proveedores y órdenes | Importaciones → botón "Bandeja de Correos" |

Además hay dos pantallas de apoyo: **Proveedores y Requisitos** (qué exige cada proveedor) y **¿Puedo vender esto?** en Ventas (usa los datos de embarques para mostrar ingresos futuros).

Todo es multiempresa: cada consulta usa la empresa de la sesión del usuario, nunca una enviada por el cliente.

---

## 2. Recorrido de una importación

```
Nueva orden → Documentos iniciales → Lote(s) de embarque → Tránsito
   → Aduana (expediente + vistos buenos) → Recibir en planta (costeo provisional)
   → Liquidar (costeo definitivo, lote "Nacionalizado") → Cerrar importación
```

### 2.1 Crear la orden (`/importaciones/nueva`, permiso `importaciones.crear`)
Cuatro etapas visuales: **Datos comerciales → Ítems → Logística → Revisar**. La orden se crea con una sola llamada al final; no hay borradores guardados.

- **Datos comerciales:** fecha, proveedor (catalogado o "no catalogado"), Incoterm, lugar pactado, país de origen, moneda (USD, EUR, CNY, GBP, JPY), tasa de cambio pactada (con botón para traer la TRM oficial), forma y condición de pago.
- **Ítems:** descripción (con búsqueda en Siesa, texto libre permitido), referencias, unidad, cantidad, peso, FOB unitario.
- **Logística:** fecha requerida de llegada, responsable, documentos iniciales (cotización, proforma, oferta comercial, otros) y observaciones.
- **Revisar:** muestra errores (bloquean), advertencias y recomendaciones. Después de "Registrar Orden" hay una confirmación final.

Reglas de validación visibles: máximo 2 decimales en TRM, cantidad, peso y FOB; la fecha requerida no puede ser anterior a la fecha de la orden; al menos un ítem.

**Número de orden:** `IMP-<año>-<n>` (mínimo 3 dígitos, por empresa y año, año de Colombia). Lo asigna siempre el servidor dentro de la misma transacción que crea la orden; un número usado nunca se reutiliza, ni siquiera de órdenes anuladas. El contador solo se puede subir (Configuración → Negocio, permiso `configuracion.editar`).

Al crear, el sistema siembra la actividad "Confirmar orden con el proveedor".

### 2.2 Lotes de embarque (pestaña Embarques)
Un **lote** es un embarque físico (BL/AWB + contenedor). Una orden puede tener varios.

- Al registrar el primer lote, la orden pasa de **Borrador** a **Confirmada**.
- Se siembran dos actividades: "Enviar documentos de embarque" y "Confirmar arribo del embarque".
- Datos del lote: BL/AWB, puertos, naviera, booking, forwarder, buque (nombre, IMO, MMSI), contenedores.
- Estado de tránsito manual: **En tránsito, En puerto, En inspección** (se puede pasar de uno a otro sin orden obligatorio, pero no se vuelve atrás desde "Liberado pre-compra" ni "Nacionalizado").
- **Hitos reales:** Embarque real, Llegada a puerto, Inspección aduanera (manuales) y Recepción en planta (la registra el sistema). Deben respetar el orden cronológico (embarque antes de llegada a puerto, etc.).
- **Documentos del lote:** B/L o AWB, Certificado de análisis (COA), Otros.
- **Cantidades y disponibilidad:** por ítem y embarque se registra cantidad asignada, recibida en planta, registrada en Siesa (con documento de ingreso), fecha prevista de venta y su fuente. Reglas: conciliada ≤ recibida ≤ asignada; la suma entre embarques no supera lo comprado; el ítem debe estar vinculado a Siesa; cambiar recibida/conciliada exige `importaciones.recibir`.

### 2.3 Tracking marítimo
Existe un ciclo que consulta posición del buque y eventos de contenedores y genera novedades automáticas (variación de ETA, falta de actualización) y alertas. **Hoy el único proveedor implementado es "mock" (simulado)**, y está bloqueado salvo que se configure `TRACKING_MARITIMO_PERMITIR_SIMULADO=true`. Un proveedor real: **NO VERIFICADO EN EL REPOSITORIO**. El tracking nunca escribe hitos ni toca valores de compra.

### 2.4 Aduana
- **Expediente aduanero** (uno por lote): número y fecha de DIM, certificado de origen/TLC, fecha de levante, estado **En trámite / Levantado**, y tres archivos (DIM, factura comercial, certificado de origen).
- **Vistos buenos** (INVIMA, ICA u otra entidad): estado **Pendiente / Aprobado / Rechazado**, con número, fecha y documento.

### 2.5 Recepción y costeo
1. **Recibir en planta (pre-compra)** — permiso `importaciones.recibir`. El lote pasa a "Liberado pre-compra", se registra el hito de recepción y se crea un **costeo provisional** (arancel e IVA en 0, CIF con la TRM pactada).
2. **Liquidar costeo** — permiso `importaciones.liquidar`. Exige:
   - orden no anulada y lote en puerto, inspección o liberado pre-compra;
   - expediente existente y en estado **Levantado**;
   - todos los vistos buenos del expediente en **Aprobado**;
   - montos válidos y que la orden tenga ítems.
   El lote pasa a **Nacionalizado**. La fila definitiva se agrega; no borra la provisional.
   - Fórmula: CIF, arancel e IVA se reparten por participación FOB; fletes, agenciamiento y otros por el método elegido (**hoy solo FOB está aprobado**; PESO y VOLUMEN se rechazan). `costo total = CIF + arancel + IVA capitalizable + fletes + agenciamiento + otros + diferencia de cambio`.

### 2.6 Seguimiento, novedades y pagos
- **Actividades:** tareas con responsable, etapa y fecha límite. "Vencida" se calcula (no se guarda).
- **Novedades:** manuales o **automáticas**. Las automáticas (actividad vencida, dependencia bloqueada, ETA, sin actualización de tracking) las resuelve sola el sistema cuando la condición desaparece y no se pueden resolver a mano. Una de prioridad Alta dispara notificación.
- **Pagos:** concepto, valor, moneda, vencimiento; estados Pendiente, Pagado, Anulado (nunca se borran).
- **Auditoría:** el historial de la orden es solo de agregado (no se edita ni se borra).

### 2.7 Cerrar o anular
- **Cerrar** (`gestionar_transito`): exige todos los lotes Nacionalizados, costeo definitivo en todos los ítems y ninguna novedad Alta abierta. Si falla se puede **forzar** con justificación obligatoria, que queda en el historial. El propio código indica que la regla de negocio de cierre sigue pendiente de definirse.
- **Anular** (`importaciones.eliminar`): no si la orden está Cerrada ni si algún lote está Nacionalizado. Desvincula los correos de la Bandeja asociados (vuelven a revisión).

### 2.8 Estados de la orden
Borrador → Confirmada → Cerrada, o Anulada. No hay una máquina de estados formal; las reglas están en validaciones del código.

---

## 3. Bandeja de Correos

### 3.1 De dónde salen los correos
Cada **buzón** de Ricol (dominio `ricol.com.co`) se lee con una cuenta de servicio de Google (Domain-Wide Delegation, solo lectura `gmail.readonly`). Solo se leen los correos que tengan la **etiqueta de Gmail** elegida para ese buzón. Por eso un correo sin la etiqueta no entra.

Ciclo de vida de un buzón: **Registrado → Aprobado → (elegir etiqueta) → Activo ⇄ Pausado → Retirado** (se puede restaurar, y vuelve a pedir aprobación y etiqueta). Límites por defecto: 25 correos, 50 adjuntos y 120 segundos por ciclo.

Se configura en **Configuración → Monitoreo → Correo de Importaciones**. Requiere el permiso `importaciones.correos_configurar` **y** ser operador de Sistemas (empresa y usuarios definidos por `IMPORTACIONES_SISTEMAS_TENANT_ID` e `IMPORTACIONES_SISTEMAS_USUARIOS`). Ahí también se activa la lectura y el procesamiento y se elige la frecuencia (1, 5, 10, 15 o 30 minutos).

### 3.2 Ingesta
- Cada ciclo recorre los buzones activos en secuencia; un error en uno no detiene a los demás.
- El correo se identifica por su **Message-ID**; repetirlo no lo duplica. Si llega por otro buzón de la misma empresa, solo se agrega otro "origen".
- Si el correo ya existe en **otra empresa**, se omite (aislamiento entre empresas).
- Se guardan remitente, destinatarios, asunto, fecha, cuerpo en texto y los adjuntos (en disco, sin repetir por hash).
- Si un adjunto falla al descargarse, el correo queda en **ERROR**.
- **Leído en Gmail:** al ingerir se guarda si el correo estaba leído. Es una foto de ese momento y no se actualiza después. Los correos anteriores quedan sin dato y no aparecen en los filtros Leídos/No leídos.

### 3.3 Procesamiento (cada correo, automático)
1. **Clasificar** por reglas de texto sobre asunto, remitente y nombre de adjuntos: cotización, confirmación de orden, orden de compra, producción, aviso de despacho, factura, packing list, BL, AWB, certificado, reclamación, consulta u otro.
2. **Extraer** datos de PDF con capa de texto y de texto plano (sin OCR ni IA): proveedor, NIT, número de orden del proveedor, ETD/ETA, Incoterm, contenedor, BL/AWB, naviera, moneda, país y puertos, cantidades y peso. Cada dato guarda página y evidencia.
3. **Identificar proveedor** por correo exacto del remitente (y sugerir candidatos por NIT, nombre y dominio, solo para confirmación humana).
4. **Identificar orden** por la referencia extraída, o por la única orden abierta del proveedor.
5. **Evaluar requisitos** del proveedor por palabras clave sobre las clasificaciones de los correos de la orden.
6. Resultado: **RESUELTO** si no quedó ninguna excepción; **REQUIERE_REVISION** si hay alguna.

**Nunca decide solo** sobre algo crítico: no crea proveedores ni órdenes, no cambia precios ni cantidades, no escribe en Siesa.

### 3.4 Excepciones y qué hace la persona
Cuando el sistema no puede resolver algo con certeza crea una **excepción** (el código hoy crea: proveedor no identificado, orden no identificada, requisito faltante y otro). Desde el detalle del correo (`importaciones.correos_resolver`) se puede:
- **Seleccionar proveedor** (de los sugeridos o buscando por nombre/NIT).
- **Vincular a una orden existente** (misma empresa y mismo proveedor; queda auditado).
- **Crear orden desde el correo:** abre la pantalla de nueva orden con proveedor y datos extraídos precargados; crea la orden y el vínculo en una sola transacción.
- **Descartar** la excepción.
- **Reprocesar** (`correos_procesar`) los correos en ERROR o REQUIERE_REVISION.
- **Cambiar responsable** (`correos_configurar` y operador de Sistemas).

### 3.5 Pantallas
- **Lista** (`/importaciones/bandeja`, `correos_ver`): tabla con fecha, remitente/asunto, buzón de origen, responsable, proveedor, orden, clasificación, estado y adjuntos. Filtros por estado y por lectura en Gmail (Todos / Leídos / No leídos). No tiene paginación ni búsqueda de texto.
- **Detalle** (`/importaciones/bandeja/$id`): estados, excepciones abiertas con sus acciones, adjuntos con los datos extraídos y su evidencia, cuerpo del correo.

---

## 4. Permisos

| Permiso | Qué permite |
|---|---|
| `importaciones.ver` | Ver órdenes, lotes y expedientes; descargar documentos |
| `importaciones.crear` | Crear órdenes y lotes; documentos de la orden; buscar ítems Siesa |
| `importaciones.gestionar_transito` | Estados de tránsito, embarque, contenedores, tracking, hitos, documentos de lote, expediente, vistos buenos, actividades, novedades, asignaciones y cierre |
| `importaciones.recibir` | Recibir en planta; cambiar cantidades recibidas/conciliadas |
| `importaciones.liquidar` | Liquidar el costeo; registrar pagos |
| `importaciones.eliminar` | Anular órdenes |
| `importaciones.requisitos_ver / _crear / _editar / _eliminar` | Gestionar los requisitos por proveedor |
| `importaciones.correos_ver` | Ver la Bandeja y descargar adjuntos |
| `importaciones.correos_procesar` | Reprocesar correos |
| `importaciones.correos_resolver` | Resolver excepciones y crear/vincular órdenes desde un correo |
| `importaciones.correos_configurar` | Configurar buzones (además requiere ser operador de Sistemas) |
| `configuracion.editar` | Fijar el consecutivo `IMP` |

Qué roles traen estos permisos por defecto: **NO VERIFICADO EN EL REPOSITORIO**.

---

## 5. Puntos que conviene saber (hallazgos de la revisión)

Estos puntos son comportamientos reales del código, no cambios propuestos:

1. **Correos sin empresa:** los que ingresaron antes de existir los buzones por empresa quedan fuera de la Bandeja para todos los usuarios, y la ingesta los omite. Hace falta asignarlos a una empresa de forma explícita (así se hizo con los 3 correos del piloto en la base de desarrollo).
2. **Filtro MATCHEADO:** aparece en la pantalla pero el backend nunca asigna ese estado, así que siempre estará vacío.
3. **Tipos de excepción:** el esquema documenta 7 tipos; el código solo crea 4.
4. **Estado de lectura en correos antiguos:** un correo ya registrado en un buzón se salta en la ingesta sin volver a pedirlo a Gmail, así que el completado único de `leidoEnGmail` para correos antiguos solo ocurre si el correo no tiene origen en ese buzón. Un respaldo masivo del estado de lectura de correos ya registrados no existe hoy. NO VERIFICADO con prueba.
5. **Dependencia de la etiqueta:** si un correo de prueba no tiene la etiqueta del buzón, no entra.
6. **Límites de buzón:** solo se ven en la pantalla; no hay campos para editarlos aunque el servidor los acepta al registrar.
7. **Tracking:** solo existe el proveedor simulado.
8. **Prorrateo de gastos:** solo FOB aprobado; PESO y VOLUMEN pendientes de decisión del negocio.
9. **Regla de cierre:** el propio código la marca como pendiente de definición de negocio.
10. **Textos desactualizados:** `docs/bandeja-importaciones.md` presenta las variables `IMPORTACIONES_EMAIL_SYNC_ENABLED` y `IMPORTACIONES_PROCESSING_ENABLED` como control principal, pero la programación guardada en Configuración → Monitoreo (o la presencia de `IMPORTACIONES_SISTEMAS_TENANT_ID`) las reemplaza. Varios comentarios del código sobre el cursor de Gmail y el formato del texto de los PDF también están desactualizados.

---

## 6. No verificado

- Tamaño máximo de los archivos subidos.
- Contenido sembrado del catálogo de motivos de novedad (`MOTIVO_NOVEDAD_IMPORTACION`).
- Un proveedor real de tracking marítimo.
- Desde dónde se llama exactamente la consulta de disponibilidad comercial (la pantalla "¿Puedo vender esto?" la consume).
- Roles con permisos asignados por defecto.
- Comportamiento real contra Gmail y SQL Server (el informe se basa en lectura de código).
- Generación de documentos propios (PDF) en este módulo: no se encontró; solo hay adjuntos subidos por el usuario.
