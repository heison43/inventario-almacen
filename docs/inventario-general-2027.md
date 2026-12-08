# Inventario general 2027 — criterios operativos y desarrollo

## Procedimiento
- La operación continúa durante el inventario, que puede durar alrededor de 20 días. Cada campaña representa una zona con corte independiente.
- El supervisor verifica que no haya picking, entradas, salidas ni traslados en transición; bloquea la zona en WMS, descarga el snapshot y carga la campaña. El bloqueo/desbloqueo se realiza externamente, no desde la aplicación.
- Verificar recepción remota antes de liberar la zona. Distinguir el snapshot original del WMS actualizado para reconteos.
- El supervisor asigna otra zona al equipo que termina. No se requiere repartir la carga automáticamente.
- Se conserva el acceso por cuenta general de conteo. Próxima fase: catálogo de integrantes, equipos e identidad operativa/dispositivo sin exigir correo individual. Una cuenta compartida no constituye identificación individual autenticada.
- Etiquetas con código de barras de código y ubicación: falta una muestra decodificada para validar el formato offline.

## Primera entrega
Protección de cambios pendientes y confirmación condicional, apertura local, validación inicial de cantidades e indicador de disponibilidad de red. Pruebas unitarias de funciones puras.

## Pendientes críticos
Sesión offline controlada, aislamiento de almacenamiento por identidad, cola transaccional con idempotencia y conflictos entre dispositivos, cierre verificado en servidor, publicación atómica de campañas, recuperación de importaciones parciales, caché segura, centro de sincronización, respaldo restaurable, historial y RLS. Luego modo rápido, escaneo, autocompletado, tablero, reconteo y evidencias. Probar regresión de picking y consulta SAP/WMS. No fusionar a main ni aplicar migraciones a producción sin validar.


## Lector QR (segunda entrega)
Se interpreta el formato de etiqueta WMS separado por comas: código, ubicación, lote y dos campos auxiliares sin significado confirmado. El lector jsQR se empaqueta con la aplicación, sin servicio externo; requiere cámara autorizada y contexto seguro. Búsqueda exacta en la ubicación activa, advertencias de ubicación/lote, entrada manual y preparación explícita de encontrados. Nunca incrementa ni guarda cantidades por escanear. Filtros rápidos de conteo. Validar formatos alternativos de etiquetas y el funcionamiento de cámara en PWA instalada antes de producción.


## Entrega: integridad y centro de sincronización
- Las escrituras remotas por lotes comprueban los IDs devueltos antes de confirmar los cambios; las ubicaciones ordinarias se actualizan después de enviar los conteos. Sigue pendiente el cierre atómico en servidor y el control de concurrencia entre dispositivos.
- La importación de campañas guarda cabecera, ubicaciones, snapshot y conteos iniciales en una única transacción IndexedDB; una descarga remota conserva los registros locales pendientes. La publicación remota todavía usa varias operaciones y necesita un mecanismo transaccional y recuperación de importaciones interrumpidas.
- El centro de sincronización muestra pendientes locales por tipo y ubicación; permite exportar una copia JSON de los almacenes operativos (sin credenciales) y solicitar almacenamiento persistente al navegador. El archivo es información interna: conservarlo en un destino autorizado. La restauración automática no está habilitada.
- El botón Salir comprueba los pendientes locales y utiliza cierre de sesión local de Supabase para no invalidar las sesiones de los demás equipos que usan la cuenta general.
- No se habilita todavía la reapertura offline tras cerrar completamente la aplicación: antes se debe aislar la información local por identidad y definir una sesión offline limitada y validada. Las pruebas de compilación, conexión, recuperación y concurrencia siguen pendientes.


