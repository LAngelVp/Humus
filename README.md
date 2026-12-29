# Humus Inspiration

Espacio de creación para pasar de una idea en Inbox a una pieza programada. Funciona en local y puede sincronizar la bóveda con una carpeta o con un repositorio de GitHub, sin backend. La arquitectura, el formato portable v1 y los criterios por fase están en [SPEC.md](SPEC.md).

**Humus Inspiration** es la aplicación. **HumusData** es únicamente un nombre de repositorio de datos; no forma parte de la instalación ni se conecta automáticamente. Los respaldos y las claves de almacenamiento v1 siguen siendo compatibles. El título predeterminado antiguo del centro se muestra con la marca actual sin reescribir los datos; un título personalizado no cambia.

Desde la cápsula, **Capturar** crea una nota en Inbox, incluso si la Bóveda está oculta. La paleta (`Ctrl+K` o `Cmd+K`) abre notas, fichas, secciones y acciones; habilitar un módulo oculto requiere confirmación. El Pomodoro alterna concentración de 25 minutos y descanso de 5, y reanuda el cómputo desde la hora de fin guardada.

| Área | Flujo principal |
| --- | --- |
| Centro de mando | Editar título y enfoque semanal; consultar notas, enlaces, piezas en producción y sprints. |
| Bóveda | Navegar por subcarpetas, fijar notas y carpetas, alternar Bento/Lista y mover rutas con wikilinks por identidad. El editor conserva plantillas, backlinks, grafo, Zen y teleprompter. |
| Inspiración | Capturar URLs, anotar qué adaptar, agrupar en colecciones y alternar Bento/Carrusel. El original sigue disponible si el proveedor no permite el embed. |
| Recursos | Crear, editar, copiar y eliminar hooks, CTAs, briefs de miniatura y hashtags. Editar permite cambiar la categoría sin cambiar el UUID. |
| Editorial | Ordenar piezas por arrastre o teclado, vincular nota y referencia, completar tareas y programar la misma pieza en calendario de mes o semana. |

## Explorador de bóveda

En `/boveda`, selecciona una rama o una miga de la ruta para cambiar de ámbito. **Nueva nota aquí** y las plantillas crean el Markdown en esa carpeta (también en la raíz); al volver del editor se abre la carpeta de la nota. La búsqueda muestra las coincidencias y sus antepasados sin cambiar el plegado guardado en la vista. Bento y Lista comparten selección, búsqueda, etiqueta y orden: modificación reciente, título o tiempo hablado.

El menú `…` de cada carpeta permite personalizar icono y acento, fijarla, crear una subcarpeta, renombrar, mover o eliminar. En el árbol se puede usar el asa de arrastre o navegar con las flechas y abrir el menú con `Shift+F10`. **Mover a carpeta** es la alternativa al puntero para notas y ramas. El bloque **Fijados** también admite notas; un cambio de nombre o de ruta no pierde el acceso por UUID.

Los catálogos y respaldos v1 anteriores se abren sin migración. Las carpetas vacías viven en `folderMeta` dentro de `hub-config.json`; Git no necesita archivos de relleno. Mover una rama conserva las identidades de sus notas y actualiza los wikilinks resolubles del cuerpo y del Pipeline. No reescribe ejemplos en código ni referencias ambiguas. La carpeta local y GitHub escriben los destinos antes de borrar los orígenes y publican el catálogo al final. No es una transacción de varios archivos: si se interrumpe, revisa los pendientes antes de desconectar. Si el destino está ocupado, puedes elegir otro nombre sin borrar el archivo ajeno. Se confirman los borrados de ramas; sus adjuntos y directorios físicos no se eliminan recursivamente.

**Seleccionar y organizar.** Usa las casillas en Bento o Lista, `Shift` para un rango en el orden visible o `Ctrl`/`Cmd` + clic en el cuerpo de una tarjeta para alternarla. La casilla de la barra selecciona todas las notas visibles. Puedes mover, fijar, desfijar, añadir o quitar etiquetas de cabecera y asignar una etapa editorial. Se guarda una sola revisión para todo el lote; si un nombre colisiona, no se mueve ninguna nota. Cambiar de vista conserva la selección. Al filtrar se retiran de la selección las notas ocultas.

**Eliminar notas.** Usa `…` → **Eliminar nota**, la papelera del editor o **Eliminar selección** en la barra de lote. Revisa las rutas antes de confirmar: se eliminan los `.md` administrados y sus fijados, no la carpeta, los adjuntos ni las piezas vinculadas. No se altera el texto de otras notas; un wikilink sin destino puede revisarse con el filtro **Con enlaces rotos**.

