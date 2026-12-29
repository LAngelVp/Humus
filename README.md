# Crimson Vault

Espacio local de creación para pasar de una idea en Inbox a una pieza programada. La arquitectura, el formato portable v1 y los criterios por fase están en [SPEC.md](SPEC.md).

Desde la cápsula, **Capturar** crea una nota en Inbox, incluso si la Bóveda está oculta. La paleta (`Ctrl+K` o `Cmd+K`) abre notas, fichas, secciones y acciones; habilitar un módulo oculto requiere confirmación. El Pomodoro alterna concentración de 25 minutos y descanso de 5, y reanuda el cómputo desde la hora de fin guardada.

| Área | Flujo principal |
| --- | --- |
| Centro de mando | Editar título y enfoque semanal; consultar notas, enlaces, piezas en producción y sprints. |
| Bóveda | Buscar por carpeta, texto o etiqueta; escribir Markdown con plantillas, `[[wikilinks]]`, backlinks, Canvas navegable, Zen y teleprompter. |
| Inspiración | Capturar URLs, anotar qué adaptar, agrupar en colecciones y alternar Bento/Carrusel. El original sigue disponible si el proveedor no permite el embed. |
| Recursos | Crear y copiar hooks, CTAs, briefs de miniatura y hashtags, conservando el contenido multilínea. |
| Editorial | Ordenar piezas por arrastre o teclado, vincular nota y referencia, completar tareas y programar la misma pieza en calendario de mes o semana. |

## Desarrollo local

Angular 21 LTS con TypeScript estricto, Tailwind CSS 4, Lenis y Angular CDK. Usar Node 24.22.1 (también indicado en `.nvmrc`) y npm 12.2.3. Desde la raíz:

```sh
npm ci
npm start -- --host 127.0.0.1 --port 4317
```

Abrir `http://127.0.0.1:4317/`. Las fuentes, los iconos y las láminas son locales. El dictado requiere un gesto y soporte del navegador; no se almacena audio. Sin micrófono o permiso, la captura manual sigue disponible.

## Verificación

```sh
npm run build
npm run test:unit
npx playwright install chromium
npm run test:e2e
```

Vitest comprueba la lógica y los servicios. Playwright prueba Chromium de escritorio (1440×900) y móvil emulado (360×800). Por defecto arranca un servidor temporal en loopback:4318 sobre `dist/crimson-vault/browser/`; ejecuta el build antes de los E2E. Esto no reinicia ni comparte el servidor de desarrollo de 4317. `CV_TEST_URL` permite usar un servidor ya iniciado y `PW_CHROMIUM_EXECUTABLE` un Chromium ya provisionado. Las capturas se escriben en `test-results/`; no se versionan.

**Alcance de la evidencia:** los E2E comprueban el flujo Inbox → nota → referencia → pieza → calendario → descarga/restauración, y dos zonas horarias. Para archivos utilizan handles reales en un directorio privado temporal de Chromium (OPFS), con selector sustituido. Para voz y fallos de proveedores emplean adaptadores o respuestas controlados. La accesibilidad combina axe, teclado, lector virtual sobre el DOM, escalado al 200%, reflujo y contraste sobre capturas compuestas. No equivale a una certificación WCAG ni a una prueba manual con NVDA/VoiceOver, un micrófono físico o replicación real de OneDrive/iCloud.

## Persistencia

Configuración → Carpeta y respaldo permite trabajar solo en el navegador, vincular una carpeta local o exportar/importar la bóveda completa. Las preferencias sobreviven a la recarga. Una carpeta de OneDrive o iCloud funciona si su cliente la expone como directorio local. «Guardado en carpeta» no confirma replicación en la nube.

La previsualización no escribe. Confirma la carpeta o el respaldo tras revisar los recuentos. Al restaurar JSON se desvincula la carpeta previa sin modificarla. Tras recargar, vuelve a elegir la carpeta para conciliar archivos pendientes; el handle y el permiso no se guardan. Ante un conflicto, exporta la versión local antes de elegir. Los respaldos y los archivos Markdown son legibles en texto claro.

En producción, tras una primera carga en línea y la preparación del service worker, los módulos locales se pueden abrir sin red aunque no se hayan visitado. La caché incluye solo archivos de aplicación; no almacena datos de la bóveda ni respuestas sociales. Está desactivada en desarrollo para no interferir con HMR. Para comprobar manualmente la integración destinada a Obsidian, vincula una carpeta de prueba, edita una nota desde ambas aplicaciones y revisa el conflicto antes de elegir una versión.

Las láminas PNG originales se pueden regenerar con `node tools/render-prints.mjs`; no hace falta hacerlo para arrancar ni compilar.