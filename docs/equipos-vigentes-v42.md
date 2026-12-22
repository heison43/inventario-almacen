# V42: equipos vigentes
- El supervisor guarda la lista completa por grupo y turno. No hay caducidad diaria ni selección del contador. Un traslado de integrante actualiza ambos grupos atómicamente. Los snapshots son inmutables y la fecha efectiva se conserva en work_date; observed_at registra el momento real de cada conteo.
- Descargar todos los grupos autorizados durante pull; cache IndexedDB por proyecto/cuenta, reemplazo completo, compatible con V41. Sin red se conserva el último equipo. Si no hay copia disponible se permite contar sin inventar nombres y se muestra aviso. El dispositivo desconectado no recibe cambios remotos hasta sincronizar.
- Migración aditiva V42: no deducir el equipo vigente de asignaciones históricas por fecha, que pueden ser ambiguas. Configurar cada grupo una vez después del despliegue. Las asignaciones previas están disponibles para consulta de solo lectura. Los conteos originales no se reatribuyen.
- La fecha visible en conciliación procede de observed_at (zona Colombia); los exportes mantienen sus columnas.
- Validar en entorno aislado antes de publicar. No ejecutar datos de fixture en producción.