La etapa pertenece a las **piezas**, no al archivo `.md`: asignarla mueve todas las piezas vinculadas a la nota o crea una si falta. **Quitar etapa** desvincula esas piezas sin borrar sus fechas, checklists o referencias. Quitar una etiqueta de cabecera no borra el hashtag que el autor haya escrito en el cuerpo.

**Vista rápida.** Pulsa el ojo o el cuerpo de una tarjeta para inspeccionar su Markdown, fecha de modificación, etiquetas, etapas y relaciones. El título sigue abriendo el editor. Los enlaces a otras notas y sus backlinks cambian solo el inspector, aunque el destino esté fuera de los filtros. En móvil se abre un panel inferior; ciérralo con la cruz o `Esc` para volver al control de origen. Consultar no crea notas ni descarga imágenes externas.

**Filtros.** Combina búsqueda y etiqueta con carpeta actual, **Solo fijadas**, tipo de medio (incluido **Sin adjuntos**), etapa y estado de enlaces. **Huérfana** significa que ninguna otra nota la enlaza y que tampoco enlaza a otra nota resuelta. **Enlace roto** señala un destino ausente; el inspector distingue una ruta inválida y ofrece los candidatos de un destino ambiguo. Los ejemplos de código se ignoran. Los enlaces Markdown relativos a `.md` también participan en el índice. Un nombre como `[[Portada.png]]` se resuelve primero como nota; si no existe, se clasifica como adjunto por su extensión, sin comprobar el archivo binario. **Restablecer filtros** conserva la carpeta actual.

## Bloques Markdown

**Escribir en la vista previa.** En una nota, pulsa **Escribir en vista previa** junto al selector de vista. Puedes escribir directamente en la página, cambiar el nivel de un título, aplicar negrita o cursiva, crear listas y citas, y deshacer o rehacer. **Leer vista previa** vuelve a la lectura con enlaces navegables. En Dividido, la fuente y el texto visual comparten el mismo borrador y autoguardado. ProseMirror se carga bajo demanda desde la aplicación; una vez preparada la caché de producción, también funciona sin red.

Las tablas GFM, tareas, callouts, diagramas y cercas se muestran renderizados en el editor visual. **Editar bloque** permite modificar su Markdown en un diálogo o cancelar sin guardar. Solo se persiste Markdown, nunca HTML o SVG. Los bloques que no editas conservan su fuente y separadores originales.

En una nota, usa la barra **Insertar** de los modos Editor y Dividido. La inserción ocupa la selección o el punto del cursor; cancelar el asistente no cambia la nota. La tabla permite elegir **1–8 filas de datos y 1–6 columnas**, editar encabezados y alinear cada columna. El cursor queda en la primera celda de datos. Tareas y citas admiten texto seleccionado de varias líneas; los bloques de código conservan ejemplos que ya contienen cercas.

El asistente de diagramas ofrece **flujo, secuencia, mapa mental, arquitectura, calendario de publicación y ciclo de revisión**. Edita la fuente para ver el resultado en vivo. En el archivo solo se guarda la cerca `mermaid`: el SVG y los avisos no forman parte del Markdown ni del catálogo. Un error muestra el detalle y la fuente del bloque sin impedir el guardado ni el dibujo de otros diagramas. Mermaid se ejecuta localmente y sin CDN, también en producción una vez preparada la caché offline. La vista limita el tamaño a 24 000 caracteres y controla su propia configuración.

**Estructura** inserta una **Ficha de escena** (intención, planos y checklist) o una **Guía de entrevista** (enfoque, preguntas y seguimiento) sin reemplazar la nota completa. Solo con foco en el cuerpo del editor, `Ctrl+Shift` (o `Cmd+Shift`) más `1`, `2`, `3`, `4` o `5` activa respectivamente **Tabla**, **Diagrama**, **Tarea**, **Estructura** o **Wikilink**. El asistente respeta la selección y `Esc` cancela. `Ctrl/Cmd+K` sigue abriendo la paleta global.

**Wikilink** propone notas por ruta y admite un alias opcional. **Adjunto** acepta una ruta desde la raíz de la bóveda (p. ej., `Adjuntos/Plan de rodaje.pdf`) o una ruta explícita `./` o `../` desde la nota. Se guarda un enlace Markdown relativo; la vista previa identifica el destino sin intentar abrirlo como ruta de la SPA. No se suben ni se descargan binarios.

## Enlaces, recursos y piezas

