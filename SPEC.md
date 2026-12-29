# Humus Inspiration: especificación maestra

**Versión de la especificación:** 1.3 · **Alcance:** Fases 0–10 · **Formato portable:** v1 · **Idioma de la interfaz:** español.

Humus Inspiration es un segundo cerebro local para creadores. Su recorrido principal es capturar una idea en Inbox, desarrollarla en Markdown, relacionarla con una referencia y programarla en el calendario editorial. Una nota debe seguir siendo legible y editable en Obsidian aunque Humus Inspiration no esté abierto.

## 1. Alcance y acuerdo de ejecución

Este documento es el único entregable de la Fase 0. El árbol, los tipos y los contratos siguientes son propuestas, no archivos creados ni funcionalidades implementadas. No se inicializa Angular, no se instalan dependencias y no se inicia la Fase 1 hasta recibir aprobación explícita de esta especificación.

| Fase | Entrega que se someterá a aprobación |
| --- | --- |
| 0 | Especificación, contratos, decisiones y criterios reproducibles. |
| 1 | Shell navegable, temas, cristal, movimiento y configuración modular. |
| 2 | Bóveda local, carpeta vinculada, respaldo completo y recuperación. |
| 3 | Centro de mando, editor de notas, relaciones, grafo, Zen y teleprompter. |
| 4 | Inspiración, recursos y flujo editorial con calendario. |
| 5 | Comandos globales, captura con voz, Pomodoro y validación integral. |
| 6 | GitHub Cloud Sync directo, con control de versiones por archivo y credenciales aisladas. |
| 7 | Explorador jerárquico, organización por carpeta, refactorización de rutas y vistas Bento/Lista. |

**Regla de avance:** antes de cada fase, presentar alcance, plan técnico breve, servicios afectados y pruebas. Implementar solo la fase autorizada, entregar resultados de pruebas unitarias de sus servicios críticos, evidencia de aceptación y limitaciones, y detenerse. La aprobación de una fase no autoriza las siguientes. Un cambio de contrato o de alcance se propone primero en esta especificación.

## 2. Arquitectura y propiedad de los datos

SPA Angular 19 o superior, con una versión con soporte y su Node compatible fijados al iniciar la Fase 1. Componentes standalone con `OnPush`, `inject()`, Signals de solo lectura hacia la vista, `computed()` para datos derivados y control de flujo `@if`/`@for` con claves estables. TypeScript `strict` y Angular `strictTemplates`; sin `any` en los contratos. Los efectos se reservan para límites externos, no para mantener dos copias del mismo estado.

```text
src/
  main.ts
  app/
    app.config.ts               Proveedores y adaptadores de navegador
    app.routes.ts               Dashboard y vistas de detalle bajo demanda
    core/
      models/                   Entidades, esquema portable y resultados tipados
      state/                    Selectores de configuración, métricas e índices
      services/                 Sincronización, tema, Markdown, voz y scroll
      adapters/                 Archivos, almacenamiento, reloj, voz y DOM
    shared/
      ui/                       Cápsula, controles, diálogos y estados vacíos
      directives/               Reveal, spotlight y comportamiento de foco
    features/
      shell/                    Navegación, registro de secciones y ajustes
      command-center/           Hero y métricas
      vault/                    Explorador, editor, relaciones, grafo y lectura
      inspiration/              Captura de URLs, colecciones y vistas
      resources/                Banco de hooks y recursos
      editorial/                Tablero y calendario
      productivity/             Paleta, captura rápida y Pomodoro
  styles/                       Tokens, temas, tipografía y movimiento
```

Las pruebas unitarias `*.spec.ts` vivirán junto a su propietario; los recorridos entre módulos, en `e2e/`. `core/` no importa vistas; `shared/` no conoce features; cada feature consume contratos de `core/` y componentes de `shared/`, sin importar internamente otra feature. Los adaptadores inyectables permiten probar permisos, tiempo y almacenamiento sin micrófono, red ni carpeta real.

`/` es el dashboard operativo compuesto en el orden configurado, no una portada. La cápsula navega por sus anclas; editor de detalle (`/notas/:id`), grafo (`/grafo`) y calendario (`/calendario`) admiten enlace directo y retorno. Un destino inexistente o desactivado ofrece volver al dashboard sin modificar el contenido ni reactivar módulos. Los editores y el grafo se cargan bajo demanda.

Hay una sola instantánea lógica de la bóveda. Las pantallas proponen cambios al servicio de sincronización; contadores, backlinks, grafo y calendario se derivan de la instantánea, no de tablas editables paralelas. El borrador del editor, la selección, el foco y el desplazamiento son estado de vista. En Fase 1 solo se necesita configuración en memoria; en Fase 2 se conecta el mismo contrato al almacenamiento real.

## 3. Modelo de dominio y formato portable v1

Las declaraciones son contratos TypeScript, no implementaciones. Los ID son UUID estables, independientes del título y de la posición; la marca de tipo evita usar, por ejemplo, un ID de enlace como ID de nota. Un `UtcInstant` es un instante ISO 8601 UTC con `Z`. Un `EditorialDate` es una fecha civil real `AAAA-MM-DD`, sin hora ni zona. Estas condiciones, y las rutas y URLs, se validan en los límites de entrada: una anotación TypeScript no valida un JSON.

```typescript
type Id<Kind extends string> = string & { readonly __entity: Kind };
type UtcInstant = string;
type EditorialDate = string;
type MarkdownPath = `${string}.md`;
type ThemeId = 'crimson' | 'violet';
type MotionLevel = 'off' | 'reduced' | 'full';
type SectionId = 'hero' | 'vault' | 'inspiration' | 'resources' | 'pipeline';
type Platform = 'youtube' | 'tiktok' | 'x' | 'facebook' | 'instagram' | 'web';
type Stage = 'idea' | 'script' | 'recording' | 'published';

interface Entity<Kind extends string> {
  readonly id: Id<Kind>;
  readonly createdAt: UtcInstant;
  readonly updatedAt: UtcInstant;
}
interface Note extends Entity<'note'> {
  readonly path: MarkdownPath;
  readonly title: string;
  readonly markdown: string;
  readonly frontmatterSource: string | null;
  readonly aliases: readonly string[];
  readonly tags: readonly string[];
}
interface InspirationLink extends Entity<'link'> {
  readonly url: string;
  readonly platform: Platform;
  readonly title: string;
  readonly adaptationNotes: string;
  readonly collectionIds: readonly Id<'collection'>[];
  readonly favorite: boolean;
}
interface Collection extends Entity<'collection'> { readonly name: string; }
interface ChecklistEntry {
  readonly id: Id<'check'>;
  readonly text: string;
  readonly done: boolean;
}
interface PipelineItem extends Entity<'piece'> {
  readonly title: string;
  readonly description: string;
  readonly stage: Stage;
  readonly position: number;
  readonly scheduledFor: EditorialDate | null;
  readonly noteId: Id<'note'> | null;
  readonly inspirationId: Id<'link'> | null;
  readonly checklist: readonly ChecklistEntry[];
}
interface HookItem extends Entity<'resource'> {
  readonly category: 'hook' | 'cta' | 'thumbnail' | 'hashtag';
  readonly title: string;
  readonly content: string;
}
interface HubConfig {
  readonly theme: ThemeId;
  readonly motion: MotionLevel;
  readonly glassOpacity: number;
  readonly sections: readonly { readonly id: SectionId; readonly enabled: boolean }[];
  readonly hero: {
    readonly title: string; readonly subtitle: string;
    readonly weeklyFocus: string; readonly animatedBackground: boolean;
  };
  readonly editorView: 'editor' | 'split' | 'preview';
  readonly explorerView?: 'bento' | 'list';
  readonly explorerSort?: 'modified' | 'title' | 'spoken';
  readonly inspirationView: 'bento' | 'carousel';
  readonly calendarView: 'month' | 'week';
}
type TimerClock =
  | { readonly status: 'idle' | 'paused'; readonly remainingSeconds: number }
  | { readonly status: 'running'; readonly endsAt: UtcInstant };
interface PomodoroRecord {
  readonly intervalId: Id<'interval'>;
  readonly period: 'focus' | 'break';
  readonly clock: TimerClock;
  readonly completedFocusIds: readonly Id<'interval'>[];
}
interface FolderMeta { readonly icon?: string; readonly color?: string; readonly pinned?: boolean; }
interface VaultCatalog {
  readonly folderMeta?: Readonly<Record<string, FolderMeta>>;
  readonly pinnedNoteIds?: readonly Id<'note'>[];
  readonly schemaVersion: 1;
  readonly vaultId: Id<'vault'>;
  readonly config: HubConfig;
  readonly collections: readonly Collection[];
  readonly links: readonly InspirationLink[];
  readonly hooks: readonly HookItem[];
  readonly pipeline: readonly PipelineItem[];
  readonly pomodoro: PomodoroRecord;
}
interface DiskCatalog extends VaultCatalog {
  readonly noteIndex: readonly { readonly id: Id<'note'>; readonly path: MarkdownPath }[];
}
interface VaultSnapshot extends VaultCatalog { readonly notes: readonly Note[]; }
interface BackupV1 {
  readonly format: 'crimson-vault';
  readonly exportedAt: UtcInstant;
  readonly snapshot: VaultSnapshot;
}

type SyncCode = GitHubCode | 'cancelled' | 'not-ready' | 'unavailable' | 'permission' | 'quota'
  | 'invalid-data' | 'unsupported-version' | 'stale-revision' | 'conflict' | 'io';
interface SyncIssue { readonly code: SyncCode; readonly path: string | null; }
interface SyncConflict {
  readonly id: Id<'conflict'>; readonly path: string;
  readonly kind: 'changed' | 'removed' | 'identity';
}
interface SyncState {
  readonly backend: 'memory' | 'local' | 'folder' | 'github';
  readonly phase: 'starting' | 'ready' | 'saving' | 'pending' | 'conflict' | 'error';
  readonly permission: 'unavailable' | 'unlinked' | 'prompt' | 'denied' | 'granted';
  readonly revision: number;
  readonly pendingPaths: readonly string[];
  readonly conflicts: readonly SyncConflict[];
  readonly lastLocalSaveAt: UtcInstant | null;
  readonly lastFolderWriteAt: UtcInstant | null;
  readonly lastGitHubSyncAt: UtcInstant | null;
  readonly issue: SyncIssue | null;
}
```

