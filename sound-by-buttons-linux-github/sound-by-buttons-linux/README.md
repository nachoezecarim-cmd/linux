# Sound By Buttons — Linux

Esta carpeta contiene la versión Linux de Sound By Buttons basada en Electron.

## Formatos generados

- **AppImage**: versión portable.
- **DEB**: paquete instalable para Debian, Ubuntu y distribuciones compatibles.

## Compilar en Linux

Se requiere Node.js 22 o superior y npm.

```bash
npm ci
npm run build:linux
```

Los instaladores se generan en `dist/`.

## GitHub Actions

El workflow `.github/workflows/build-linux.yml` compila ambos formatos en GitHub Actions.
Subí el contenido de esta carpeta a la raíz del repositorio (o copiá sus archivos y carpetas
a la raíz del repositorio existente). Luego ejecutá el workflow desde la pestaña Actions.

## Archivos de proyecto

- `index.html`: interfaz de Sound By Buttons.
- `main.js`: proceso principal de Electron, adaptado para elegir el icono en Linux.
- `preload.js`: puente seguro entre Electron y la interfaz.
- `build/icon.png`: icono de la aplicación.
- `build/archivo-sbb.png`: icono asociado a los proyectos `.sbb`.

> Nota: el icono `.ico` que compartiste corresponde al tipo de archivo `.sbb`; se reutilizó
> como imagen PNG para Linux. Si tenés un logo independiente de la aplicación, se puede
> incorporar luego como icono principal.
