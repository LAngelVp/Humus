# Crimson Vault

Dashboard personal de creación. La **Fase 1** implementa el shell Angular, la cápsula de navegación, los temas Carmesí/Violeta, los ajustes de cristal y movimiento y las cinco secciones configurables. El acuerdo funcional y los criterios F1.1 a F1.4 están en [SPEC.md](SPEC.md).

## Desarrollo local

Angular 21 LTS con TypeScript estricto, Tailwind CSS 4, Lenis y Angular CDK. Usar Node 24.22.1 (también indicado en `.nvmrc`) y npm 12.2.3. Desde la raíz:

```sh
npm ci
npm start
```

El CLI imprime la URL local, normalmente `http://localhost:4200/`. Las fuentes, los iconos y las láminas son recursos locales; el dashboard no necesita servicios externos de contenido.

## Verificación

```sh
npm run test:unit
npm run build
npx playwright install chromium
npm run test:e2e
```

Vitest comprueba la lógica y los servicios. Playwright prueba Chromium de escritorio (1440×900) y móvil emulado (360×800). Por defecto arranca un servidor temporal en loopback:4318 sobre `dist/crimson-vault/browser/`; ejecuta el build antes de los E2E. Esto no reinicia ni comparte el servidor de desarrollo de 4317. `CV_TEST_URL` permite usar un servidor ya iniciado y `PW_CHROMIUM_EXECUTABLE` un Chromium ya provisionado. Las capturas se escriben en `test-results/`; no se versionan.

## Persistencia

Configuración → Carpeta y respaldo permite trabajar solo en el navegador, vincular una carpeta local o exportar/importar la bóveda completa. Las preferencias sobreviven a la recarga. Una carpeta de OneDrive o iCloud funciona si su cliente la expone como directorio local. «Guardado en carpeta» no confirma replicación en la nube.

La previsualización no escribe. Confirma la carpeta o el respaldo tras revisar los recuentos. Al restaurar JSON se desvincula la carpeta previa sin modificarla. Tras recargar, vuelve a elegir la carpeta para conciliar archivos pendientes; el handle y el permiso no se guardan. Ante un conflicto, exporta la versión local antes de elegir. Los respaldos y los archivos Markdown son legibles en texto claro.

Las láminas PNG originales se pueden regenerar con `node tools/render-prints.mjs`; no hace falta hacerlo para arrancar ni compilar.