## Entrega: cierre y edición local segura
- La finalización se realiza mediante una sola transacción IndexedDB que lee la base, los conteos y los encontrados persistidos. Cero explícito es válido; una fila sin cantidad no lo es. Una ubicación encontrada vacía no se puede finalizar.
- Los cambios de conteo y encontrados se validan contra el estado persistido de la ubicación y no se admiten tras el cierre local. La pantalla permite consulta en solo lectura. La asignación individual o masiva no debe reabrir involuntariamente una ubicación.
- Reapertura explícita desde el panel administrativo con confirmación del procedimiento WMS; es una restricción de interfaz y almacenamiento local, no autorización ni auditoría remota definitiva.
- Ediciones parciales de campos dentro de transacciones evitan sobrescribir observaciones o cantidades por usar una copia antigua de la interfaz. Web Locks serializa los envíos de pestañas del mismo origen en navegadores compatibles, sin resolver concurrencia de dispositivos diferentes.
- Las ubicaciones descubiertas se crean como en conteo y su estado final se publica después de subir sus conteos. El cierre remoto aún no es una transacción de servidor.
- Pendientes: aislamiento por identidad antes de habilitar sesión offline tras reinicio, control de versiones y conflictos entre dispositivos, migraciones y pruebas de servidor, auditoría de reaperturas, restauración de respaldo, pruebas integrales. No liberar zonas en WMS basándose exclusivamente en una marca local.


## Entrega: concurrencia optimista de conteos agrupados
- Al descargar un conteo se conserva localmente la revisión `updated_at` de Supabase. El envío de nuevos conteos usa inserción sin sobrescritura; las correcciones usan actualización condicional por ID y revisión, y los reintentos reconocen contenido equivalente.
- Si otro dispositivo modificó la revisión o ya registró un contenido distinto, se conserva el conteo local pendiente y se detiene la publicación de cierres de ese envío. El mensaje indica códigos y ubicaciones para intervención del supervisor. No se resuelven conflictos automáticamente ni se descarta información.
- Los registros pendientes antiguos que carecen de revisión base se consideran conflicto si existe contenido remoto distinto. Esta protección corresponde a `group_counts`; encontrados, asignaciones, cierres y reconteos aún requieren control de concurrencia equivalente y reglas definitivas de servidor. No constituye un bloqueo distribuido completo y no protege frente a clientes antiguos que escriben sin condición.
- No requiere migración en esta etapa. Verificar en un entorno de prueba el comportamiento con RLS, dos dispositivos, reintentos tras pérdida de red y volumen de datos. Las pruebas unitarias puras no sustituyen estas pruebas.


## Entrega: inspección de respaldos y conflictos
- Los conflictos agrupados se guardan localmente y se muestran en el centro de sincronización con comparación de cantidades, estado, observaciones y fecha. No hay resolución forzada ni cierre remoto automático.
- El centro de sincronización acepta un respaldo JSON de emergencia para inspección local de su estructura, totales pendientes y comparación con conteos existentes en el navegador. Detecta duplicados de IDs y distingue ausentes, equivalentes y distintos. No restaura datos, no verifica autenticidad del archivo ni consulta Supabase. Límite inicial 80 MB.
- La restauración controlada y la sesión persistente offline requieren todavía validación de identidad, pruebas integrales y procedimiento de supervisor.


## Entrega: modalidad de conteo rápido
- Vista opcional por material con cantidad física, estado, afectación, observación, detalle de lotes, navegación y guardado explícito en IndexedDB. Se conserva la tabla tradicional.
- El QR, búsqueda y filtros se integran con la nueva vista. Guardar y siguiente prioriza códigos pendientes; cero es explícito. No se registra nada por escanear. El modo rápido impide finalizar con borrador sin guardar y advierte al navegar o cerrar la pestaña.
- Probar en Android/iOS y sin conexión, incluyendo cambios de filtro, cierre, validación de decimales, materiales encontrados y guardado fallido. No se ha ejecutado la compilación completa.


## Entrega: recuperación parcial de respaldos
- La cuenta administrativa se revalida en línea antes de recuperar. El archivo debe proceder de una fuente autorizada; no hay firma digital del respaldo.
- Se recuperan únicamente conteos agrupados pendientes sin registro local existente, con snapshot coincidente, campaña activa y ubicación abierta. Se reconstruyen identificadores desde la base local, validan cantidades, y se registra la cuenta administradora como responsable de la recuperación. Conservar el respaldo original para evidencia.
- Los recuperados permanecen pendientes sin revisión base remota: si ya existe un conteo distinto en Supabase, la protección de concurrencia impide sustituirlo. No se sincroniza automáticamente ni se modifican registros existentes. No restaura encontrados, cierres, campañas, eliminaciones o reconteos.
- Confirmar que la zona siga bloqueada en WMS antes de recuperar, y realizar pruebas en entorno de desarrollo. No sustituye auditoría ni autorización del lado del servidor.


