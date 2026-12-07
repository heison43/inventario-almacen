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