**Invariantes.** La carpeta de una nota se deriva de `path`, relativa a la raíz, nunca de `title`. `markdown` contiene el cuerpo sin la cabecera YAML; `frontmatterSource` conserva la cabecera original para no perder extensiones de Obsidian. `tags` contiene las etiquetas de cabecera; para buscar y dibujar se unen a las del cuerpo, sin duplicados. Los índices, HTML renderizado, porcentajes y miniaturas derivables no se serializan.

`sections` contiene exactamente una entrada por sección, incluidas las desactivadas; la posición en el array es el orden. Las colecciones son muchos a muchos y no repiten IDs. Las referencias de tarjeta son opcionales pero deben existir si no son nulas. Las posiciones son enteros consecutivos desde cero por columna. Mover una tarjeta renumera solo las columnas afectadas. Una eliminación referenciada exige confirmar la desvinculación; esa misma operación actualiza las referencias sin borrar las entidades relacionadas. Los wikilinks textuales no se borran.

## 4. Contratos de servicios

`Signal<T>` pertenece a `@angular/core`. La vista no recibe `WritableSignal`. Los resultados distinguen cancelación voluntaria, ausencia de capacidad y error operativo. Una promesa resuelta no implica por sí sola que OneDrive o iCloud hayan replicado nada.

```typescript
import type { Signal } from '@angular/core';

type SyncResult<Value = void> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: SyncIssue };
interface Preview {
  readonly token: Id<'preview'>;
  readonly kind: 'empty-folder' | 'markdown-folder' | 'vault-folder' | 'backup';
  readonly counts: Readonly<Record<'notes' | 'links' | 'hooks' | 'pipeline' | 'collections', number>>;
}
interface VaultSyncService {
  readonly snapshot: Signal<VaultSnapshot | null>;
  readonly state: Signal<SyncState>;
  initialize(): Promise<SyncResult>;
  previewFolder(): Promise<SyncResult<Preview>>;
  connectFolder(token: Id<'preview'>, action: 'open' | 'seed-empty'): Promise<SyncResult>;
  disconnectFolder(): Promise<SyncResult>;
  testGitHub(config: GitHubSyncConfig): Promise<SyncResult<GitHubAccess>>;
  previewGitHub(config: GitHubSyncConfig): Promise<SyncResult<GitHubPreview>>;
  connectGitHub(token: Id<'preview'>): Promise<SyncResult>;
  disconnectGitHub(): Promise<SyncResult>;
  rememberGitHub(rememberToken: boolean): SyncResult;
  save(next: VaultSnapshot, expectedRevision: number): Promise<SyncResult>;
  refresh(): Promise<SyncResult>;
  flush(): Promise<SyncResult>;
  resolveConflict(id: Id<'conflict'>, choice: 'use-folder' | 'keep-local'): Promise<SyncResult>;
  exportBackup(): SyncResult<Blob>;
  previewImport(file: Blob): Promise<SyncResult<Preview>>;
  confirmImport(token: Id<'preview'>): Promise<SyncResult>;
}
interface ThemeService {
  readonly theme: Signal<ThemeId>;
  readonly glassOpacity: Signal<number>;
  setTheme(theme: ThemeId): void;
  setGlassOpacity(opacity: number): void;
}
interface WikiRef { readonly target: string; readonly label: string | null; }
interface ParsedMarkdown {
  readonly plainText: string;
  readonly html: string; readonly wikilinks: readonly WikiRef[]; readonly tags: readonly string[];
  readonly wordCount: number; readonly spokenSeconds: number;
}
type WikiResolution =
  | { readonly kind: 'found'; readonly id: Id<'note'> }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly Id<'note'>[] }
  | { readonly kind: 'missing' | 'invalid' };
type Backlink =
  | { readonly origin: 'note'; readonly id: Id<'note'> }
  | { readonly origin: 'pipeline'; readonly id: Id<'piece'> };
interface MarkdownParserService {
  parse(source: string): ParsedMarkdown;
  resolve(ref: WikiRef, from: MarkdownPath | null, notes: readonly Note[]): WikiResolution;
  backlinks(noteId: Id<'note'>, snapshot: VaultSnapshot): readonly Backlink[];
}
type SpeechStatus = 'unsupported' | 'idle' | 'requesting' | 'listening' | 'denied' | 'error';
interface SpeechCaptureService {
  readonly status: Signal<SpeechStatus>;
  readonly interimText: Signal<string>;
  readonly finalText: Signal<string>;
  start(locale: string): Promise<'listening' | 'unsupported' | 'denied' | 'busy' | 'cancelled' | 'failed'>;
  stop(): void;
  cancel(): void;
}
interface SmoothScrollService {
  readonly effectiveMotion: Signal<MotionLevel>;
  readonly progress: Signal<number>;
  attach(viewport: Window | HTMLElement): void;
  scrollTo(target: HTMLElement | number): void;
  suspend(): () => void;
  detach(): void;
}
```

| Propietario | Obligaciones observables |
| --- | --- |
| `VaultSyncService` | Inicialización idempotente sin solicitar permisos. Selector de carpeta desde un gesto; una previsualización no escribe. Tokens de confirmación de un solo uso, ligados a su operación y revisión. Serializa escrituras; rechaza revisiones obsoletas sin aplicar el cambio. `save` confirma durabilidad en al menos una capa o informa fallo; `flush` confirma archivos pendientes en la carpeta vinculada. El estado muestra por separado un fallo de la otra capa. |
| `ThemeService` | Proyecta `HubConfig` al atributo `data-theme` del elemento raíz y a la opacidad CSS, sin recargar ni recrear vistas. Un solo clic cambia de tema; el ajuste se guarda mediante el mismo flujo de configuración que los módulos. Rechaza valores no finitos y limita los finitos al rango de diseño. |
| `MarkdownParserService` | Funciones puras. Usar un parser probado como `markdown-it` para tokens y DOMPurify para sanear el HTML de salida; HTML crudo desactivado. No ejecuta scripts, no confía en HTML importado, no navega ni crea notas. El editor decide qué hacer ante `missing` o `ambiguous`. |
| `SpeechCaptureService` | Adaptador de `SpeechRecognition` o equivalente prefijado. Solo solicita micrófono por gesto, en contexto compatible; `stop` recoge el resultado final, `cancel` lo descarta. Ignora callbacks de sesiones anteriores y libera el reconocedor al cerrar. Nunca inicia escucha automáticamente. |
| `SmoothScrollService` | Un único controlador Lenis y ciclo de frames por viewport, fuera de la detección de cambios de Angular. `attach` repetido no duplica listeners; `suspend` devuelve una liberación idempotente para diálogos/teleprompter; `detach` cancela frames, observadores y listeners. Sin soporte o sin movimiento usa scroll nativo. |

## 5. Persistencia, sincronización y recuperación

| Representación | Contenido y autoridad |
| --- | --- |
| Carpeta elegida, archivos `.md` UTF-8 | Una nota por archivo, con cuerpo Markdown ordinario, etiquetas y `[[wikilinks]]` nativos. Se crean por defecto `Guiones/`, `Ideas/`, `Estrategia/` e `Inbox/`; se conservan rutas y subcarpetas existentes. No se toca `.obsidian/`, carpetas ocultas, adjuntos ni archivos no administrados. |
| `hub-config.json` en esa raíz | Un `DiskCatalog`: toda la configuración, recursos, inspiración, colecciones, pipeline, Pomodoro e índice ID/ruta. No duplica cuerpos de notas. La carpeta es la representación primaria para interoperar. OneDrive o iCloud Drive sincronizan por su cuenta una carpeta **local**; no hay login, API de nube ni garantía de entrega remota. |
| `localStorage`, clave `crimson-vault:v1` | Instantánea completa y revisión local más un registro mínimo de bases de comparación y escrituras pendientes, por `vaultId`. Respaldo automático tras cambios; es el almacenamiento activo si no hay carpeta. No guardar handles, permisos, audio ni HTML de terceros. |
| Descarga/importación `.json` | `BackupV1` autocontenido, con todos los cuerpos, metadatos desconocidos de las notas, relaciones, preferencias y Pomodoro. No contiene rutas absolutas, permisos ni estados transitorios de sincronización. No es el mismo formato que `hub-config.json`. |

