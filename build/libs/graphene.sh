#!/usr/bin/env bash
# Graphene 1.10.8 (MIT) con i tipi GObject, solo codice scalare.
# gcc_vector non e' utilizzabile: Graphene lo rifiuta con puntatori a 32 bit.
# Patch nostra: niente thread su Emscripten.
source "$(dirname "$0")/../lib.sh"
fetch graphene \
  https://download.gnome.org/sources/graphene/1.10/graphene-1.10.8.tar.xz \
  a37bb0e78a419dcbeaa9c7027bcff52f5ec2367c25ec859da31dfde2928f279a
meson_build graphene \
  -Dgobject_types=true -Dintrospection=disabled -Dgtk_doc=false \
  -Dsse2=false -Darm_neon=false -Dgcc_vector=false \
  -Dtests=false -Dinstalled_tests=false
