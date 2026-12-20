# Lista de corte y recuperación — Inventario 2027

**No ejecuta cambios automáticamente.** La aprobación de las pruebas técnicas no equivale a autorización de producción. Prohibido importar datos de ensayo sobre el proyecto real, borrar IndexedDB o restaurar sobre producción sin autorización y un plan de recuperación.

## Situación comprobada el 19 de diciembre de 2026 (Colombia)
- Supabase real: `scqkxduedxbdxzkajbcq`, PostgreSQL 17.6; proyecto de pruebas: `wcaomrcxeodbqhizpmfo`.
- Vercel real: proyecto `inventario-almacen` (ID `prj_nj12Q762CSXn1w0TdjcKUfoFdVZt`); último despliegue listo comprobado `dpl_88QL2gazx1riQCUfmPRJT5rTAjVS`. Confirmar alias, proyecto y destino de la variable Supabase antes del corte. El valor de URL de producción no estuvo disponible mediante el conector.
- Rama real `main` debe conservarse hasta aprobación. Rama candidata: `release/inventario-2027`.
- Histórico de producción: 130 campañas, 4.321 ubicaciones, 30.975 líneas de base y 30.806 conteos. Hay 3 ubicaciones no finalizadas; revisar explícitamente su situación. No corregir cantidades ni estados para forzar el cierre.
- 0 relaciones inconsistentes entre campaña/ubicación en base, conteos y encontrados; 0 perfiles sin cuenta Auth; 0 diferencias de correo entre perfiles y Auth. 2 administradores activos.
- Storage real: 0 buckets y 0 objetos al inspeccionar. Volver a consultar antes de respaldar; los objetos no están incluidos en el dump de PostgreSQL.
- Organización Supabase Free. La protección contra contraseñas filtradas requiere Pro; no contratar ni modificar plan. Revisar longitud y complejidad en Auth, usar contraseñas únicas y considerar MFA. No imponer un cambio de contraseña durante una jornada de conteo.
- No se obtuvo copia real restaurable mediante el conector. La restauración sintética de CI no sustituye una restauración real.

## A. Respaldo real, antes de tocar producción
1. Coordinar ventana sin escrituras, inventariar equipos/navegadores, cerrar borradores, sincronizar y confirmar pendientes/conflictos/fotos cero en **cada** instalación. Exportar respaldos JSON por dispositivo y fotos locales; guardar en almacenamiento privado. No borrar datos, cookies ni instalar de nuevo la PWA.
2. Ejecutar `docs/sql/release-preflight.sql` (solo lectura) y guardar huellas y cantidades fuera de Git. Ejecutar también `docs/sql/release-backup-identity.sql`.
3. Seguir el procedimiento oficial [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). En Windows usar Supabase CLI, Docker Desktop y psql. Confirmar versiones mediante --version y --help.
4. Guardar la cadena de conexión del proyecto **real** en una variable temporal local, nunca en el chat, Git, Vercel frontend ni logs. Usar Session pooler o conexión directa según conectividad. No restablecer la contraseña de la base sin coordinarlo. Con el destino de respaldo fuera del repositorio, en una unidad cifrada, ejecutar en PowerShell:
   ```powershell
   # SUPABASE_DB_URL debe existir solo en la sesión local.
   # Crear carpeta privada antes de empezar; no usar carpeta sincronizada pública.
   if (-not $env:SUPABASE_DB_URL) { throw "Falta conexión local" }
   supabase db dump --db-url $env:SUPABASE_DB_URL -f roles.sql --role-only
   if ($LASTEXITCODE -ne 0) { throw "Falló roles" }
   supabase db dump --db-url $env:SUPABASE_DB_URL -f schema.sql
   if ($LASTEXITCODE -ne 0) { throw "Falló esquema" }
   supabase db dump --db-url $env:SUPABASE_DB_URL -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
   if ($LASTEXITCODE -ne 0) { throw "Falló datos" }
   Get-FileHash roles.sql,schema.sql,data.sql -Algorithm SHA256
   Remove-Item Env:SUPABASE_DB_URL
   ```
   Registrar hashes, tamaño y fecha. Comprobar inclusión de Auth y sus dependencias de acuerdo con la versión de CLI y guía oficial. Si hay archivos Storage, exportar bytes y manifiesto separadamente. El dump puede contener información confidencial: no subirlo a Git ni a este chat. Conservar dos copias privadas.