1. **Arranque y vinculación.** Recuperar la última copia local válida o un vault vacío. Detectar `showDirectoryPicker` y permisos, sin suponer soporte por el nombre del navegador. La vinculación es voluntaria, requiere contexto seguro y gesto. Con consentimiento se conserva el handle en IndexedDB, fuera del formato portable; verificar permiso e identidad al recargar, sin solicitar permisos automáticamente. Sin retención o sin soporte, trabajar en local y permitir volver a elegir la carpeta. Mostrar recuentos y si la carpeta es nueva, contiene Markdown o ya posee catálogo. Abrir una bóveda existente requiere confirmación y ofrecer respaldo de la local; sembrar desde la local solo procede sobre una carpeta vacía. Cancelar no cambia la bóveda activa.
2. **Identidad y compatibilidad.** Leer Markdown con o sin YAML. En una nota nueva se escriben claves YAML ordinarias `cv-id`, `title`, `tags`, `aliases`, `cv-created`, `cv-updated`; preservar valores ajenos con un parser YAML de ida y vuelta, sin reescribir todo al leer. Para notas externas sin `cv-id`, reutilizar el ID del índice por ruta o asignarlo al adoptar la nota; registrar el índice al confirmar y añadir la clave en su próxima edición. Con `cv-id` estable, un renombrado externo conserva las relaciones por ID. Una identidad ambigua se presenta como conflicto. Rutas relativas normalizadas con `/`: sin escape de la raíz, segmentos reservados ni colisiones por mayúsculas en Windows. No mover ni renombrar un archivo por editar solo su título.
3. **Guardado.** Agrupar pulsaciones del editor con 500 ms de inactividad. Un guardado explícito o un cambio de vista solicita el vaciado inmediato de la cola. Mantener el borrador mientras se confirma el guardado. Para una carpeta vinculada, escribir/cerrar las notas modificadas antes del catálogo. Registrar lo pendiente antes de tocar disco y retirarlo solo tras éxito; la API no ofrece una transacción de varios archivos. Un reintento tras cierre parcial compara lo ya escrito y no duplica notas. Un fallo de cuota, permiso o disco se hace visible; si ninguna capa persiste, mantener el contenido en memoria y permitir exportarlo. No anunciar «guardado» en ese caso.
4. **Cambios externos.** `refresh` al revincular, al volver a la ventana o por acción explícita. Comparar contenido de la última base conocida con el actual y el local antes de sustituir cada archivo o catálogo. Incorporar cambios solo externos; si ambas versiones difieren de la base y entre sí, detener ese reemplazo, mostrar ruta y elecciones, y ofrecer exportar la versión local. Revalidar al resolver. Sin base fiable, no sobrescribir por fecha. Una identidad duplicada requiere corregir la ambigüedad y refrescar. Una revisión local más reciente en otra pestaña invalida el borrador de escritura, no su texto. No se promete edición colaborativa ni bloqueo frente a otros programas.
5. **Respaldo y restauración.** Previsualizar sin efectos: mostrar tamaño y recuentos, validar forma, `schemaVersion`, fechas, rutas, IDs únicos, configuración y referencias completas. Rechazar versión futura, JSON truncado o relación huérfana con diagnóstico y sin mutar el estado. Confirmar reemplaza la copia local en una operación y deja desvinculada la carpeta anterior; no hay fusión implícita ni borrado de archivos de disco. Si falla el almacenamiento, se conserva la bóveda previa. Reconectar una carpeta es una decisión posterior. Desvincular nunca elimina archivos y avisa si hay escrituras pendientes.

La cápsula distingue «Solo local», «Guardando», «Pendiente de carpeta», «Guardado en carpeta», «Conflicto» y «No guardado», con detalle de error accesible. Al revincular la misma bóveda se recuperan sus pendientes antes de comparar; nunca se reproduce la cola de un `vaultId` sobre otro. La copia del navegador y la descarga JSON contienen texto legible: no son un almacén de secretos ni se envían a analítica.

## 6. Sistema visual Liquid Crystal

### Tokens de color

| Token CSS | Carmesí (inicial) | Violeta neón | Uso |
| --- | --- | --- | --- |
| `--bg-base` | `#050507` | `#070614` | Fondo principal. |
| `--bg-surface` | `#0D0D12` | `#100E24` | Superficie secundaria y sustituto opaco del cristal. |
| `--accent-primary` | `#E61E2A` | `#6366F1` | Acción principal, selección y progreso. |
| `--accent-secondary` | `#FF4D5A` | `#06B6D4` | Hover, foco visible y énfasis. |
| `--accent-glow` | `rgba(230, 30, 42, 0.35)` | `rgba(99, 102, 241, 0.40)` | Reflejo y luz ambiental. |
| `--text-primary` | `#F5F5F7` | `#F5F5F7` | Texto y títulos. |
| `--text-secondary` | `#9CA3AF` | `#9CA3AF` | Metadatos, etiquetas y placeholders. |
| `--text-on-accent` | `#000000` | `#000000` | Texto sobre el botón de acento sólido, sin depender de un glow para el contraste. |

| Token o propiedad común | Valor y regla |
| --- | --- |
| `--glass-opacity` | `0.03` inicial, rango `0.02` a `0.12`, paso `0.01`. Fondo inicial `rgba(255, 255, 255, 0.03)`; el control modifica el alfa del fondo, no la opacidad del texto ni de toda la tarjeta. |
| `--glass-filter` | `blur(20px) saturate(180%)` aplicado con `backdrop-filter`; sin soporte, usar `--bg-surface`. |
| `--glass-border` / `--glass-border-hover` | `1px solid rgba(255, 255, 255, 0.08)` / `1px solid rgba(255, 255, 255, 0.18)` y reflejo superior sutil en hover. |
| `--shadow-glass` / `--shadow-nav` | `0 16px 48px rgba(0, 0, 0, 0.45)` / `0 12px 40px rgba(0, 0, 0, 0.6)`. |
| `--radius-card` / `--radius-capsule` | `8px` / `9999px`. Reservar el cristal para elementos funcionales y tarjetas de contenido, no encajonar secciones enteras. |
| `--font-display` / `--font-ui` / `--font-mono` | `Space Grotesk` para títulos, `Inter` para interfaz y lectura, `JetBrains Mono` para editor, tiempo y métricas. Fuentes locales con fallback `sans-serif` o `monospace`; espaciado de letras normal. |
| `--ease-reveal` | `cubic-bezier(0.22, 1, 0.36, 1)` para revelado y transiciones. |

La primera vista es el centro de trabajo. El Hero editable identifica a Humus Inspiration desde el primer viewport; su luz ambiental difuminada da el efecto de orbes fundidos en el fondo, sin discos decorativos por encima de texto o controles. El resto del dashboard prima la lectura y la edición. La navbar es una cápsula centrada, fija (`position: fixed`), con espacio reservado para no tapar el foco ni los destinos de las anclas. Contiene navegación activa, estado de sincronización con texto accesible, buscador global, `+ Capturar`, Pomodoro y ajustes. En ancho estrecho, las secciones pasan a un menú accesible; ninguna acción queda disponible únicamente por hover. En Fase 1 se reservan las posiciones de herramientas posteriores, sin simular que ya guardan, escuchan o cronometran.

### Movimiento y accesibilidad

| Nivel efectivo | Comportamiento |
| --- | --- |
| `full` | Lenis (`lenis`) suaviza el scroll del documento. `IntersectionObserver` revela cada bloque una sola vez: fade-up de `12px`, blur de `6px` a nítido en `320ms`, escalonado de `60ms` con tope de `240ms`. Parallax del ambiente del Hero limitado a `8px`; spotlight dentro de la tarjeta solo con puntero fino. |
| `reduced` | Scroll nativo; sin inercia, desplazamiento de entrada, blur animado, spotlight ni parallax. Se permite opacidad de hasta `100ms`. |
| `off` | Scroll nativo, contenido visible de inmediato, sin transiciones decorativas ni frames ambientales. |

El ajuste inicial es `full`, pero `prefers-reduced-motion: reduce` limita el nivel efectivo como máximo a `reduced`; elegir `off` prevalece incluso si luego cambia el sistema. Cambiar la preferencia en caliente desmonta los efectos anteriores. El Hero estático no hace parallax. Sin observador, todo el contenido queda visible. Lenis no captura el scroll propio del editor, paneles, carrusel ni teleprompter; los campos conservan teclado y selección nativos.

La barra de lectura mide `2px` en el borde superior: fracción entre 0 y 1 del desplazamiento sobre el recorrido disponible, 0 cuando no hay recorrido. Scrollbar de `6px` donde lo permita el navegador (`thin` si no): pista transparente, thumb translúcido y `--accent-primary` en hover. Mantener indicadores nativos en colores forzados. WCAG 2.2 AA como objetivo: contraste mínimo 4.5:1 en texto normal y 3:1 en texto grande y controles relevantes, comprobado sobre el fondo compuesto. Foco visible, iconos con nombre accesible, orden de tabulación lógico, diálogos con foco contenido y devuelto al disparador, controles táctiles principales de al menos `44px`. Secciones, errores y estados no se distinguen solo por color.

## 7. Experiencia y reglas funcionales

### Panel lateral y presets

Cada una de las cinco secciones se puede activar, ocultar y reordenar por arrastre o controles de teclado. El orden se refleja inmediatamente tanto en el dashboard como en la cápsula. Ocultar no borra, no altera métricas y no deja elementos invisibles en la secuencia de foco. Ajustes, captura, paleta y Pomodoro son herramientas globales, no secciones ocultables. Si se apagan todas, queda un estado vacío con acceso a los ajustes. El panel incluye tema en un clic, opacidad del cristal y nivel de movimiento.

| Preset | Secciones visibles en orden |
| --- | --- |
| Modo Completo (inicial) | Centro de mando, Bóveda, Inspiración, Recursos, Pipeline. |
| Solo Escritura | Bóveda. |
| Solo Inspiración | Inspiración. |
| Producción | Pipeline, Bóveda, Recursos. |

Aplicar un preset sustituye solo orden y visibilidad; conserva contenido, tema y preferencias. Las secciones apagadas se añaden detrás en el orden de Modo Completo al aplicar el preset. Un orden/selección manual que no coincida con un preset se muestra como «Personalizado».

### Centro de mando

Título, subtítulo, enfoque semanal y fondo ambiental animado son editables. Acciones: **Nueva Nota** abre una nota en Inbox, **Guardar Link** abre la captura de inspiración y **Captura por Voz** abre captura con la opción de micrófono. Las métricas se recalculan tras cada cambio: número de notas, de enlaces, de piezas en Guion o Grabación y de intervalos de concentración completados distintos. No contar Idea, Publicado ni descansos como producción o sprints. Sin datos, los cuatro contadores son cero. Las acciones de Fases 4 y 5 se habilitan cuando exista su destino.

### Bóveda de ideas

