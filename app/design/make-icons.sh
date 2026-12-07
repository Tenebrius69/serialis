#!/bin/sh
# Régénère les icônes PNG de la PWA depuis les SVG de ce dossier (nécessite rsvg-convert).
cd "$(dirname "$0")" || exit 1
rsvg-convert -w 192 -h 192 icon-any.svg      -o ../public/icons/icon-192.png
rsvg-convert -w 512 -h 512 icon-any.svg      -o ../public/icons/icon-512.png
rsvg-convert -w 512 -h 512 icon-maskable.svg -o ../public/icons/icon-maskable-512.png
rsvg-convert -w 180 -h 180 icon-apple.svg    -o ../public/icons/apple-touch-icon.png
