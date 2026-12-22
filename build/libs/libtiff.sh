#!/usr/bin/env bash
# libtiff 4.7.2 (licenza libtiff), nessuna patch. Codec esterni: solo zlib e JPEG.
source "$(dirname "$0")/../lib.sh"
fetch libtiff \
  https://download.osgeo.org/libtiff/tiff-4.7.2.tar.xz \
  4996f0c4f93094719b1ca5c6279b20e588773ba8a247533e486416fb662ddb88
cmake_build libtiff -Dtiff-static=ON -Dtiff-tools=OFF -Dtiff-tests=OFF -Dtiff-contrib=OFF \
  -Dtiff-docs=OFF -Dtiff-cxx=OFF -Dtiff-opengl=OFF \
  -Dzlib=ON -Djpeg=ON -Djpeg12=OFF -Dlibdeflate=OFF -Djbig=OFF -Dlerc=OFF -Dlzma=OFF \
  -Dwebp=OFF -Dzstd=OFF \
  -DZLIB_INCLUDE_DIR="$PREFIX/include" -DZLIB_LIBRARY="$PREFIX/lib/libz.a" \
  -DJPEG_INCLUDE_DIR="$PREFIX/include" -DJPEG_LIBRARY="$PREFIX/lib/libjpeg.a"