**Barra de inserción y asistente de bloques.** En Editor y Dividido, cada inserción sustituye solo el rango seleccionado del cuerpo o se inserta en el cursor. Cancelar no modifica el borrador. Una tabla GFM admite de 1 a 8 filas de datos y de 1 a 6 columnas, con encabezado editable y alineación por columna; al insertarla el cursor queda en la primera celda de datos. El asistente ofrece plantillas Mermaid de flujo, secuencia, mapa mental, arquitectura, calendario de publicación y ciclo de revisión, y permite editar su fuente antes de insertar. Dividido y Vista Previa renderizan los bloques de la nota en su posición, sin persistir el gráfico. Un error de diagrama identifica el problema, conserva la fuente y no bloquea la edición ni el guardado.

La misma barra inserta callouts de Obsidian, tareas, citas, código con lenguaje, wikilinks con alias opcional y enlaces a adjuntos relativos a la nota, dentro de la bóveda. No sube ni sincroniza adjuntos. Los bloques de código y sus ejemplos se conservan literales al refactorizar rutas. Ninguna inserción modifica el esquema portable v1, UUID, YAML ni metadatos editoriales: se usa el guardado normal de `Editor`. Aceptación: verificar selección/cursor, render en vivo, errores recuperables y una ida y vuelta por el entorno de sincronización simulado, sin datos ni credenciales reales.

- **Explorar y escribir.** Carpetas iniciales Guiones, Ideas, Estrategia e Inbox; búsqueda inmediata sobre título, alias y cuerpo, combinable con carpeta y filtro por `#etiquetas`. Modos Editor, Dividido y Vista Previa sobre la misma nota y borrador; en móvil, Dividido apila editor y lectura. El guardado informa si está en memoria, local, pendiente de carpeta o en conflicto.
- **Plantillas en un clic.** Nota en blanco; Guion Short/TikTok (hook, desarrollo, cierre); Video YouTube (apertura, bloques, CTA); Hilo de X (apertura y entradas). Aplicar a una nota nueva no toca las demás. Reemplazar un borrador no vacío requiere confirmación.
- **Wikilinks.** Aceptar `[[Destino]]`, `[[carpeta/Destino]]` y `[[Destino|texto visible]]`. No interpretar ejemplos escapados, código inline ni bloques de código. Resolver ruta explícita primero, después mismo directorio y finalmente nombre base, título o alias único del vault, con comparación Unicode normalizada y sin distinguir mayúsculas. Si hay varios candidatos del mismo nivel, pedir elección. Un clic sobre un destino válido ausente crea y abre una única nota en Inbox, o en su ruta explícita válida. Renderizar, indexar o abrir el grafo no crea notas.
- **Backlinks.** Panel inferior navegable: notas con wikilinks al destino y tarjetas que contienen la referencia en título/descripción o lo vinculan por `noteId`. Una entrada por origen, incluso con varias menciones. Reindexar al crear, editar, renombrar o quitar referencias. Conservar aliases al renombrar cuando sea necesario; no reescribir en silencio el Markdown de otra nota.
- **Grafo.** HTML5 Canvas con nodos de notas arrastrables, aristas dirigidas de wikilinks y nodos de etiqueta con aristas distinguibles también por trazo. Un arrastre recoloca sin abrir ni editar datos; un clic sobre nota la abre. Adaptar al tamaño y densidad de píxeles, redibujar cuando cambien datos o interacción. Ofrecer lista equivalente de notas y conexiones navegable con teclado y lector de pantalla.
- **Zen.** Pantalla completa sin cápsula, con palabras y tiempo hablado. Contar palabras del texto visible (incluido el texto de un enlace), no la sintaxis, URLs de destino ni bloques de código. A 140 palabras/minuto, `segundos = ceil(palabras × 60 / 140)`; vacío da `0:00`, 280 palabras dan `2:00`.
- **Teleprompter.** Disponible en cualquier nota. Pantalla completa nativa por gesto o vista de alto completo si no está disponible. Inicia en pausa: reproducir/pausar, velocidad `10–150 px/s`, fuente `20–72 px` y espejo horizontal solo del texto. Un `requestAnimationFrame` usa tiempo transcurrido, no píxeles por frame; pausa al ocultarse la pestaña y al llegar al final. No compite con Lenis. `Escape` devuelve al editor y restaura foco; salir cancela el ciclo. Con movimiento reducido solo avanza tras pulsar reproducir.

### Hub de inspiración

Pegar una URL HTTP(S) sin credenciales detecta la plataforma con el parser `URL` y host reconocido, nunca por una subcadena del título o de la ruta. Deduplicar por URL canónica (en YouTube, ID de vídeo); quitar solo seguimiento conocido, no los parámetros que identifican el contenido. Si ya existe, ofrecer abrir la ficha. Título editable, notas «¿Qué adaptar de este contenido?», favoritos, varias colecciones temáticas y filtros combinables. Bento y Carrusel Horizontal comparten filtros, selección y registros; el carrusel se recorre con teclado sin desplazar horizontalmente toda la página.

| Plataforma | Presentación y degradación |
| --- | --- |
| YouTube | Reconocer página de vídeo, Shorts y `youtu.be`. Miniatura HD, calidad inferior si falta; al clic cargar el reproductor oficial del ID validado. Si la miniatura o el reproductor no están disponibles, conservar título, dominio y enlace. |
| TikTok, X (Twitter), Facebook, Instagram | Reconocer enlaces de publicación de los dominios oficiales, incluidos `x.com` y `twitter.com`. Tarjeta con plataforma, dominio, título y anotación; solo cargar un embed oficial admitido tras interacción. Contenido privado, redirección no verificable, bloqueo de cookies, falta de red o denegación del proveedor mantienen la tarjeta enriquecida y el enlace directo. |
| Web general | Dominio, título inicialmente basado en el dominio, título editable y enlace directo. No depender de scraping, CORS ni un proxy para guardar. |

Las URLs no admitidas no se guardan ni se embeben. Construir el reproductor desde identificadores y orígenes permitidos; nunca insertar HTML/SDK pegado ni requerir secretos en el cliente. La acción de abrir el original sigue disponible con `noopener noreferrer`. Las previsualizaciones remotas requieren red; una caída del proveedor no bloquea la bóveda.

### Banco de hooks y recursos

Creación rápida por categoría **Hooks**, **CTAs**, **Miniaturas** (brief o referencia textual) y **Hashtags**. Copiar en un clic escribe el contenido exacto, incluidos saltos de línea, mediante Clipboard API desde un gesto. Anunciar éxito solo si se confirma; si el portapapeles no está disponible, mantener el texto seleccionable para copia manual.

### Pipeline y calendario editorial

Kanban con Angular CDK Drag & Drop: **Idea → Guion → Grabación → Publicado**. Una pieza tiene un título, descripción, nota y link opcionales, checklist editable y fecha opcional. Arrastrar entre columnas o reordenar dentro de una conserva su ID; existe una acción de teclado equivalente. Progreso de prepublicación `round(100 × completadas / total)` y `0%` sin entradas; expresar también el número de tareas completadas. Publicar es una decisión editorial, no un efecto de marcar la última tarea.

Mes y semana son proyecciones de `scheduledFor`, con lunes como comienzo de semana. Cambiar la fecha en la tarjeta o en el calendario actualiza la otra vista desde el mismo ID. Una pieza sin fecha sigue en el tablero y no ocupa una celda. La fecha civil no se convierte a medianoche UTC: cambiar de zona horaria no debe mover la pieza al día anterior. Abrir una pieza desde cualquiera de las vistas lleva al mismo detalle y a sus vínculos.

### Herramientas globales

- **Paleta de comandos.** `Ctrl+K` o `Cmd+K` y botón de la cápsula abren un diálogo buscable de notas, enlaces, secciones y acciones (incluido cambiar de tema). Flechas seleccionan, `Enter` ejecuta, `Escape` sale y devuelve el foco. Un destino oculto se identifica y ofrece habilitarlo explícitamente; la búsqueda nunca cambia por sí sola el preset.
- **Captura rápida.** `+ Capturar` está disponible desde la navegación global; en vistas inmersivas también mediante la paleta. Crear texto en Inbox no necesita micrófono ni reactivar la Bóveda. El dictado requiere acción expresa: resultado provisional separado, resultado final insertado una vez sin sustituir el texto escrito. Permiso denegado, servicio ausente o sin red dejan la captura manual operativa. Confirmar crea una sola nota; cancelar descarta el borrador y detiene escucha. Humus Inspiration no graba ni guarda audio; se informa de que el proveedor de voz del navegador puede usar red.
- **Pomodoro.** Cápsula `mm:ss`, concentración de 25 min y descanso de 5 min, con iniciar, pausar, reanudar y restablecer. Mientras corre manda la hora de fin, no el número de callbacks; al recuperar foco o recargar se reconcilia el tiempo. Al vencer se prepara el siguiente período en pausa. Solo una concentración completada añade su `intervalId` una vez; un descanso, reinicio o segundo refresco no suman. El Hero lee el mismo historial.

## 8. Plan de aceptación por fase

Los escenarios siguientes son condiciones de aceptación, **no resultados de pruebas ejecutadas**. En Fases 1 a 5: pruebas unitarias deterministas con el runner soportado por la versión de Angular elegida y `TestBed` cuando haya inyección; reloj, almacenamiento, APIs y proveedores sustituibles. Para recorridos entre vistas, Playwright sobre la aplicación; para capacidades nativas, distinguir adaptador simulado, navegador real y prueba manual. Cada entrega incluye el resultado del build de producción con plantillas estrictas y de las pruebas de la fase, más las regresiones de fases anteriores que toque el cambio.

### Fase 0: especificación maestra

| ID | Comprobación | Resultado exigido |
| --- | --- | --- |
| F0.1 | Inspeccionar la raíz y el documento. | Solo se entrega `SPEC.md`; no hay aplicación creada, dependencias instaladas ni servidor iniciado por esta fase. |
| F0.2 | Revisar las declaraciones, tablas de tokens y escenarios. | Figuran los seis modelos pedidos, los cinco servicios con entradas/salidas, ambas paletas, los cuatro presets, los propietarios de los datos y criterios para Fases 0 a 5. |
| F0.3 | Revisar con el responsable del producto antes de escribir código. | La Fase 1 permanece bloqueada hasta aprobación explícita; cualquier discrepancia se corrige primero aquí. |

