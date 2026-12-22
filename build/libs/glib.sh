#!/usr/bin/env bash
# GLib 2.88.1 (LGPL-2.1+): glib, gobject, gio, gmodule, gthread.
# Patch in build/patches/glib/, descritte in docs/patch-note/glib.md.
# Richiede zlib, libffi e pcre2 nel sysroot.
# L'archivio contiene link simbolici a file non ancora estratti (COPYING): in MSYS2 tar
# fallirebbe nel copiarli, cosi' invece crea link interni a MSYS.
export MSYS="${MSYS:+$MSYS }winsymlinks:sys"
source "$(dirname "$0")/../lib.sh"
fetch glib \
  https://download.gnome.org/sources/glib/2.88/glib-2.88.1.tar.xz \
  51ab804c56f6eab3e5045c774d1290ac5e4c923d4f9a3d8e33123bee45c1840e
meson_build glib \
  -Dtests=false -Dinstalled_tests=false -Dintrospection=disabled \
  -Dnls=disabled -Dselinux=disabled -Dxattr=false -Dlibmount=disabled -Dlibelf=disabled \
  -Dman-pages=disabled -Ddocumentation=false -Ddtrace=disabled -Dsystemtap=disabled \
  -Dsysprof=disabled -Dglib_debug=disabled -Dbsymbolic_functions=false