**Imágenes e historial.** Pega o arrastra un PNG, JPEG o WebP (hasta 8 MiB) sobre el editor; en móvil también puedes usar **Insertar imagen**. Se guarda un archivo en `assets/` con un nombre único, y en la nota solo se inserta Markdown relativo. La copia del navegador usa IndexedDB por bóveda; la sincronización envía primero los bytes y después el Markdown. El respaldo JSON no contiene binarios: conserva también la carpeta `assets/`. Esto es distinto de **Adjunto**, que únicamente inserta un enlace. Con GitHub conectado, **Historial** permite comparar commits de la ruta actual y restaurar el archivo como una nueva edición; no cambia el historial de Git ni sigue renombres a rutas anteriores.

- **Inspiración:** la papelera de cada tarjeta (Bento y Carrusel) y **Eliminar enlace** en su ficha realizan la misma operación. Se conservan las piezas editoriales; solo se quita su vínculo al enlace. Para renombrar o eliminar una **colección**, selecciónala en el filtro. Eliminarla no elimina sus enlaces.
- **Recursos:** el lápiz abre el recurso en el formulario de edición; puedes cambiar nombre, texto y categoría sin duplicarlo. La papelera pide confirmación y elimina únicamente ese recurso.
- **Pipeline y Calendario:** abre **Detalle de pieza** → **Eliminar pieza**. La pieza y sus tareas desaparecen de ambas vistas y se reajusta el orden de su columna. La nota y la liga vinculadas permanecen.

## Producción e instalación

**Suite de creador.** Abre **B-Roll** en el editor para añadir, marcar, editar o quitar tomas. Viajan en la clave `cv-b-roll` del YAML de la nota. **Derivar piezas** crea tres Shorts/Reels y un Hilo de X vinculados al guion; puedes editarlos y asignarles fecha en el tablero sin duplicarlos al volver a derivar. **Teleprompter flotante** usa Document Picture-in-Picture si el navegador lo permite; de lo contrario abre una ventana emergente o el teleprompter modal. **Mapa de constancia** muestra 84 días: selecciona una celda o usa flechas, Inicio y Fin para consultar el detalle. Solo cuentan Pomodoros cuya fecha de finalización se conoce.

En producción HTTPS, Humus Inspiration se puede instalar desde el menú del navegador. En sistemas compatibles con Web Share Target, selecciona **Humus Inspiration** en el menú Compartir de otra aplicación y elige **Guardar en Inspiración** o **Guardar en Inbox**. Recibir un enlace no lo abre ni lo guarda automáticamente. Si el sistema no ofrece destinos PWA, la captura manual de URL sigue disponible. El despliegue Vercel sirve el directorio `dist/crimson-vault/browser`; el service worker está desactivado en desarrollo.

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

Humus pide confirmación dentro de la aplicación antes de ejecutar comandos como guardar, eliminar, mover, exportar o sincronizar. El modal identifica el destino; **Cancelar** o **Escape** no ejecutan el comando. Los formularios de revisión de carpetas, lotes y versiones sirven como su propia confirmación. Los avisos breves aparecen como notificaciones descartables, sin tomar el foco. Navegar, escribir y autoguardar no requieren confirmación. Los selectores de archivo y los permisos del sistema (por ejemplo, el micrófono) siguen perteneciendo al navegador.

Al crear, editar, guardar, eliminar, mover, copiar, importar, exportar o sincronizar, aparece un único indicador en el centro de la pantalla con el nombre de la acción, también sobre los diálogos. No toma el foco ni impide seguir escribiendo. El autoguardado, los filtros locales y la sincronización automática no lo activan. Con movimiento reducido se mantiene el indicador sin giro.

En el editor, **Guardar nota** muestra progreso y vuelve a la carpeta de la nota tras confirmar el guardado. El **autoguardado** guarda el borrador sin sacarte de la pantalla. Si GitHub o la carpeta no confirman, hay un conflicto, falta espacio o sigues escribiendo mientras se guarda, el editor permanece abierto. En **Solo local** se confirma la copia del navegador, no un archivo en disco ni una subida a GitHub.

**Configuración → Apariencia → Opacidad del cristal** previsualiza el cambio en el panel, la cápsula y las tarjetas. Al terminar el gesto puedes confirmar el porcentaje o cancelar para volver al anterior.

Configuración → Carpeta y respaldo permite trabajar solo en el navegador, vincular una carpeta local o exportar/importar la bóveda completa. Las preferencias sobreviven a la recarga. Una carpeta de OneDrive o iCloud funciona si su cliente la expone como directorio local. «Guardado en carpeta» no confirma replicación en la nube.