### Fase 1: shell, temas y movimiento

**Plan:** shell y registro modular, luego tema/cristal, después adaptador Lenis y accesibilidad del panel. **Unitarias críticas:** `ThemeService`, `SmoothScrollService` y proyección de presets/orden. La configuración aún no necesita sobrevivir una recarga.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F1.1 | Arrancar sin preferencias, alternar tema con un clic y variar la opacidad. | Carmesí inicial; Violeta aplica los tokens de la tabla sin recarga. Cambiar opacidad no atenúa texto; valores fuera del rango se limitan y un valor no finito no cambia el anterior. |
| F1.2 | Aplicar cada preset; mover una sección con teclado y arrastre; apagar todas y reactivar una. | Orden y visibilidad coinciden en dashboard y cápsula, los cuatro presets coinciden con su tabla y ajustes sigue alcanzable aun sin secciones. |
| F1.3 | Adjuntar dos veces el controlador de scroll; simular inicio, mitad, final y documento sin recorrido. Cambiar `prefers-reduced-motion` durante la sesión. | Una sola instancia/ciclo; progreso 0%, 50%, 100% y 0% respectivamente. En modo reducido cesan inercia, blur y parallax; en `off` todo es visible inmediatamente. Al desmontar no quedan listeners ni frames. |
| F1.4 | Navegar por anclas, abrir/cerrar el panel con teclado y repetir a 360 px de ancho. | Se indica la sección activa; la cápsula no tapa el destino, el foco vuelve al disparador y los controles globales siguen accesibles sin desbordamiento horizontal de página. |

### Fase 2: persistencia híbrida

**Plan:** códec Markdown/catálogo y validadores, adaptador local, enlace de carpeta con cola, por último respaldo y conflictos. **Unitarias críticas:** `VaultSyncService` con adaptadores controlables, códec YAML, validación de esquema y conciliación. Probar también el ciclo real en una carpeta temporal autorizada de un navegador compatible, nunca sobre la bóveda personal como fixture.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F2.1 | Abrir una carpeta con Markdown sin ID, una nota con YAML ajeno y un adjunto. Editar el cuerpo, cerrar y revincular. | El `.md` se lee como texto fuera de la app; cuerpo, etiquetas, ID y campos ajenos sobreviven. El adjunto queda idéntico. El índice de `hub-config.json` apunta a la ruta correcta, sin duplicar la nota. |
| F2.2 | Probar por separado API ausente, selector cancelado y permiso revocado durante una escritura. Editar nota y tema, recargar y luego revincular. | Cancelar no cambia el vault; el modo local conserva cuerpo y tema. La carpeta no se anuncia actualizada si faltó permiso; al recuperarlo se vacían los pendientes del mismo vault. |
| F2.3 | Modificar un archivo solo externamente y refrescar; repetir modificando también el borrador local. Intentar guardar desde una revisión antigua. | El cambio exclusivamente externo se incorpora. Las dos versiones divergentes producen conflicto sin sobreescritura automática; el usuario puede conservar una tras revisar. La revisión antigua se rechaza sin perder su texto. |
| F2.4 | Exportar un vault con las cuatro clases de contenido, colección, configuración y Pomodoro. Previsualizar, cancelar y después confirmar la importación en otro perfil. | Cancelar no cambia nada. La instantánea restaurada es equivalente campo a campo, incluidos cuerpos y referencias por ID. Restaurar no escribe sobre la carpeta vinculada anteriormente. |
| F2.5 | Importar JSON truncado, versión futura o tarjeta con ID huérfano; simular falta de cuota tanto al importar como al guardar sin carpeta. | El import inválido o sin espacio conserva la copia anterior. Un borrador no guardado permanece exportable y muestra el error; nunca se presenta como persistido. |
| F2.6 | Interrumpir después de cerrar un `.md` y antes de escribir el catálogo; reabrir y reintentar. | La cola identifica el catálogo pendiente, no duplica el `.md` ya escrito y solo declara «Guardado en carpeta» al finalizar. |

### Fase 3: centro de mando y bóveda

**Plan:** proyecciones del Hero y editor, después parser/índices, Canvas y modos de lectura. **Unitarias críticas:** `MarkdownParserService`, resolución de wikilinks, backlinks, métricas y avance del teleprompter con reloj de frames controlado. Las tarjetas o sprints de prueba pueden entrar desde un respaldo v1 antes de existir las pantallas de Fases 4 y 5.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F3.1 | Editar Hero y enfoque semanal; cargar dos notas, un enlace, una tarjeta por etapa y un sprint completado. | Al reabrir se conservan los textos; las cuatro métricas son 2, 1, 2 y 1. Crear otra nota desde el Hero cambia solo el primer contador a 3. |
| F3.2 | Crear una nota con cada plantilla, buscar por texto y etiqueta dentro de una carpeta y alternar los tres modos del editor. | Aparecen solo coincidencias de los filtros activos. Cada plantilla tiene su estructura prevista y el borrador se conserva al alternar; cancelar un reemplazo deja el cuerpo intacto. |
| F3.3 | Una nota menciona dos veces `[[Luz]]` y una tarjeta la vincula y menciona. Añadir una mención solo en código desde otra nota. Abrir además un destino ausente y uno ambiguo. | «Luz» recibe dos backlinks distintos, no cuatro ni uno procedente del código. El destino ausente se crea solo al clic y una sola vez; una ambigüedad ofrece elección. La vista previa muestra HTML saneado y no ejecuta contenido importado. |
| F3.4 | Mostrar dos notas enlazadas que comparten etiqueta; arrastrar un nodo, hacer clic en él y recorrer la alternativa de teclado. | Canvas visible con aristas de ambos tipos; arrastrar no navega, clic abre el ID correcto. La lista alternativa permite abrir el mismo destino sin usar el puntero. |
| F3.5 | En Zen mostrar texto vacío y después 280 palabras. En teleprompter, ejecutar a 60 px/s durante 2 s a dos cadencias de frames, variar fuente, espejar, pausar y salir. | Tiempos hablados `0:00` y `2:00`; avance cercano a 120 px en ambas cadencias (tolerancia de un frame). Solo se espeja el texto, en pausa no avanza y `Escape` restaura el foco sin dejar un ciclo activo. |

### Fase 4: inspiración, recursos y editorial

**Plan:** clasificador de enlaces y fichas, colecciones y recursos; luego comandos de tablero y calendario sobre las mismas piezas. **Unitarias críticas:** detección/canonicalización por plataforma, selección de preview/fallback, portapapeles, reordenamiento, progreso y fechas civiles. Los tests del proveedor usan respuestas controladas, no la disponibilidad de publicaciones reales.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F4.1 | Pegar ejemplos de YouTube (incluido enlace corto al mismo vídeo), TikTok, X/Twitter, Facebook, Instagram y web general; simular embed bloqueado. | Clasificación correcta sin duplicar YouTube. Se ve la miniatura disponible y el reproductor solo carga al clic. Las otras redes conservan ficha/enlace si falla el embed; la web permite editar el título sin consultar metadatos externos. |
| F4.2 | Anotar una adaptación, asignar dos colecciones, marcar favorito y filtrar por plataforma; pasar de Bento a Carrusel y recargar. | Se muestran los mismos IDs en las dos vistas; notas personales, favorito, pertenencias y vista elegida se conservan al recargar. |
| F4.3 | Crear un recurso en cada categoría; copiar contenido multilínea y repetir con portapapeles denegado. | El contenido copiado coincide carácter por carácter. Sin permiso hay selección manual y no aparece un falso éxito. |
| F4.4 | Vincular nota y enlace a una tarjeta, moverla por arrastre y por teclado, reordenar dos tarjetas y marcar dos de tres tareas. | Se preservan IDs y vínculos; cada columna tiene posiciones consecutivas. Progreso `67%` y `0%` con lista vacía. Se actualizan el detalle y los backlinks, sin cambiar de etapa por completar la lista. |
| F4.5 | Programar el 31 de marzo, mover al 1 de abril en calendario y quitar la fecha en tablero; repetir en dos zonas horarias. | Mes, semana y tarjeta muestran siempre el mismo día civil y una sola pieza. Al quitar la fecha desaparece del calendario, no del tablero. |

### Fase 5: productividad y cierre

**Plan:** paleta y captura global, adaptador de voz, temporizador persistido y recorrido integral. **Unitarias críticas:** `SpeechCaptureService`, búsqueda/ejecución de comandos, deduplicación del dictado y máquina de estados Pomodoro con reloj simulado.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F5.1 | Abrir paleta con `Ctrl+K`, `Cmd+K` y el botón; buscar nota, enlace, sección y tema. Seleccionar con teclado y cancelar en otra apertura. | Cada resultado ejecuta una acción una sola vez, los módulos ocultos no se reactivan en silencio y `Escape` devuelve el foco sin perder la edición previa. |
| F5.2 | Abrir captura desde dos secciones; dictar un parcial y un final repetido, conservar texto escrito, guardar. Repetir con cancelación, permiso denegado y API ausente. | Se crea una sola nota en Inbox sin duplicar palabras ni reemplazar el texto manual. Cancelar no guarda; sin voz se puede escribir; al cerrar el modal no queda micrófono activo ni se aceptan callbacks tardíos. |
| F5.3 | Iniciar 25 min, pausar/reanudar, ocultar la pestaña y recuperar con el plazo vencido; recargar dos veces. Completar luego 5 min de descanso y probar restablecer. | Sin deriva por pestaña inactiva: la concentración suma exactamente un sprint y prepara descanso en pausa. Ni el descanso ni el reinicio incrementan el contador del Hero. |
| F5.4 | Recorrer captura en Inbox → nota → referencia de inspiración → pieza con checklist y fecha → calendario → exportar/restaurar. Repetir la edición sin red. | Mismos cuerpos, IDs, fechas y vínculos tras restaurar; las acciones locales siguen funcionando con la app cargada aunque voz o embeds no estén disponibles. |
| F5.5 | Revisar escritorio 1440×900, móvil 360×800, zoom al 200%, teclado, lector de pantalla y movimiento reducido en ambos temas. | Sin solapamientos ni scroll horizontal de página; foco visible/restaurado, navegación alternativa para Canvas y arrastre, estados anunciados y contrastes AA sobre superficies compuestas. Registrar resultados y excepciones reales, no inferirlos de los tokens. |

