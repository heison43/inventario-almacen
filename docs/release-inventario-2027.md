# Transición controlada al inventario 2027

Estado: preparación de release, NO autorizado para promoción hasta completar las puertas de aceptación de este documento. Este archivo no contiene información operativa ni credenciales.

## Arquitectura propuesta
- Mantener los registros e identificadores originales en el proyecto de producción existente; nunca reemplazar sus datos por el proyecto de pruebas.
- Etiquetar explícitamente las campañas y lotes de revisión con un ciclo estable, independiente de la fecha de creación: 2026 (histórico), CICLICO-2026-001 (primer inventario cíclico), 2027 (oficial). Cada ejercicio cíclico tiene su propia identidad; puede coexistir con un inventario general activo. El histórico es consultable, no editable. Nunca sumar inventarios de cortes distintos.
- Autoridad de ciclo en servidor. No inferir el ciclo por el reloj del equipo ni aceptar un ciclo de destino arbitrario enviado por el cliente. La clasificación de los registros existentes debe ser validada antes del corte; no usar scripts destructivos.
- Separar las vistas operativas (campañas, conteo, asignaciones, indicadores, revisiones y conciliación predeterminada) de las consultas históricas. Mantener los permisos por rol. El backend debe impedir mutaciones y eliminaciones de registros archivados incluso desde clientes antiguos, incluyendo tablas hijas, recuentos y fotografías.
- Consulta rápida: selector de ciclo y comparación por código con totales independientes por ciclo y unidad de medida; nunca sumar cantidades de inventarios sucesivos ni tratar pendientes como cero. Exportaciones deben identificar el ciclo.
- No modificar IndexedDB ni borrar cachés para habilitar el corte; conservar pendientes, bloquear edición de campañas no clasificadas y actualizar la autorización de ciclo antes de registrar nuevas operaciones. El cliente antiguo no debe poder escribir sobre el histórico.
- No cargar datos ficticios, usuarios de prueba ni objetos de prueba en producción. Mantener el catálogo real y usuarios existentes.

## Puertas de aceptación
1. Confirmar el proyecto y dominio de producción, rama base y esquema real; comparar con el candidato y preparar migraciones aditivas compatibles, incluyendo permisos y almacenamiento privado.
2. Obtener un respaldo independiente verificable de producción, incluyendo datos, esquema, autenticación y objetos de Storage cuando existan; ensayar recuperación en un entorno aislado. Un fingerprint no es un respaldo.
3. Coordinar cierre de escrituras: todos los dispositivos sincronizados, pendientes locales y respaldos comprobados. Revisar las ubicaciones históricas no finalizadas; no cerrarlas ni corregirlas automáticamente.
4. Ejecutar release-preflight.sql en producción (solo lectura), guardar el resultado fuera del repositorio. Repetir justo después de las migraciones y antes de nuevas escrituras: los registros históricos deben coincidir campo por campo; cualquier diferencia requiere investigación.
5. Implementar y ensayar clasificación de ciclos, protección de escritura en servidor, filtrado en IndexedDB, consultas comparativas y exportaciones. Probar cliente viejo, offline, conflictos, recuperación, grupos, reintentos y ausencia de fugas entre ciclos. Probar las migraciones sobre un esquema equivalente al de producción, no únicamente sobre el de pruebas.
6. Verificar pruebas JS, SQL, compilación y piloto de extremo a extremo. Publicar únicamente el commit verificado en el proyecto correcto. Mantener la configuración de producción; comprobar que no apunte a pruebas.
7. Tras el despliegue: confirmar histórico de solo lectura, cero campañas/conteos iniciales del nuevo ciclo, creación del primer preconteo, consulta por código, exportaciones y sincronización de dos dispositivos. Revisar que no existan campañas de rendimiento.
8. Antes del inventario oficial: cerrar el primer inventario cíclico tras verificar sus pendientes, habilitar el ciclo 2027 vacío, sin trasladar automáticamente conteos. Se podrán abrir nuevos ejercicios cíclicos de forma permanente.

