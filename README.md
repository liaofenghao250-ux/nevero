# Nevero PWA

Lector personal de PDF y EPUB. Funciona en Honor, iPhone, iPad y PC; se instala desde el navegador y guarda la biblioteca en IndexedDB del dispositivo.

## URL

https://liaofenghao250-ux.github.io/nevero/

## Desarrollo

```bash
npm install
npm run dev
npm run typecheck
```

## Producción (GitHub Pages)

```bash
npm run build:pages
touch dist/.nojekyll
cd dist
git init
git checkout -b gh-pages
git add -A
git commit -m "deploy"
git remote add origin https://github.com/liaofenghao250-ux/nevero.git
git push -f origin gh-pages
```

Cada `vite build` vacía `dist/` (incluido su `.git`), así que `dist/` se reinicializa como repositorio `gh-pages` en cada despliegue. El código fuente está en `master`.

## Funciones

- Biblioteca con IndexedDB: portadas, título y autor extraídos del archivo, búsqueda por título o autor, filtros, favoritos, En cola/Leído y progreso.
- Importación con detección de duplicados (SHA-256), validación de PDF/EPUB dañados o con DRM y aviso de resultado.
- Lector PDF con PDF.js: ajuste inteligente con recorte de márgenes, zoom 100–300 % centrado, índice, búsqueda con resaltado, modo oscuro y navegación por teclado.
- Lector EPUB con epub.js: paginado, temas Papel/Sepia/Oscuro, tamaño de texto, índice, búsqueda con salto y resaltado, zonas de toque para pasar página y progreso por porcentaje.
- PWA instalable y offline (incluido el worker de PDF.js), con actualización automática del service worker.
- El botón Atrás de Android vuelve del lector a la biblioteca.

## Pendiente

Backup/exportación real de la biblioteca (el APK wrapper necesita soporte de descargas), TTS/audio con pantalla apagada, anotaciones y subrayados exportables a Obsidian, scroll vertical continuo en PDF y modo columna única.
