# Nevero PWA

Lector personal de PDF y EPUB. Funciona en Honor, iPhone, iPad y PC; se instala desde el navegador y guarda la biblioteca en IndexedDB del dispositivo.

## URL

https://liaofenghao250-ux.github.io/nevero/

## Desarrollo

```bash
npm install
npm run dev
```

## Producción (GitHub Pages)

```bash
VITE_BASE=/nevero/ npm run build
touch dist/.nojekyll
cd dist
git init
git checkout -b gh-pages
git add .
git commit -m "deploy"
git remote add origin https://github.com/liaofenghao250-ux/nevero.git
git push -f origin gh-pages
```

La rama `gh-pages` se publica en la URL de arriba. El código fuente está en `master`.

## Estado

- Biblioteca con IndexedDB.
- Importar PDF/EPUB.
- Lector PDF con PDF.js y lector EPUB con epub.js.
- Filtros, favoritos, En cola/Leído y progreso guardado.
- PWA instalable con manifest y service worker.

## Siguiente

Modo oscuro del lector, búsqueda dentro del libro, anotaciones, TTS/audio y backup.