**Registro de aprobación:** el responsable aprobó las Fases 0 y 1 y luego sustituyó la pausa entre fases por ejecución continua de Fases 2 a 5. Se mantienen los requisitos funcionales y, antes de publicar cada fase, son obligatorios el build de producción, las unitarias y las E2E en verde. Solo entonces se hace commit y push a la rama actual.

### Fase 6: GitHub Cloud Sync

**Alcance autorizado:** añadir un tercer modo de trabajo sin backend. Carpeta local y GitHub son destinos alternativos, no dos escritores simultáneos. El respaldo local y el formato portable v1 no cambian. Una copia local durable no acredita un commit remoto. La conexión de datos de la app es independiente del repositorio Git del proyecto.

```typescript
interface GitHubSyncConfig {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly basePath: string;
  readonly token: string;
  readonly rememberToken: boolean;
}
type GitHubCode = 'github-config' | 'github-401' | 'github-403' | 'github-404' | 'github-409'
  | 'github-429' | 'github-offline' | 'github-data' | 'github-policy' | 'github-path' | 'github-io' | 'github-secret';
interface GitHubAccess {
  readonly branch: string;
  readonly protectedBranch: boolean;
  readonly unborn: boolean;
  readonly publicRepository?: boolean;
}
interface GitHubPreview extends Preview { readonly access: GitHubAccess; readonly destination: string; }
interface GitHubVaultProvider {
  testConnection(): Promise<GitHubAccess>;
  scan(): Promise<{ files: ReadonlyMap<string,string>; versions: ReadonlyMap<string,string>; empty: boolean }>;
  read(path: string): Promise<string | null>;
  write(path: string, value: string | null, expectedSha: string | null): Promise<string | void>;
}
```

**Contrato.** `GitHubVaultProvider` implementa el puerto de archivos usado por `VaultSyncService`: inventario recursivo con contenido y SHA por ruta, lectura, escritura y eliminación condicionales. `VaultSyncService` conserva la propiedad de la previsualización, la revisión local, la cola serial, la confirmación, la conciliación y las elecciones de conflicto. El diario interno asocia los SHA y los pendientes al vault y al destino exacto (owner/repo/rama/base); nunca se reproducen sobre otro destino. Se amplía `SyncState.backend` con `github`. El botón **Sincronizar ahora** incorpora cambios remotos y reintenta pendientes; en red caída se sigue editando localmente. Recargar reanuda únicamente una vinculación confirmada y coincidente. Desconectar retira la credencial y conserva archivos e instantánea; si hay pendientes requiere confirmación.

**Transporte y permisos.** `fetch` solo a `https://api.github.com`, sin redirecciones ni caché de respuestas autenticadas. Headers `Authorization: Bearer <token>`, `Accept: application/vnd.github+json` y `X-GitHub-Api-Version: 2022-11-28`. Validar y codificar los segmentos de ruta. **Probar conexión** lee metadatos del repo, resuelve rama vacía con `default_branch`, confirma la rama y prueba la autorización de escritura con el endpoint oficial de merge de la rama **consigo misma** (respuesta esperada: 204, ya incorporada); no crea notas, commits de prueba ni configura un destino. No deducir permisos efectivos de Contents solo de `permissions.push`. Una política de rama protegida puede vetar un cambio real aunque la prueba sin cambios pase; advertirlo. Un repositorio sin ningún commit no tiene rama comprobable: identificarlo explícitamente, solo inicializar su rama predeterminada tras confirmación y no anunciar escritura verificada antes del primer PUT exitoso.

**Formato y límites.** Leer árboles Git de una revisión coherente y blobs UTF-8/Base64; un listado truncado nunca significa «archivo eliminado». Solo `.md` regulares y `hub-config.json` bajo `basePath` (vacío = raíz). Omitir ocultos, enlaces simbólicos, submódulos y adjuntos. Conservar el README de bienvenida del repositorio, salvo que el catálogo lo declare como nota. Si solo existe ese README, sembrar desde la bóveda local al confirmar. Git no versiona directorios vacíos: las carpetas lógicas se materializan al guardar su primera nota. Crear con PUT sin SHA; actualizar y eliminar con PUT/DELETE y el SHA observado, siempre en la rama elegida. No inferir rutas absolutas desde respuestas de GitHub. Notas antes de catálogo; el diario permite recuperar commits parciales.

**Errores y conflictos.** 401: credencial inválida o caducada; 403: permisos, reglas o límite de API; 404: repo/rama inaccesible o inexistente, sin tratarlo como una bóveda vacía; fallo de transporte: sin conexión; 409 o SHA divergente al escribir: conservar ambas versiones y detener esa escritura. Mostrar ruta y acciones «Usar GitHub» / «Conservar local». Confirmar la elección contra una lectura nueva: si el SHA volvió a cambiar, pedir otra decisión. Incorporar cambios solo remotos sin enviar escrituras innecesarias. Un error de credenciales, política o red nunca elimina la copia local ni desencadena un reemplazo a ciegas.

**Credenciales y UI.** En Configuración: usuario/organización, repositorio, rama (`main` editable), carpeta base, PAT fine-grained en campo contraseña con mostrar/ocultar y «Recordar en este navegador» activado inicialmente. Recomendar un único repo y permiso Contents de lectura/escritura. Una vinculación confirmada guarda la configuración en una clave exclusiva de `localStorage` si se recuerda, o exclusivamente en `sessionStorage` si no; al cambiar de modalidad retirar la copia anterior. Web Storage no es un almacén cifrado: no recordar en un dispositivo compartido. El PAT solo se usa como credencial del cliente REST: no forma parte del snapshot, diario, catálogo, Markdown, URL, logs, errores, caché offline ni respaldos. La cápsula identifica GitHub Cloud y distingue conectado, sincronizando, pendiente/sin conexión, error y conflicto. En la primera conexión se muestran destino y recuentos y se ofrece exportar antes de confirmar inicialización o reemplazo.

La configuración confirmada usa la clave `crimson-vault:github:v1` en un único storage. El formulario puede recuperar los campos no secretos de un destino probado (`crimson-vault:github-form:v1`) en el mismo ámbito elegido; esos campos por sí solos nunca activan un transporte. El diario local guarda una huella del destino normalizado, no sus campos en claro, y los SHA confirmados. Al aceptar la eliminación externa del catálogo en un conflicto, se desconecta GitHub conservando la copia local: no se recrea el catálogo sin una nueva confirmación. Restaurar un respaldo no restaura la vinculación ni una credencial. La API puede aplicar reglas en la rama o devolver 429 al escribir; se muestra el error sin cambiar de rama ni forzar una escritura.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F6.1 | Probar rama explícita y autodetección; simular éxito, PAT insuficiente, 401, 403, 404 y repositorio sin commits. | La prueba valida acceso sin cambiar bóveda ni archivos; informa qué se verificó y qué depende de la primera escritura o de reglas de rama. |
| F6.2 | Sembrar un repo con solo README o una base vacía, guardar, actualizar, releer y eliminar Markdown anidado con tildes, eñes, símbolos y emojis. | UTF-8 idéntico, SHA correcto en PUT/DELETE, README y archivos externos intactos, catálogo sin cuerpos duplicados. |
| F6.3 | Intercalar edición local y remota, incluido 409 durante PUT y otro cambio después de mostrar el conflicto; desconectar la red y reintentar. | No hay sobreescritura silenciosa. Se ve el conflicto en la cápsula y el panel; la elección se revalida. La copia local y los pendientes sobreviven a la recarga. |
| F6.4 | Probar recordar/sesión, recarga, cambio de destino, desconexión e importación; inspeccionar payloads y todos los formatos portables con un centinela sintético. | Solo el storage elegido conserva la configuración; ningún contenido/backup contiene el token. Cambiar de backend o restaurar no escribe accidentalmente sobre el anterior. Siguen verdes las pruebas de carpeta/local. |
| F6.5 | Recorrer formulario, prueba de conexión, previsualización/confirmación, guardado de nota, recarga y resolución frente a `page.route('https://api.github.com/**')`. | E2E sin credenciales ni API reales, control del estado visible y contenido remoto simulado. Build, unitarias y E2E completos en verde antes de commit/push; 4317 permanece disponible. |

### Fase 7: explorador avanzado de bóveda

**Contrato portable.** `folderMeta` es un mapa opcional de rutas de directorio relativas a la raíz, con separador `/`; una entrada `{}` representa una carpeta lógica aunque no tenga notas. Ejemplo: `"folderMeta":{"Guiones/YouTube/2026":{"icon":"video","color":"#79C8CE","pinned":true}}`. La raíz es virtual y no se serializa. El icono es un nombre Lucide (fallback a carpeta); el color es un RGB hexadecimal de seis dígitos, no una expresión CSS. `pinnedNoteIds` opcional conserva notas fijadas por UUID. Ambas propiedades viven en el catálogo, en la instantánea local y en el respaldo JSON, no en YAML ni en archivos auxiliares de Obsidian. Los catálogos v1 sin estos campos siguen abriéndose; se infieren los directorios de las rutas y se ofrecen las cuatro carpetas iniciales. No se fabrican notas ni ficheros `.gitkeep`. Bento y modificación reciente son los valores iniciales cuando faltan las nuevas preferencias.