La previsualización no escribe. Al vincular una carpeta puedes dejar marcada **Recordar esta carpeta en este navegador**. En navegadores compatibles se conserva su handle en IndexedDB, no el permiso: se consulta antes de reabrir y se comprueba la identidad del catálogo. Si el navegador exige otro gesto, pulsa **Reautorizar carpeta** (o vuelve a elegirla). **Desvincular** olvida el acceso sin borrar archivos. Al restaurar JSON también se olvida la vinculación anterior. Ante un conflicto, exporta la versión local antes de elegir. Los respaldos y los archivos Markdown son legibles en texto claro.

### GitHub Cloud Sync

1. Utiliza un **repositorio privado dedicado a tus datos** y un fine-grained PAT limitado a ese repositorio, con **Contents: Read and write**. No hace falta un servidor ni una clave de la aplicación. No pegues el token en notas, terminales ni chats.
2. En **Configuración → Sincronización en la nube (GitHub)**, introduce el usuario u organización, el repositorio y el PAT. La rama comienza en `main`: edítala o déjala vacía para detectar `default_branch`. `vault` limita los archivos a esa carpeta; vacío usa la raíz. No uses la raíz del proyecto Angular como bóveda por accidente.
3. **Probar conexión** comprueba la autorización y recuerda los campos de destino en el ámbito elegido, sin guardar el token ni crear archivos. **Conectar y sincronizar** muestra destino y recuentos. Pulsa **Confirmar sincronización** para vincular la bóveda: si ya existe, la copia local puede reemplazarse. Si solo hay un README de bienvenida, se conserva y se inicializa el catálogo desde la copia local.
4. Elige **Recordar en este navegador** solo en un dispositivo de confianza. Activado usa `localStorage`; desactivado, `sessionStorage`. El PAT permanece legible para el origen en el storage elegido, pero no se incluye en el catálogo, las notas ni el respaldo. **Desconectar** elimina la configuración guardada, no los archivos de GitHub. Para invalidar el PAT revócalo también en GitHub.

Las conexiones recordadas pertenecen al mismo perfil y origen (dominio, protocolo y puerto). La página desplegada y el servidor local no comparten credenciales. Borrar los datos del sitio o cerrar una sesión privada puede requerir vincular de nuevo.

La cápsula muestra **GitHub Cloud** y el estado. Sin red, puedes editar localmente; pulsa **Sincronizar ahora** para reintentar. Ante **409**, compara las dos versiones: **Usar GitHub** descarta la edición local de ese archivo y **Conservar local** intenta escribir contra el SHA revisado. Si cambia de nuevo, se pide otra decisión. Un **401** indica credencial inválida; **403** puede ser permiso, regla o límite de API; **404** puede ocultar un repo privado sin acceso. En una rama protegida, GitHub puede rechazar un commit concreto. En un repo sin commits aún no hay rama escribible que probar: la verificación definitiva es el primer PUT confirmado en la rama predeterminada.

Las pruebas de Fase 6 interceptan `https://api.github.com/**` y usan un PAT sintético. Comprueban lectura recursiva, UTF-8, SHA de PUT/DELETE, commits parciales, recarga, conflictos y aislamiento de credenciales. No validan una cuenta personal ni políticas concretas de una organización.

Las pruebas de Fase 7 recorren un `HumusData` **simulado** y una carpeta OPFS temporal con handles reales. Comprueban el movimiento con ratón, toque y teclado, el orden PUT/DELETE, la identidad del enlace reescrito, los fijados y la conservación de adjuntos. No necesitan ni modifican el repositorio personal de datos.

Las pruebas de lotes observan ambos destinos y las referencias antes del primer DELETE, su SHA y un solo catálogo final. Los recorridos de lectura comprueban que la revisión no cambia al filtrar o inspeccionar, que no hay solicitudes externas al mostrar adjuntos y que un diagrama se puede abrir en el inspector después de desconectar la red.

En producción, tras una primera carga en línea y la preparación del service worker, los módulos locales se pueden abrir sin red aunque no se hayan visitado. La caché incluye solo archivos de aplicación; no almacena datos de la bóveda ni respuestas sociales. Está desactivada en desarrollo para no interferir con HMR. Para comprobar manualmente la integración destinada a Obsidian, vincula una carpeta de prueba, edita una nota desde ambas aplicaciones y revisa el conflicto antes de elegir una versión.

Las láminas PNG originales se pueden regenerar con `node tools/render-prints.mjs`; no hace falta hacerlo para arrancar ni compilar.