## Reversión
Antes de nuevas escrituras, se puede volver al último cliente estable solo si la base conserva compatibilidad y el histórico permanece protegido. Después de nuevas escrituras, nunca restaurar una copia anterior por encima de los nuevos conteos; detener escrituras, respaldar los cambios y planear recuperación sin pérdida. No restaurar datos de pruebas a producción.

## Alcance actual
El script de preflight es de lectura. Esta rama inicia la preparación de la entrega; no instala aún el modelo de ciclos, no migra datos, no modifica permisos ni activa producción. No publicar hasta completar las puertas anteriores.

## Avance de implementación
- Migración V30: períodos explícitos, protección de escritura por ciclo y pruebas SQL. No aplicar aún en producción.
- Consulta histórica en línea por código y período, bajo RLS existente, activación por `VITE_ENABLE_INVENTORY_PERIODS=false` (predeterminado). Totales separados por período y UM; solapamientos entre campañas bloquean totales ambiguos.
- Pendientes de implementación y prueba: ámbito operativo en sincronización, caché offline por ciclo y autorización de cambio de ciclo; verificación de las políticas de objetos Storage con API real; verificación de recuperación; pruebas integradas de UI. El modelo de períodos exige que las nuevas campañas y revisiones envíen explícitamente su ciclo, por lo que **no se debe aplicar V30 ni promover el cliente antes de completar estos pendientes**.

## Inventarios cíclicos permanentes
V30 todavía no aplicada: se adapta a tipos general y cíclico, identificación asignada por servidor, categoría, fecha de corte y observaciones. El primer ejercicio queda programado sin inventar una fecha de corte; se activará únicamente al confirmar su fecha real y el corte operativo. El contador no puede crear períodos ni modificar el histórico; solo administrador activo puede crear ejercicios cíclicos. No se permite cambiar período de campañas o trasladar registros entre campañas. El cierre/activación sigue siendo un procedimiento coordinado, no se ofrece un botón que pueda archivar pendientes offline. Las políticas restrictivas de Storage impiden subir nuevas imágenes a ejercicios archivados y sustituir/borrar evidencia existente. Se añadió un panel administrativo de creación y consulta de inventarios cíclicos, protegido por la misma bandera deshabilitada de períodos. No aplicar esta migración ni habilitar la bandera mientras falte la integración de pantallas, asignaciones, caché y sincronización. No se crean inventarios reales desde pruebas.

- El formulario de campañas exige seleccionar un inventario activo verificado cuando la bandera está habilitada. La asociación se almacena con la campaña desde el inicio y se conserva al sincronizar y respaldar. Una campaña pendiente sin período se bloquea, no se reclasifica. El listado de Campañas se limita al ejercicio activo seleccionado. **Todavía falta** separar el tablero contador, conciliación, control, revisiones, descarga de histórico y gestión de cambios offline; el panel aún no debe habilitarse en un entorno operativo.

- Ámbito operativo: selector de inventario activo en Conteo, Control y Conciliación; listas y agregados locales por período exacto, sin borrado de otros pendientes. Descarga incremental de base y conteos únicamente para campañas de períodos activos; encabezados históricos conservados. La sesión offline usa el último listado por cuenta y proyecto, y no puede garantizar que el estado remoto no haya cambiado. El servidor rechaza escrituras archivadas. Pendientes: revisión de cambios de período y escrituras concurrentes, módulo de revisiones, consultas históricas y conteo ciego, cierre coordinado y validación real en navegador. La bandera sigue desactivada.

- Antes de sincronizar importaciones, conteos, encontrados, eliminaciones y estados de ubicaciones, contrastar la asociación local original con el período activo en servidor. Conservar en cola registros archivados, sin clasificación, huérfanos o con asociación diferente; no reenviarlos ni descartarlos, y mostrar un aviso de revisión administrativa. Los otros inventarios activos siguen sincronizándose. La cola de revisiones y fotografías requiere validación independiente. La bandera sigue desactivada.
