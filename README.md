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

Vitest comprueba estado, temas, ciclo de Lenis y proyección del dashboard. Playwright prueba Chromium de escritorio (1440×900) y móvil emulado (360×800): anclas, foco, opacidad, presets, espacio vacío, movimiento del sistema y arrastre con ratón o toque. El runner levanta el servidor en el puerto 4317 o reutiliza el local en desarrollo. `CV_TEST_URL` permite usar un servidor ya iniciado y `PW_CHROMIUM_EXECUTABLE` un Chromium ya provisionado. Las capturas se escriben en `test-results/`; no se versionan. El build de producción está en `dist/crimson-vault/browser/`.

## Persistencia

Configuración → Carpeta y respaldo permite trabajar solo en el navegador, vincular una carpeta local o exportar/importar la bóveda completa. Las preferencias sobreviven a la recarga. Una carpeta de OneDrive o iCloud funciona si su cliente la expone como directorio local. «Guardado en carpeta» no confirma replicación en la nube.

La previsualización no escribe. Confirma la carpeta o el respaldo tras revisar los recuentos. Al restaurar JSON se desvincula la carpeta previa sin modificarla. Tras recargar, vuelve a elegir la carpeta para conciliar archivos pendientes; el handle y el permiso no se guardan. Ante un conflicto, exporta la versión local antes de elegir. Los respaldos y los archivos Markdown son legibles en texto claro.

Las láminas PNG originales se pueden regenerar con `node tools/render-prints.mjs`; no hace falta hacerlo para arrancar ni compilar.