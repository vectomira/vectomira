# Build

## Prerequisiti (una volta sola)

Windows senza amministratore:

1. MSYS2 estratto in `%USERPROFILE%\spike-tools\msys64` (archivio autoestraente `msys2-base-x86_64-latest.sfx.exe` da <https://github.com/msys2/msys2-installer/releases>), poi in una shell UCRT64:
   `pacman -S --needed base-devel git patch diffutils gperf mingw-w64-ucrt-x86_64-{meson,ninja,pkgconf,cmake,glib2,gcc,brotli}`
2. emsdk in `%USERPROFILE%\spike-tools\emsdk`: `git clone https://github.com/emscripten-core/emsdk`, poi `emsdk install 7.0.5` ed `emsdk activate 7.0.5`.
3. Node 24 e Playwright per i test: `cd tests && npm ci && npx playwright install chromium`.

Linux: gli stessi pacchetti dalla distribuzione ed emsdk in `~/spike-tools/emsdk`. Non provato.

## Un comando per compilare

Da PowerShell:

```
$env:MSYSTEM='UCRT64'; $env:CHERE_INVOKING='1'
& "$env:USERPROFILE\spike-tools\msys64\usr\bin\bash.exe" -lc "bash build/tutto.sh"
```

## Un comando per servire

```
node demo/serve.mjs
```

## Dove finiscono le cose

Fuori da git, in `%USERPROFILE%\spike-tools\w\`: `dl\` archivi, `src\` sorgenti con le patch applicate, `build\` cartelle di build, `prefix\` sysroot wasm. Le versioni sono fissate in `env.sh` e in ciascun `libs/*.sh`, con sha256 di ogni archivio.