## Entrega: fecha de corte opcional (alcance corregido por el responsable operativo)
- WMS impide bloquear una zona si tiene movimientos abiertos. El supervisor verifica y bloquea la zona exclusivamente en WMS, descarga la base y carga la campaña. Inventario Almacén recibe ese archivo; no consulta, controla ni verifica bloqueos, picking, traslados, consumos u otros movimientos en WMS.
- Se eliminan casillas de confirmación, modo especial y condiciones de preparación WMS. No se planifica un historial paralelo de bloqueo/liberación. La fecha/hora de descarga en Colombia es opcional; si falta se usa la fecha de creación como referencia. Se conserva el filtro por zona existente.
- La aplicación sigue validando la estructura del archivo, los conteos y su sincronización, sin certificar la liberación en WMS.

## Entrega: tablero consolidado
- Nuevo menú administrativo Control de inventario. Agrupa campañas activas, permite filtrar por almacén y campaña, muestra avance por grupo y por ubicación, y enlaza conciliación.
- Distingue códigos esperados agrupados por ubicación, material y UM (no líneas de lote), contados, confirmados en la copia local, encontrados, ubicaciones finalizadas y faltas de base. Los ceros explícitos cuentan como conteo. Las asignaciones abiertas orientan la reasignación manual de equipos; no certifican su disponibilidad física.
- Los indicadores se calculan desde IndexedDB; no certifican el estado global de los dispositivos ni autorizan desbloquear WMS. Las candidatas a revisión requieren finalización, base disponible, confirmaciones locales y ausencia de pendientes locales. La lista de personal y composición dinámica de equipos todavía está pendiente.


## Entrega: sugerencias de catálogo para materiales encontrados
- Desde el formulario de encontrados, incluidos los preparados por QR, se puede buscar el código exacto en campañas descargadas y archivos locales SAP/WMS del perfil actual. Se muestran alternativas distintas de descripción, chino y UM con su fuente; solo se completan campos vacíos tras selección explícita. No se copian cantidades, lotes ni ubicaciones. Sin coincidencias se conserva el ingreso manual. No implica acceso directo a WMS.


## Entrega: integridad de importación
- La importación valida cantidades de sistema y no convierte texto inválido o celdas vacías en cero. Las celdas numéricas Excel se conservan; texto con un separador se interpreta como decimal, y se admite agrupación colombiana con coma decimal. Para evitar ambigüedad de miles, usar celdas numéricas Excel. Los negativos de sistema se conservan como datos del archivo, no como conteos físicos.
- Rechaza ubicaciones vacías y códigos vacíos dentro de la zona seleccionada antes de guardar la campaña. Informa registros incluidos y excluidos por filtro; la numeración identifica registros de datos, no filas físicas Excel. La clave de snapshot de campañas nuevas incluye UM, evitando combinar unidades distintas del mismo código y lote. No modifica campañas anteriores. Validar compatibilidad de IDs con migraciones y exportaciones en pruebas integrales.


## Entrega: análisis de posibles diferencias de ubicación
- Dentro de Conciliación se incorpora un análisis opcional bajo un desplegable, calculado al abrirlo. Agrupa código, UM, almacén y campaña; netea por ubicación y presenta faltantes/sobrantes opuestos, potencialmente compensables y saldo neto. Omite UM vacía, no combina cortes diferentes y advierte sobre conteos pendientes y datos locales. No crea traslados, modifica conteos ni certifica equivalencia de lotes; es apoyo al reconteo. Paginado a 25 candidatos y acceso al filtro de código existente.


## Entrega: rendimiento de conteo y validación de desarrollo
- El tablero de contador obtiene campañas, ubicaciones y pendientes mediante una lectura local conjunta; cambiar filtros de grupo o contador opera en memoria. Evita repetir la lectura de pendientes por campaña. Descarta respuestas de cargas anteriores.
- La pantalla de conteo lee cabecera, base, conteos y encontrados dentro de una sola transacción de lectura. No permite iniciar si falta la base de una ubicación normal; una ubicación descubierta conserva su flujo de encontrados. Los errores tienen opción de reintentar; se evita volver a cargar la base completa después de agregar un encontrado.
- La sesión persistente tras reiniciar sin red aún no se habilita: la base operativa local no está aislada por identidad. No basta con guardar un perfil en localStorage; se requiere un mecanismo de vinculación, aislamiento y caducidad que no exponga datos de otra cuenta ni permita permisos administrativos offline. La sesión abierta y el conteo local se conservan.
- Se agrega un flujo de validación de la rama de desarrollo que instala dependencias, ejecuta pruebas unitarias y compila sin credenciales ni despliegues. No sustituye pruebas reales de IndexedDB, PWA offline, concurrencia ni Supabase. El repositorio sigue sin lockfile; la reproducibilidad de dependencias requiere atención adicional.


