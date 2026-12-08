# Plan de pruebas de aceptación — Inventario general 2027

## Preparar entorno independiente
- Rama feature/inventario-general-2027; usar proyecto Supabase de pruebas independiente y origen web separado (no la URL productiva ni una vista previa apuntando a producción).
- Crear usuarios ficticios autorizados, al menos un administrador y un contador compartido. No copiar credenciales de servicio, datos personales o inventario real sin autorización.
- Preparar esquema base y migraciones existentes según su orden y dependencias; verificar versión real del esquema, helpers y políticas. No aplicar scripts históricos indiscriminadamente sobre una base existente.
- Revisar las propuestas SQL de conteo ciego, equipos, protección de cierre y evidencias. Configurar bucket privado de fotos con límite 716800 bytes y MIME image/jpeg. Revisar políticas generales y permisos antes de habilitar cada piloto.
- Configurar únicamente URL y clave pública del proyecto de pruebas; activar las banderas de .env.example por separado. Usar npm run build, que genera caché PWA por compilación.
- No publicar main ni aplicar SQL a producción. La CI con PostgreSQL desechable no crea un proyecto Supabase ni despliegue web de pruebas.

## Datos mínimos ficticios
- Dos campañas independientes en zonas diferentes, grupo1 y grupo2.
- Ubicaciones con códigos repetidos, lotes múltiples, mismo código con unidades distintas, cantidad cero, faltante y sobrante compensables dentro de la misma campaña, una ubicación no incluida en la base y material oxidado.
- Una campaña adicional grande de datos ficticios para medir tiempos y almacenamiento. No combinar existencias de campañas.

## Matriz de aceptación
| ID | Escenario | Criterio de aceptación |
|---|---|---|
| P01 | Importar base válida y base con datos inválidos | No carga cantidades ambiguas o filas inválidas sin aviso; IDs y totales verificados. |
| P02 | Cortar red durante importación | Reintento de campaña original, sin duplicados ni reemplazo de fila distinta. |
| P03 | Grupos separados | Cada dispositivo muestra su grupo; no edita otra asignación local. Administrador ve todos. |
| P04 | Conteo normal y rápido | Código, lote de referencia, cantidades, cero explícito, novedad y observación persistidos. |
| P05 | QR | Coincidencia exacta de código; alerta de ubicación/lote; no cambia cantidades automáticamente. |
| P06 | Conteo ciego | Oculta cantidades/diferencias en conteo, conserva conciliación administrativa. |
| P07 | Modo avión y reapertura | Conteos guardados sobreviven; sesión recuperada únicamente si cumple reglas de vigencia; no pierde datos al fallar autenticación. |
| P08 | Cambio de cuenta/rol y vencimiento | Base aislada, sin mezcla; autorización remota requerida; respaldos conservados. |
| P09 | Cierre incompleto | Rechazado localmente y en servidor con protección activada. Cero es válido. |
| P10 | Dos dispositivos editan mismo registro | No sobrescribir revisión remota; preservar pendiente local, conflicto visible. |
| P11 | Cierre en dispositivo A, edición en B | Servidor rechaza modificación tardía de ubicación cerrada; pendiente permanece. |
| P12 | Reasignación en servidor con dispositivo desactualizado | No se sobrescribe asignación; revisar cualquier pendiente local. |
| P13 | Ubicación encontrada | Creación en grupo asignado, material encontrado, cierre válido; no duplicar ubicación. |
| P14 | Reapertura administrativa | Solo admin; coordinar WMS; corregir y volver a cerrar. |
| P15 | Fotos sin red y subida interrumpida | Copia local permanece; reintento no reemplaza objeto; integridad verificada. |
| P16 | Acceso a fotos | Cuenta ajena/inactiva sin acceso; supervisor autorizado descarga; bucket no público. |
| P17 | Respaldos | Exportación, inspección y recuperación de faltantes sin sobrescribir; comprobar datos restaurados. |
| P18 | Conciliación y Excel | Comparar manualmente totales, unidades, novedades y cruces hipotéticos; sin movimientos automáticos. |
| P19 | Rendimiento | Registrar latencia de apertura, carga, búsqueda, guardado y envío en móviles reales; observar espacio y errores. |
| P20 | Simulación de jornada | Bloqueo WMS por procedimiento externo, importación, asignación, conteo, cierre, conciliación, exportación y liberación WMS por supervisor. |

## Evidencia y condición de salida
Registrar fecha, versión (SHA), dispositivo, navegador, grupo, entrada ficticia, resultado esperado/observado y evidencia. Estados: pendiente, aprobado, fallido, bloqueado. Ninguna prueba real se considera ejecutada por existir en este documento. Resolver defectos críticos de pérdida de datos, autorización, duplicados y cierres antes de aprobar. Mantener copia de respaldos y plan de reversión. No autorizar producción hasta validar entorno real con supervisor.


## Instalación inicial reproducible (base vacía de pruebas)
La consulta de metadatos de producción del 7 de diciembre de 2026 confirmó las 12 tablas operativas y la vista de conciliación, sin registro de migraciones ni ramas de desarrollo. No se copiaron datos ni se modificó producción. Las funciones de rol y asignación requeridas existen. La vista actual agrupa por código sin UM, a diferencia de la aplicación local; la corrección propuesta conserva su estructura.

Ejecutar los archivos siguientes en orden **únicamente en un proyecto nuevo y vacío**. No ejecutar los fixtures de tests en Supabase. El flujo de CI utiliza esta secuencia con Auth/Storage simulados.

1. `supabase/schema.sql`
2. `supabase/migration_v8_export_finish_zone_cards.sql`
3. `supabase/migration_v10_plantilla_oficial.sql`
4. `supabase/migration_v20_counter_found_locations.sql`
5. `supabase/migration_v23_review_differences.sql`
6. `supabase/migration_v24_multilocation_counter_review.sql`
7. `docs/sql/preparacion-permisos-pruebas.sql`
8. `docs/sql/propuesta-conteo-ciego.sql`
9. `docs/sql/propuesta-equipos-inventario.sql`
10. `docs/sql/propuesta-evidencias-privadas.sql`
11. `docs/sql/propuesta-conciliacion-unidades.sql`
12. `docs/sql/propuesta-proteccion-cierre.sql`

Crear el bucket privado indicado en la propuesta de evidencias y verificar permisos efectivos, políticas preexistentes, Data API y advisors. Después crear usuarios de prueba en Authentication y asignar el primer perfil admin usando el UUID real de ese usuario; no copiar usuarios de producción. Configurar origen separado de Vercel con clave pública y referencia del proyecto nuevo. Las pruebas de CI no validan OAuth, archivos reales, sesiones concurrentes ni privilegios efectivos de Supabase. No se autoriza despliegue productivo.