**Árbol y navegación.** En `/boveda`, combinar los prefijos de las rutas Markdown con los de `folderMeta`. Cada rama cuenta todas sus notas descendientes, sin duplicarlas. Expandir, plegar, buscar sin espera y navegar por migas no escriben archivos. Al buscar, conservar los antepasados de una coincidencia, expandirlos temporalmente y restaurar el plegado al limpiar el filtro. Una carpeta encontrada por nombre permite recorrer su rama. Las notas también se encuentran por título, ruta, alias, texto o etiqueta. «Fijados» es un bloque superior plegable con carpetas y notas; sus accesos apuntan a las mismas entidades, no a copias. Las migas, incluida Bóveda, cambian de ámbito; «Nueva nota aquí» y las plantillas respetan la carpeta activa, incluida la raíz.

**Acciones.** El menú de carpeta reúne icono Lucide, acento, fijar/desfijar, crear nota o subcarpeta, renombrar, mover y eliminar. Se admite mover notas y ramas completas por Angular CDK o mediante un control equivalente operable con teclado. Se pueden cambiar la ruta y el nombre de archivo sin cambiar el título o UUID de la nota. Impedir escapes de raíz, segmentos ocultos, reservados o inválidos en Windows, colisiones de archivo/directorio o de nombres por mayúsculas/Unicode y mover una rama dentro de sí misma. Un cambio solo de caja que no pueda distinguirse con seguridad entre sistemas se rechaza sin escribir. Antes de eliminar una rama, confirmar el alcance; quitar solo notas y metadatos administrados y desvincular referencias por ID. No eliminar recursivamente un directorio físico con adjuntos o contenido ajeno.

**Refactorización.** Calcular un único cambio de instantánea contra la revisión vigente. Mantener IDs, propiedades ajenas de YAML, vínculos editoriales y las identidades de carpetas descendientes. Para cada wikilink real, resolver en el contexto anterior y verificar que sigue resolviendo al mismo ID tras el cambio. Si deja de hacerlo, sustituir solo el destino por una ruta inequívoca; conservar alias visible, extensión explícita y texto circundante. Esto incluye referencias relativas que salen de una nota trasladada y menciones en títulos/descripciones de Pipeline. No sustituir texto por coincidencia global: respetar código, enlaces escapados, destinos no resueltos o ambiguos y menciones a homónimos. Los backlinks y el grafo se recalculan a partir de las notas, sin escrituras propias.

**Persistencia y recuperación.** Reutilizar `VaultSyncService` y el transporte activo. Validar todas las colisiones antes de modificar la instantánea. Registrar los cambios de ruta y de contenido en el diario durable; escribir el nuevo `.md` y las referencias modificadas **antes** de eliminar el origen, y `hub-config.json` al final. En GitHub, PUT de creación sin SHA y DELETE con el SHA revisado. Una colisión remota o un 409 se presenta como conflicto, no autoriza sobrescribir el destino. Un fallo parcial no es una transacción de filesystem/Git: conservar el archivo de origen mientras no se haya escrito el destino, mostrar pendientes y reanudar sin duplicar la nota lógica. Los directorios físicos vacíos pueden permanecer; los metadatos gobiernan su presencia lógica.

**Vistas.** Conmutar Bento/Lista conserva el ámbito, búsqueda y filtros. Cada tarjeta muestra título, extracto del texto, etiquetas, duración hablada con la misma regla del editor y etapas de las piezas vinculadas. Orden configurable por última modificación (recientes primero), título o duración hablada, con desempate determinista. Mantener foco visible, botones con nombre accesible, reflujo en móvil y alternativas al puntero para los movimientos.

**Límites de seguridad.** Los wikilinks se refactorizan en la instantánea revisada, no en archivos externos que no forman parte de la bóveda. Si un homónimo impide identificar una nota en la raíz, se puede escribir `[[../Nombre|alias]]` relativo a la nota de origen; nunca se resuelve fuera de la raíz. El diario interno registra las rutas antiguas confirmadas y vuelve a comprobar el destino antes del borrado. No se aplica «Usar remoto» a una sola mitad de un traslado pendiente: revisar el conflicto, conservar explícitamente la versión local o escoger otra ruta. Abandonar un destino que nunca llegó a escribirse no autoriza borrarlo. Un README de bienvenida sigue excluido; un README nuevo en un traslado interrumpido solo se reconoce antes del catálogo si coincide con el SHA confirmado para esa ruta.

| ID | Acción de prueba | Resultado exigido |
| --- | --- | --- |
| F7.1 | Abrir datos v1 sin metadatos, construir varios niveles con notas homónimas y una carpeta vacía, buscar y limpiar el filtro. | Rutas y conteos acumulados correctos; la coincidencia conserva sus antepasados, las ramas ajenas no aparecen y se recupera el plegado anterior. |
| F7.2 | Crear subcarpetas, personalizar icono/color, fijar una carpeta y una nota, cambiar de ámbito por migas y reabrir el catálogo/respaldo. | La identidad, carpetas vacías y fijados sobreviven sin cambios en el formato Markdown; las plantillas y la creación usan el ámbito elegido. |
| F7.3 | Mover/renombrar una nota y una rama con enlaces explícitos, relativos, alias, código y homónimos; intentar rutas inválidas o colisiones. | Se conservan UUID, enlaces resolubles y vínculos por ID; solo cambian destinos necesarios, sin escrituras parciales ante errores de validación. |
| F7.4 | Ejecutar el movimiento en carpeta local y GitHub simulado, interrumpir una escritura y reintentar. | Se observa creación en la nueva ruta antes de borrar la anterior, conservación de archivos ajenos, catálogo coherente y en GitHub SHA correcto y protección frente a conflicto. |
| F7.5 | En Playwright crear y personalizar una subcarpeta anidada, fijar, alternar vistas/orden, mover con CDK y por teclado y seguir el wikilink resultante. | Hay un único ID en destino; UI y llamadas interceptadas a `api.github.com` coinciden en escritorio/móvil. Build, todas las unitarias y todos los E2E verdes antes del commit/push; servidor 4317 activo, sin usar datos de HumusData. |

### Operaciones en lote e inspección

**Marca y compatibilidad.** Humus Inspiration es el nombre de la aplicación. HumusData es únicamente un repositorio de datos. El cambio de marca no cambia el discriminador del respaldo, las claves de Web Storage, las rutas Git ni el esquema v1. Mostrar el nombre actual en lugar del antiguo título predeterminado del Hero es una proyección sin escrituras. Un título personalizado sigue siendo del usuario.

**Selección y lotes.** Bento y Lista comparten selección por UUID. Las casillas permiten selección aditiva; Shift extiende un rango en el orden visible y Ctrl/Cmd permite alternar tarjetas. Nunca aplicar una acción a notas ocultas por un filtro ni a una selección obsoleta. Validar todos los IDs, rutas de destino y colisiones antes de guardar una única instantánea contra la revisión confirmada. Un movimiento compara la disposición original con la disposición final completa, reescribe solo wikilinks resolubles, conserva las cercas y utiliza el diario existente: destinos y referencias antes de borrados, catálogo al final. No es una transacción de varios archivos del proveedor.

Fijar y desfijar modifica `pinnedNoteIds`; las etiquetas por lote son etiquetas de cabecera y no reescriben hashtags del cuerpo. La etapa se deriva de `PipelineItem.noteId`: asignarla mueve todas las piezas vinculadas de cada nota, creando una pieza vinculada si no existe ninguna. Quitarla desvincula esas piezas sin eliminarlas. Se conservan sus IDs, fechas, checklists, inspiración y orden relativo; las posiciones por columna siguen siendo consecutivas.

**Inspector y filtros.** La vista rápida abre la nota sin navegar fuera del explorador. Muestra Markdown renderizado, fecha de modificación, etiquetas, etapas, enlaces salientes y backlinks de otras notas. Seguir una relación en el inspector no crea notas, mueve el árbol, modifica los filtros ni amplía la selección en lote. En móvil se puede abrir y cerrar sin bloquear la selección múltiple. Texto, ámbito de carpeta, etiqueta, fijado, medio, etapa y estado de enlaces se combinan por intersección. Se identifican medios a partir de enlaces e imágenes Markdown y referencias a adjuntos; el código literal no aporta medios ni wikilinks. Una nota huérfana no tiene conexiones resueltas con **otras notas** en ninguna dirección. Un destino ausente es roto; un destino ambiguo o inválido se distingue y no se crea al inspeccionarlo. Los diagnósticos se pueden revisar localmente y no se guardan ni disparan sincronización.

Los enlaces Markdown relativos a `.md` se resuelven desde la carpeta de la nota. Para referencias de aspecto multimedia prevalece una nota existente sobre la extensión del adjunto; el índice no afirma que exista un binario que el catálogo no administra. La inspección no solicita imágenes externas. Restablecer filtros conserva la carpeta; volver a la raíz incluye todas las ramas.

**Teclado y plantillas.** Los atajos de inserción solo actúan en el textarea del editor en Editor/Dividido. `Ctrl/Cmd+Shift+1…5` activa, en orden, tabla, diagrama, tarea, estructura y wikilink. Ignorar composición, AltGr, repeticiones y otros campos o diálogos. Mantener el rango nativo, el guardado existente y el renderizador Mermaid local aislado. La ficha de escena y la guía de entrevista insertan únicamente Markdown; no son reemplazos de nota. Verificar los flujos en ambos viewports, con el proveedor GitHub simulado y sin modificar datos reales.

### Escritura visual y eliminación