## Entrega: personal operativo sin cuenta individual
- Panel opcional dentro de Usuarios (no nuevo módulo), para catálogo de integrantes, estado activo e identificación interna opcional; asignación múltiple por fecha, turno y grupo existente. Una persona solo puede estar en un grupo por fecha/turno. No modifica credenciales ni atribuye autoría individual a conteos. Los registros de fechas anteriores se conservan; cambios del mismo turno sustituyen la asignación, no hay bitácora de cada cambio.
- Deshabilitado por defecto. En un entorno de pruebas, revisar `docs/sql/propuesta-equipos-inventario.sql`, convertirlo en migración verificada y habilitar `VITE_ENABLE_TEAM_ROSTER=true`. SQL no ejecutado; requiere pruebas de RLS y permisos (admin sí, contador no), operaciones simultáneas, desactivación y asignaciones. No se accede a información de personal desde el flujo de conteo. Fecha y turno se eligen por supervisor; no se impone regla de fecha nocturna.


## Entrega: indicadores de exactitud y novedades
- Panel desplegable dentro de Conciliación. Exactitud = coincidencias de cantidad / registros esperados contados válidos; cobertura = registros esperados contados válidos / registros esperados disponibles. Cero explícito cuenta. Pendientes, encontrados e inválidos no integran el denominador de exactitud. Sin datos se muestra sin conteos.
- Indicadores por almacén y clasificación de novedades físicas/observaciones; no suman cantidades de UM diferentes ni compensan diferencias originales. Los encontrados se presentan aparte; los conteos marcados sincronizados se distinguen de los pendientes de confirmación local. No es auditoría global ni exactitud de códigos únicos. Los registros de campañas distintas se contabilizan como observaciones independientes; no se fusionan sus cortes.

- Exportación independiente `analisis-inventario.xlsx` con Indicadores, Novedades físicas, Cruces posibles (una fila por caso), Detalle de cruces, Campañas y Alcance. No modifica la exportación original. Se bloquea la exportación mientras cambia la selección de campañas o se actualiza la base y se descartan resultados anteriores. Pruebas de escritura y lectura XLSX con códigos de ceros iniciales y comprobación de que no se alteran los registros.


## Entrega: conteo ciego opcional por campaña
- Preparado mediante `VITE_ENABLE_BLIND_COUNT=true` y la propuesta SQL `docs/sql/propuesta-conteo-ciego.sql`, no aplicada. La opción se presenta en creación de campaña solo cuando se habilita la bandera. Las campañas anteriores y las nuevas sin selección conservan el modo tradicional. El campo se sincroniza con la cabecera de campaña.
- En las pantallas de conteo rápido y tabla de contadores se ocultan cantidades esperadas (incluidas cantidades por lote), diferencias, indicadores y filtro de diferencias. Se conservan datos físicos, progreso, QR, novedades, cierre, y cálculo original de conciliación. El administrador ve las cifras. Esta es una modalidad visual, no un aislamiento de información: IndexedDB, otros módulos de consulta y los respaldos conservan la base. No se restringe el respaldo de emergencia. Validar en entorno de pruebas antes de habilitar.


## Entrega: coherencia de la cola de sincronización
- La captura de conteos, encontrados, eliminaciones y estados de ubicación se realiza en una transacción local de lectura. Antes de publicar estados, se reconocen envíos confirmados de encontrados y se relee la cola; difiere estados modificados durante el envío y cierres con pendientes locales. Solo reconoce estados efectivamente publicados. No equivale a una transacción de servidor: sigue existiendo una ventana entre la última lectura local y la escritura remota y falta concurrencia distribuida para cierres y encontrados.


