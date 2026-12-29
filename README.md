# Crimson Vault

Espacio de creación para pasar de una idea en Inbox a una pieza programada. Funciona en local y puede sincronizar la bóveda con una carpeta o con un repositorio de GitHub, sin backend. La arquitectura, el formato portable v1 y los criterios por fase están en [SPEC.md](SPEC.md).

Desde la cápsula, **Capturar** crea una nota en Inbox, incluso si la Bóveda está oculta. La paleta (`Ctrl+K` o `Cmd+K`) abre notas, fichas, secciones y acciones; habilitar un módulo oculto requiere confirmación. El Pomodoro alterna concentración de 25 minutos y descanso de 5, y reanuda el cómputo desde la hora de fin guardada.

| Área | Flujo principal |
| --- | --- |
| Centro de mando | Editar título y enfoque semanal; consultar notas, enlaces, piezas en producción y sprints. |
| Bóveda | Navegar por subcarpetas, fijar notas y carpetas, alternar Bento/Lista y mover rutas con wikilinks por identidad. El editor conserva plantillas, backlinks, grafo, Zen y teleprompter. |
| Inspiración | Capturar URLs, anotar qué adaptar, agrupar en colecciones y alternar Bento/Carrusel. El original sigue disponible si el proveedor no permite el embed. |
| Recursos | Crear y copiar hooks, CTAs, briefs de miniatura y hashtags, conservando el contenido multilínea. |
| Editorial | Ordenar piezas por arrastre o teclado, vincular nota y referencia, completar tareas y programar la misma pieza en calendario de mes o semana. |

## Explorador de bóveda

En `/boveda`, selecciona una rama o una miga de la ruta para cambiar de ámbito. **Nueva nota aquí** y las plantillas crean el Markdown en esa carpeta (también en la raíz); al volver del editor se abre la carpeta de la nota. La búsqueda muestra las coincidencias y sus antepasados sin cambiar el plegado guardado en la vista. Bento y Lista comparten selección, búsqueda, etiqueta y orden: modificación reciente, título o tiempo hablado.

El menú `…` de cada carpeta permite personalizar icono y acento, fijarla, crear una subcarpeta, renombrar, mover o eliminar. En el árbol se puede usar el asa de arrastre o navegar con las flechas y abrir el menú con `Shift+F10`. **Mover a carpeta** es la alternativa al puntero para notas y ramas. El bloque **Fijados** también admite notas; un cambio de nombre o de ruta no pierde el acceso por UUID.

Los catálogos y respaldos v1 anteriores se abren sin migración. Las carpetas vacías viven en `folderMeta` dentro de `hub-config.json`; Git no necesita archivos de relleno. Mover una rama conserva las identidades de sus notas y actualiza los wikilinks resolubles del cuerpo y del Pipeline. No reescribe ejemplos en código ni referencias ambiguas. La carpeta local y GitHub escriben los destinos antes de borrar los orígenes y publican el catálogo al final. No es una transacción de varios archivos: si se interrumpe, revisa los pendientes antes de desconectar. Si el destino está ocupado, puedes elegir otro nombre sin borrar el archivo ajeno. Se confirman los borrados de ramas; sus adjuntos y directorios físicos no se eliminan recursivamente.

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

### GitHub Cloud Sync

1. Utiliza un **repositorio privado dedicado a tus datos** y un fine-grained PAT limitado a ese repositorio, con **Contents: Read and write**. No hace falta un servidor ni una clave de la aplicación. No pegues el token en notas, terminales ni chats.
2. En **Configuración → Sincronización en la nube (GitHub)**, introduce el usuario u organización, el repositorio y el PAT. La rama comienza en `main`: edítala o déjala vacía para detectar `default_branch`. `vault` limita los archivos a esa carpeta; vacío usa la raíz. No uses la raíz del proyecto Angular como bóveda por accidente.
3. **Probar conexión** comprueba autorización sobre la rama sin crear archivos. **Conectar y sincronizar** muestra destino y recuentos. Confirma solo después de revisarlos: si ya hay una bóveda, la copia local puede reemplazarse. Si solo hay un README de bienvenida, se conserva y se inicializa el catálogo desde la copia local.
4. Elige **Recordar en este navegador** solo en un dispositivo de confianza. Activado usa `localStorage`; desactivado, `sessionStorage`. El PAT permanece legible para el origen en el storage elegido, pero no se incluye en el catálogo, las notas ni el respaldo. **Desconectar** elimina la configuración guardada, no los archivos de GitHub. Para invalidar el PAT revócalo también en GitHub.

La cápsula muestra **GitHub Cloud** y el estado. Sin red, puedes editar localmente; pulsa **Sincronizar ahora** para reintentar. Ante **409**, compara las dos versiones: **Usar GitHub** descarta la edición local de ese archivo y **Conservar local** intenta escribir contra el SHA revisado. Si cambia de nuevo, se pide otra decisión. Un **401** indica credencial inválida; **403** puede ser permiso, regla o límite de API; **404** puede ocultar un repo privado sin acceso. En una rama protegida, GitHub puede rechazar un commit concreto. En un repo sin commits aún no hay rama escribible que probar: la verificación definitiva es el primer PUT confirmado en la rama predeterminada.

Las pruebas de Fase 6 interceptan `https://api.github.com/**` y usan un PAT sintético. Comprueban lectura recursiva, UTF-8, SHA de PUT/DELETE, commits parciales, recarga, conflictos y aislamiento de credenciales. No validan una cuenta personal ni políticas concretas de una organización.

Las pruebas de Fase 7 recorren un `HumusData` **simulado** y una carpeta OPFS temporal con handles reales. Comprueban el movimiento con ratón, toque y teclado, el orden PUT/DELETE, la identidad del enlace reescrito, los fijados y la conservación de adjuntos. No necesitan ni modifican el repositorio personal de datos.

En producción, tras una primera carga en línea y la preparación del service worker, los módulos locales se pueden abrir sin red aunque no se hayan visitado. La caché incluye solo archivos de aplicación; no almacena datos de la bóveda ni respuestas sociales. Está desactivada en desarrollo para no interferir con HMR. Para comprobar manualmente la integración destinada a Obsidian, vincula una carpeta de prueba, edita una nota desde ambas aplicaciones y revisa el conflicto antes de elegir una versión.

Las láminas PNG originales se pueden regenerar con `node tools/render-prints.mjs`; no hace falta hacerlo para arrancar ni compilar.