**Edición.** La superficie visual y el textarea son dos entradas al mismo borrador, con el mismo UUID, control de revisión y autoguardado. El documento persistido es Markdown v1, no HTML ni el estado de ProseMirror. Nunca serializar una nota por el mero hecho de abrir su vista visual. Conservar los bloques no editados y los separadores originales. El formato de un párrafo modificado puede normalizarse a Markdown equivalente. Los bloques especiales reutilizan la vista saneada y, para Mermaid, su motor local aislado. Editar su fuente requiere aplicar o cancelar; si cambia la nota, no aplicar el borrador de un bloque obsoleto. Una nota formada solo por bloques especiales deja un cursor para añadir texto sin reemplazarlos.

**Registros.** Eliminar notas por UUID (individual o lote revisado) retira fijados y desvincula `PipelineItem.noteId`, conservando las piezas, las carpetas y los adjuntos. Dejar intactos los wikilinks del usuario y publicar el catálogo al final por el transporte habitual. La ficha y las tarjetas de inspiración comparten eliminación; desvincular `inspirationId` sin eliminar las piezas. Renombrar colecciones conserva su ID; eliminarlas retira solo sus membresías. Editar recursos conserva ID y fecha de creación. Eliminar una pieza quita sus tareas y su día del calendario, ajusta las posiciones posteriores de su etapa y no elimina los registros vinculados. Confirmar las eliminaciones de registros antes de guardar. Grafo, calendario y dashboard son proyecciones, no copias que haya que borrar por separado.

## Fase 8: instalación y recepción de enlaces

- **F8.1 · Producción.** Vercel sirve el resultado estático de Angular. Las navegaciones sin extensión, incluidas rutas anidadas y `/share`, reciben la SPA. Los espacios reservados de recursos y las peticiones a archivos no reciben HTML como sustituto de un archivo ausente. Verificar reglas y recargas contra el artefacto de producción; el push no certifica por sí solo el despliegue de Vercel.
- **F8.2 · Instalación.** Publicar un manifiesto del mismo origen con identidad estable, alcance raíz, modo standalone, colores Carmesí e iconos PNG locales de 192 y 512 píxeles, incluida una variante maskable. El índice enlaza el manifiesto y el SW existente precarga esos recursos. No cachear URLs compartidas ni contenido privado como recursos de aplicación.
- **F8.3 · Share Target.** Recibir `title`, `text`, `url` mediante GET en `/share`. Admitir HTTP(S) sin credenciales, también cuando el enlace viene en el texto. No abrir, descargar ni guardar el destino al visitar la ruta. Un clic guarda mediante la persistencia existente: enlace deduplicado en Inspiración o nota Markdown en Inbox. Un parámetro inválido no habilita guardado. Conservar una ficha existente, impedir doble envío y no habilitar módulos ocultos de forma implícita.
- **Aceptación.** Unitarias del parser; Playwright de escritorio/móvil comprueba manifiesto, dimensiones de iconos, rewrite frente a estáticos, relectura de la ruta y ambos destinos de guardado. Build de producción y suites completas antes de publicar la fase.

## Fase 9: imágenes y versiones

- **F9.1 · Captura.** Pegar o soltar un PNG, JPEG o WebP de hasta 8 MiB en el editor guarda sus bytes en IndexedDB, aislados por UUID de bóveda, antes de insertar una imagen Markdown relativa a la carpeta de la nota. El nombre combina una base saneada, UUID y extensión comprobada. Rechazar tipo falso, archivos activos, rutas ajenas y capturas que ya no correspondan a la nota o al borrador. El diálogo de archivo es la alternativa táctil. Un fallo de cuota no debe insertar una referencia vacía.
- **F9.2 · Transporte.** Crear archivos en `assets/` por el proveedor activo, sin añadirlos al índice de notas, sin convertirlos a UTF-8 y sin borrar o sobrescribir un adjunto ajeno. Enviar imágenes locales referenciadas antes del Markdown y del catálogo. Reintentar tras recuperar la conexión; conservar la caché después de recargar. Resolver imágenes administradas a blobs locales y revocar sus URL al salir, sin enviar credenciales a hosts de imágenes. El respaldo JSON v1 mantiene referencias; los binarios se transportan con la carpeta o el repositorio.
- **F9.3 · Historial.** Solo en una conexión GitHub activa, listar commits paginados por rama y ruta actual (incluyendo carpeta base), y leer el archivo de la revisión elegida por su SHA de commit. Comparar por líneas el Markdown portable, distinguiendo líneas iguales, añadidas y eliminadas sin interpretar HTML. Restaurar sobre el mismo UUID y ruta con revisión local y SHA del archivo vigente; nunca adoptar el SHA histórico como base de escritura. Detectar cambios concurrentes, identidades ajenas, red caída e historial vacío. No reescribir la historia Git.
- **Aceptación.** Unitarias de nombre, ruta, bytes y diff, y de peticiones REST sintéticas; navegador con pegado o arrastre, vista previa tras recarga, carpeta temporal y GitHub interceptado con restauración y verificación del SHA. Build y suites completas sin omisiones antes del commit.

## Fase 10: producción para creadores

- **F10.1 · B-Roll.** Cada nota puede tener una secuencia `cv-b-roll` en su frontmatter YAML: tomas con ID estable, texto y estado completado. Añadir, editar, marcar y quitar sin alterar el cuerpo ni metadatos desconocidos. No escribir la clave al abrir; si un documento externo utiliza esa clave con una estructura desconocida, conservarla y deshabilitar su edición estructurada. Sin migración, sin índice paralelo en el catálogo.
- **F10.2 · Teleprompter flotante.** Un gesto explícito solicita Document Picture-in-Picture. Si no está disponible o se rechaza, intentar una ventana emergente; si también falla, usar el teleprompter modal existente. Reproducir/pausar, velocidad, tamaño y espejo en la ventana flotante. Presentar texto sin cargar servicios externos; cerrar cancela la animación y libera la ventana al salir del editor.
- **F10.3 · Constancia.** Mostrar exactamente 84 días civiles locales, incluido hoy. Agregar una actividad por última modificación de cada nota, por fin real de cada intervalo de concentración y por pieza actualmente publicada. Conservar opcionalmente las fechas nuevas de finalización y publicación. No inventar fechas para IDs antiguos de Pomodoro; para piezas antiguas sin fecha de publicación usar la última modificación como aproximación. Detalle por día accesible con puntero, toque y teclado; cambiar de zona horaria no desplaza fechas civiles por parseo UTC accidental.
- **F10.4 · Derivación.** Un clic genera en Idea tres Shorts/Reels y un Hilo de X, sin fecha y vinculados por UUID a la nota origen. Añadir al final de la columna sin modificar otras piezas, con títulos y briefs editables. Una clave opcional por formato permite repetir la acción sin duplicar derivados vinculados, incluso tras renombrar o calendarizar. Guardar en una sola revisión y conservar el esquema v1 para datos existentes.
- **Aceptación.** Unitarias de frontmatter, fechas civiles y deduplicación, generación y ciclo de ventanas. E2E en ambos viewports: toma persistida tras recarga, variantes visibles en el tablero y calendario, inspección de la actividad y teleprompter con fallback. Mantener el servidor 4317 y publicar solo tras build y ambas suites completas en verde.

## Guardado explícito y preferencias del navegador

**Confirmación y avisos.** Antes de ejecutar un comando explícito que modifique datos, cambie una preferencia persistente o utilice un proveedor, archivo, portapapeles o dispositivo, mostrar un modal de Humus con la acción, su alcance y opciones para confirmar o cancelar. Las eliminaciones identifican el elemento o la selección y sus consecuencias. Una revisión de cambios que ya se confirma en un modal no pide una segunda confirmación. Cancelar o pulsar Escape no ejecuta la acción; confirmar una vez no permite envíos duplicados. Conservar el gesto del usuario cuando lo requiera el navegador. Navegar, inspeccionar, escribir, filtrar, cancelar y el autoguardado no generan comprobaciones. No utilizar `window.alert`, `window.confirm` ni `window.prompt`. Los mensajes informativos puntuales se muestran como toasts accesibles y descartables, sin tomar el foco; la validación de campos, el progreso y el estado persistente del destino siguen siendo distinguibles.

**Progreso de acciones.** Las acciones explícitas de crear, editar, guardar, eliminar, mover, copiar, importar, exportar o sincronizar comparten un solo indicador centrado en el viewport, también sobre diálogos y en móvil. Mostrar el nombre de la operación durante el trabajo real, con fondo semitransparente, anuncio accesible y alternativa sin animación. No retrasar el trabajo, cambiar el foco ni perder una edición en curso. Una acción repetida no debe enviar dos veces la misma operación; si se solapan operaciones independientes, mantener el indicador hasta que termine la última, incluso ante error. El autoguardado, la conciliación automática, teclear y navegar por filtros locales no cubren la pantalla.

- **Guardar nota** es un comando distinto del autoguardado: anuncia progreso, impide envíos duplicados y vuelve a la carpeta de la nota solo tras confirmar el guardado en el destino activo. El autoguardado nunca navega. Conservar el editor y distinguir copia local pendiente, conflicto, error de validación o fallo de escritura; no anunciar sincronización remota por el mero hecho de tener copia local. No alterar cuerpo Markdown, YAML ajeno, UUID ni rutas.
- **Opacidad del cristal:** previsualizar durante el gesto y persistir al confirmarlo, sin publicar cada posición intermedia en el proveedor. Panel, cápsula y superficies de cristal deben reflejar la preferencia al renderizar, también tras recarga y en rutas internas. Conservar contraste, movimiento reducido y el rango portable v1 (2–12 %).
- **Recordar destino:** conservar en este navegador la configuración confirmada. GitHub mantiene las credenciales solo en el ámbito elegido por el usuario; los campos no secretos pueden recuperarse sin copiar un token de sesión al almacenamiento persistente. Una carpeta recordada requiere un handle autorizado, permiso vigente y catálogo de la bóveda correcta. No pedir permisos al cargar, no escribir en otro destino y olvidar la asociación al desconectar o restaurar un respaldo. No incluir handles, credenciales ni preferencias de conexión en Markdown o exportaciones.