## Entrega: evidencias fotográficas locales (primera fase)
- Panel opcional en la tarjeta rápida y detalle de material de la tabla. Se habilita en pruebas con `VITE_ENABLE_PHOTO_EVIDENCE=true`. No requiere fotografía para contar/finalizar y no altera conteos ni resultados. Solo captura en ubicación abierta según pantalla; la foto no forma parte de la transacción de conteo.
- Compresión a JPEG hasta 1600 px de lado mayor y 700 KiB por foto; máximo 3 por registro y 30 MiB por cuenta en este navegador. JPEG/PNG/WebP de hasta 25 MiB como entrada; formatos no compatibles muestran error. La recompresión elimina metadatos habituales de la foto, aunque no sustituye control de privacidad. Se asocia a cuenta, campaña, ubicación, registro y código, en IndexedDB separado. No se borra automáticamente al eliminar una campaña o un encontrado; el respaldo conserva la referencia original.
- Descarga JPEG individual y respaldo JSON separado desde Centro de sincronización. No hay restauración automática de fotos, sincronización remota, consulta desde otro equipo, eliminación de fotos ni validación de permisos de servidor. El alcance local por cuenta no es una barrera de seguridad contra acceso directo al navegador. No sumar a la cola de sincronización de conteos; no presentar fotos como sincronizadas. Probar captura, compresión y persistencia real en Android/iOS y preparar un bucket privado y políticas antes de habilitar en producción.


## Entrega: recuperación de respaldo fotográfico
- Inspección de JSON v1 (hasta 48 MiB), identidad de cuenta, IDs únicos, metadatos y límites. Antes de recuperar se comprueban bytes JPEG y decodificación/dimensiones. Se añaden únicamente IDs ausentes en una transacción, respetando límites; se informan existentes y omitidas. No se cambia la identidad, no se modifican conteos ni se requieren campañas descargadas: las fotos huérfanas conservan su contexto de captura. Consulta y descarga individual de hasta 100 fotos recientes desde el Centro de sincronización, incluso si el registro original ya no existe. La exportación incluye todas. No sincroniza nube y no constituye autenticación criptográfica del respaldo. Solo importar archivos autorizados.


## Entrega: reintento conservador de importación inicial
- La sincronización administrativa vuelve a intentar campañas/cortes con cabecera o base pendiente usando sus IDs originales. Verifica equivalencia de registros existentes, inserta ausentes sin sobrescribir y confirma todos antes de reconocer el envío. Solo para campaña activa, ubicaciones iniciales sin asignaciones y base disponible coherente. Si se detectan estados modificados, diferencias de datos o relaciones incompletas, se informa error y se conserva la cola pendiente para revisión. No volver a cargar el archivo como campaña nueva.
- El envío inicial también usa inserción no destructiva y comprobación. No garantiza publicación atómica de la campaña en servidor ni recupera automáticamente conflictos de campañas ya en operación. Validar con Supabase de pruebas, simular fallo tras cada etapa y comprobar RLS antes de producción. Las fotografías siguen locales; su sincronización remota requiere una etapa independiente.


## Entrega: resolución conservadora de conflictos de conteo
- Base local v12 añade historial de decisiones. Se prepara aceptar la versión remota observada exclusivamente mediante administrador validado, campaña activa, ubicación abierta, revisión local intacta, versión remota sin cambios y cantidad/estado compatibles con la base. El cambio de copia local y el archivo de ambas versiones se guardan en una transacción. No se modifica Supabase, no se fuerza el conteo local sobre el remoto, no se reabre ni cierra la ubicación. Historial local incluido en respaldo operativo; los respaldos v1 antiguos siguen siendo válidos. No es auditoría remota ni historial inmutable frente a manipulación del navegador.

- Centro de sincronización: exportar conflictos para revisión desde cualquier cuenta, y consultar/exportar decisiones locales como administrador. Aceptar versión remota requiere razón, confirmación, revalidación de perfil y bloqueo Web Locks compartido con la sincronización; vuelve a consultar el registro remoto. Solo modifica el dispositivo. No permite aceptar una fila eliminada, ni sobrescribir servidor ni modificar ubicaciones cerradas. El supervisor en otro equipo todavía no puede autorizar una resolución del dispositivo contador: el cierre de sesión con pendientes sigue bloqueado, y se requiere diseñar aprobación remota/autenticación específica; el informe es para investigación, no una autorización. Probar IndexedDB v11→v12 y operaciones simultáneas antes de producción.