5. Restaurar en Supabase local aislado o proyecto privado separado y autorizado, con PostgreSQL compatible (17), siguiendo guía oficial y comprobando extensiones/Auth/Storage. No usar el entorno de pruebas funcional como destino del histórico real. No restaurar sobre producción. No contratar recursos sin autorización.
6. Comparar las diez huellas de inventario, las de perfiles/invitaciones/identidades y conteos del respaldo restaurado contra el preflight original. Probar inicio de sesión de cuentas autorizadas y acceso por rol en el entorno aislado. Comprobar recuperación de objetos si existen. Sin restauración satisfactoria no se autoriza la migración.

## B. Ensayo de migración sobre copia restaurada
1. Revisar DDL real vs candidato, versiones de Auth/Storage y extensiones, permisos, políticas, restricciones y triggers. El historial de migraciones del proyecto antiguo no está registrado por esta API; no aplicar scripts a ciegas ni reinstalar schema.sql.
2. Ensayar únicamente los cambios faltantes: permisos de API revisados (no ejecutar literalmente un script rotulado solo pruebas sin verificar), propuestas de conteo ciego/equipos/evidencias/UM/cierre y V25–V37 según correspondencia real. No repetir una columna o función existente sin analizar compatibilidad. Crear bucket privado de evidencias por interfaz/API de Storage, con image/jpeg y 716800 bytes, nunca bucket público.
3. Comparar preflight antes y después antes de crear nuevas campañas. Histórico 2026 intacto y protegido; períodos 2027 y cíclico inicialmente programados, sin datos de ensayo. Las identidades y perfiles no cambian. Verificar que usuario inactivo o sin perfil no acceda y que solo admin activo pueda activar/cerrar.
4. Verificar catálogo: el maestro de 60.782 registros del entorno de ensayo no debe copiarse automáticamente. Cargar el maestro real autorizado, usando fuente de catálogo y procedimiento normal.
5. Preparar Vercel: conservar URL y clave pública de producción; verificar que nunca apunten a pruebas y que la clave no sea service_role. Comparar flags de la versión aceptada: períodos, caché por cuenta, equipos, conteo ciego, evidencias locales/remotas y reapertura offline. Cambiar caché por cuenta puede ocultar la base local antigua, aunque no la borre; exportar y confirmar previamente todos los pendientes. No copiar bases IndexedDB entre cuentas. Revisar qué flags realmente necesita el cliente.
6. Probar navegador y celular en el entorno funcional de pruebas con versión exacta y datos sintéticos, según aceptación. Revisar subida/descarga de JPEG real, funcionamiento offline y comparación de inventarios. La validación SQL de Storage no comprueba bytes ni su API HTTP.

## C. Corte real, solo después de aprobación explícita
- Confirmar versión aprobada, destino, respaldos recuperables y todos los dispositivos en pausa. Guardar resultados de preflight de corte.
- Aplicar el orden de migraciones ensayado sobre la misma base de producción. Comprobar huellas y cantidades antes de habilitar el cliente; ante cualquier diferencia detenerse. No cambiar el estado de las 3 ubicaciones históricas pendientes automáticamente.
- Publicar el commit exacto aprobado en el proyecto real, con variables verificadas. Conservar los enlaces y commits anteriores como referencia, pero no asumir que un cliente antiguo podrá escribir tras instalar períodos.
- Validar con administrador y contador: histórico 2026 solo lectura, ciclos nuevos vacíos, catálogo real, sincronización, evidencia, consultas/exportaciones y ausencia de campañas de ensayo. Activar el ciclo real únicamente con fecha de corte real y autorización administrativa.
- Si falla algo: detener nuevos conteos, conservar bases locales y copias de los nuevos registros. No restaurar un dump antiguo sobre conteos posteriores. Evaluar recuperación hacia adelante o restauración en entorno aislado; cualquier reversión real requiere autorización y plan de conservación de datos.
