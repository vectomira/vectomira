#!/usr/bin/env bash
# FriBidi 1.0.16 (LGPL-2.1+), nessuna patch.
source "$(dirname "$0")/../lib.sh"
fetch fribidi \
  https://github.com/fribidi/fribidi/releases/download/v1.0.16/fribidi-1.0.16.tar.xz \
  1b1cde5b235d40479e91be2f0e88a309e3214c8ab470ec8a2744d82a5a9ea05c
meson_build fribidi -Ddocs=false -Dtests=false -Dbin=false