## Entrega: separación operativa por grupo
- El contador selecciona su grupo en el selector existente, se recuerda por cuenta/navegador y solo se muestran ubicaciones asignadas a ese grupo y a su correo o sin correo específico. No aparece Todos para contador; ubicaciones sin grupo requieren asignación del supervisor. El administrador conserva vista general. Las ubicaciones encontradas se crean en el grupo seleccionado, dentro de campañas visibles.
- Se pasa el grupo seleccionado a CountPage y se comprueba la asignación local al abrir, iniciar, guardar/editar conteos, registrar/editar/borrar encontrados y finalizar. Si la asignación local cambia, se rechaza la escritura. Es prevención operativa contra errores, no autorización de servidor: la cuenta compartida no identifica grupos y cualquiera con esa cuenta puede cambiar el selector; offline puede haber asignaciones desactualizadas. No se impone un bloqueo exclusivo por dispositivo. Se recomienda un digitador por grupo; el control de conflictos permanece como contingencia. No se modifican RLS ni WMS.


## Entrega: piloto de aislamiento de la base operativa por cuenta
- `VITE_ENABLE_ACCOUNT_CACHE=true` en un entorno de pruebas con Supabase configurado. El nombre de IndexedDB operativo depende del proyecto, UUID de cuenta y rol activo, no del correo. Se vincula antes de mostrar la aplicación y no se cambia dentro de la misma instancia. Cerrar sesión recarga la página; se evita cerrar mientras está en curso la descarga inicial.
- La base histórica permanece en su nombre original; no se copia ni reasigna. Si contiene pendientes, se bloquea la entrada al piloto y se indica respaldar/sincronizar en la versión anterior autorizada. Incluso sin pendientes, no se migran automáticamente datos históricos ni historial local; se usa una base nueva y descarga de servidor. No borrar la base anterior. Usar preferiblemente un origen de pruebas nuevo, con datos ficticios.
- Esta separación es de caché, no cifrado, autenticación offline ni garantía de seguridad ante manipulación directa del navegador. No cubre todos los otros módulos/almacenes de datos; todavía falta controlar cambios de sesión entre pestañas y revocación. La reapertura sin conexión sigue deshabilitada hasta verificar aislamiento, migración y comportamiento de sesiones. No habilitar el piloto en producción antes de pruebas. No se aplicaron cambios en Supabase.


## Entrega: pruebas de integración de almacenamiento offline
- La vinculación de cuenta usa una fábrica comprobable que ejecuta la misma inspección de la base anterior y apertura de la base aislada que utiliza la aplicación. Pruebas automatizadas con fake-indexeddb 6.2.4 (dependencia de desarrollo fijada): reapertura de una base, separación de cuentas, conservación de pendientes históricos, rechazo de grupo incorrecto, cero explícito, cierre, rechazo de edición cerrada, diferir cierre remoto con pendientes y respaldo operativo. El simulador es IndexedDB en memoria; no sustituye pruebas en navegador real, persistencia física ni autenticación Supabase.


## Entrega: caché PWA por compilación
- El postbuild genera una huella SHA-256 del contenido público de la compilación y una lista de recursos estáticos, incluidos los fragmentos diferidos de JavaScript. El service worker instala esa lista con una caché propia de la versión; no usa skipWaiting ni cachea respuestas de Supabase. Navegación con red primero y respaldo index.html si falla la red o devuelve 502/503/504. Sin migrar IndexedDB. La instalación solo queda completa si todos los recursos se descargan; verificar con DevTools y móvil real. La reapertura autenticada offline continúa pendiente.


