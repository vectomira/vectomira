#!/usr/bin/env bash
# Boost 1.90.0 (BSL-1.0), solo header, senza b2. Una patch nostra (Boost.Interval).
# Inkscape 1.5 alpha e lib2geom non hanno bisogno di componenti compilati: regex e system sono
# solo-header da tempo; stacktrace lo diventa con BOOST_STACKTRACE_USE_NOOP (o ..._BASIC).
# Boost non fornisce una configurazione CMake fuori da b2: la scriviamo qui, cosi'
# find_package(Boost CONFIG) trova Boost::headers. Un componente compilato risulta "non trovato".
source "$(dirname "$0")/../lib.sh"
ver=1.90.0
u=boost_${ver//./_}
url=https://archives.boost.io/release/$ver/source/$u.tar.bz2
sha=49551aff3b22cbc5c5a9ed3dbc92f0e23ea50a0f7325b0d198b705e8ee3fc305
file="$DL/$u.tar.bz2"
inc="$PREFIX_FS/include/boost"

[ -f "$file" ] || { curl -fsSL --retry 3 -o "$file.part" "$url"; mv "$file.part" "$file"; }
echo "$sha  $file" | sha256sum -c -

# Dall'archivio si estraggono solo gli header (il resto sono 700 MB di sorgenti e documentazione).
# Il segnaposto (versione e patch) si scrive alla fine: se manca o e' diverso si riparte da capo.
stamp="$ver $(cat "$SPIKE_ROOT"/build/patches/boost/*.patch | sha256sum | cut -c1-16)"
if [ "$(cat "$inc/.spike-versione" 2>/dev/null)" != "$stamp" ]; then
  tmp="$PREFIX_FS/include/.boost.tmp"
  rm -rf "$inc" "$tmp"; mkdir -p "$tmp"
  tar --force-local -xf "$file" -C "$tmp" --strip-components=1 "$u/boost"
  for p in "$SPIKE_ROOT"/build/patches/boost/*.patch; do
    echo "patch: $p"; patch -d "$tmp" -p1 < "$p"
  done
  mv "$tmp/boost" "$inc"; rmdir "$tmp"
  echo "$stamp" > "$inc/.spike-versione"
fi

cfg="$PREFIX_FS/lib/cmake/Boost-$ver"
mkdir -p "$cfg"
cat > "$cfg/BoostConfig.cmake" <<'CM'
# Scritto da build/libs/boost.sh: Boost solo header per il sysroot wasm.
get_filename_component(_boost_root "${CMAKE_CURRENT_LIST_DIR}/../../.." ABSOLUTE)
set(Boost_INCLUDE_DIRS "${_boost_root}/include")
set(Boost_INCLUDE_DIR "${Boost_INCLUDE_DIRS}")
set(Boost_LIBRARIES "")
if(NOT TARGET Boost::headers)
  add_library(Boost::headers INTERFACE IMPORTED)
  set_target_properties(Boost::headers PROPERTIES INTERFACE_INCLUDE_DIRECTORIES "${Boost_INCLUDE_DIRS}")
endif()
if(NOT TARGET Boost::boost)
  add_library(Boost::boost INTERFACE IMPORTED)
  set_target_properties(Boost::boost PROPERTIES INTERFACE_LINK_LIBRARIES Boost::headers)
endif()
set(Boost_FOUND TRUE)
foreach(_c IN LISTS Boost_FIND_COMPONENTS)
  if(_c STREQUAL "headers")
    set(Boost_${_c}_FOUND TRUE)
  else()
    set(Boost_${_c}_FOUND FALSE)
    if(Boost_FIND_REQUIRED_${_c})
      set(Boost_FOUND FALSE)
      set(Boost_NOT_FOUND_MESSAGE "componente compilato assente dal sysroot wasm: ${_c}")
    endif()
  endif()
endforeach()
CM
cat > "$cfg/BoostConfigVersion.cmake" <<CM
set(PACKAGE_VERSION "$ver")
if(PACKAGE_FIND_VERSION VERSION_GREATER PACKAGE_VERSION)
  set(PACKAGE_VERSION_COMPATIBLE FALSE)
else()
  set(PACKAGE_VERSION_COMPATIBLE TRUE)
  if(PACKAGE_FIND_VERSION VERSION_EQUAL PACKAGE_VERSION)
    set(PACKAGE_VERSION_EXACT TRUE)
  endif()
endif()
CM
echo "Boost $ver: $(find "$inc" -name '*.?pp' | wc -l) header, $(du -sh "$inc" | cut -f1)"