## Entrega: piloto de reapertura offline limitada
- `VITE_ENABLE_OFFLINE_REOPEN=true` solo junto a `VITE_ENABLE_ACCOUNT_CACHE=true`, en un entorno de pruebas independiente. Guarda localmente un perfil de contador verificado y el identificador de sesión del SDK, no copia contraseñas ni tokens. Emite la autorización tras consultar identidad en Supabase; se exige la misma cuenta y sesión, un token SDK todavía vigente y una verificación previa de hasta 12 horas para reabrir explícitamente sin red. No se habilita si el servidor rechaza el perfil o el navegador se considera en línea. No extiende la caducidad del token; el SDK podría exigir red antes de su vencimiento. No es autenticación offline ni autorización de servidor.
- La sesión recuperada permite conteo y respaldo local, sin descargas automáticas ni módulos administrativos; para volver al flujo normal se revalida al sincronizar con conexión. Detecta cierre/cambio de sesión notificado por el SDK y bloquea la interfaz y nuevas aperturas de la base; conserva los datos persistidos. Las operaciones ya en curso no están canceladas transaccionalmente y los borradores no guardados pueden perderse. La vigencia se comprueba al reabrir, no es un temporizador de revocación mientras una pantalla permanece abierta. La revocación remota no es comprobable sin red. Las pruebas unitarias no sustituyen una sesión real, modos avión, cambio de cuenta/rol, vencimiento, ni pruebas con el SDK y navegador. No activar en producción.


## Entrega: sincronización privada de fotografías
- Piloto `VITE_ENABLE_PHOTO_REMOTE=true`, deshabilitado por defecto. Crear bucket privado con las restricciones de la propuesta `docs/sql/propuesta-evidencias-privadas.sql`, aplicar y revisar RLS exclusivamente en proyecto de pruebas. No se aplicó SQL ni se creó bucket. Consultar políticas generales existentes de Storage, helpers y privilegios antes de activar. Las cuentas compartidas no distinguen individuos ni grupos en servidor.
- Desde Centro de sincronización, envío opcional e independiente de conteos; solo cuenta revalidada, conexión y Web Locks. La fila de metadatos se inserta sin reemplazar, se comprueba equivalencia, el JPEG se sube sin sobrescribir y se descarga para verificar SHA-256 y tamaño antes de guardar confirmación local por proyecto. Si el archivo falta o es distinto se conserva el pendiente. Las copias locales no se eliminan. Una fila remota puede existir sin archivo tras interrupción; el supervisor consulta metadatos paginados por código y descarga privada verificada, no URL pública. El respaldo restaurado no confía en confirmaciones antiguas. El límite local sigue siendo 30 MiB por cuenta; no hay depuración automática. Probar recuperación parcial, cuenta distinta, perfil inactivo, bucket privado y sesión recuperada antes de producción. No implica auditoría central inmutable ni garantía de disponibilidad posterior; confirmación significa verificación en ese momento.


## Entrega: protección de estados y propuesta de concurrencia remota
- El contador compara identidad/asignación con la fila remota y publica solo status, finished_at y updated_at mediante condición de revisión, estado y asignación; no actualiza grupo/correo. No revierte ubicaciones ya cerradas. Una ubicación encontrada inicial puede permanecer pendiente. Los conflictos conservan pendientes. El administrador mantiene su flujo anterior; las asignaciones administrativas todavía no tienen CAS completo.
- `docs/sql/propuesta-proteccion-cierre.sql`: triggers de prueba SECURITY INVOKER que comprueban perfil activo, identidad, ubicación abierta y cantidades válidas para escrituras directas de conteo/encontrados, y validan base completa y cantidades antes del cierre remoto. Usa el bloqueo de fila de ubicación para serializar cierre y escritura. Impide cambios de asignación y reapertura directa del contador. Se mantienen operaciones privilegiadas y cascadas FK administrativas; no impide borrado administrativo de campaña ni distingue usuarios de la misma cuenta compartida. Los reintentos de encontrados tras cierre podrían requerir revisión; las escrituras de encontrados y eliminaciones aún no tienen control de revisión individual completo. No detecta pendientes que permanecen offline en otros dispositivos. Propuesta no ejecutada ni validada contra PostgreSQL/Supabase; probar dos sesiones concurrentes, RLS, reintentos, cascadas, ubicación encontrada y reapertura antes de habilitar.

- CI independiente de PostgreSQL 16 desechable: aplica el esquema versionado, una simulación mínima de Auth, propuesta de cierre y casos SQL ficticios. No usa credenciales ni datos de producción. No verifica Auth real, todas las migraciones, PostgREST, Storage ni concurrencia simultánea física. Ver `docs/plan-pruebas-inventario-2027.md` para preparar el entorno independiente y ejecutar aceptación operativa.
