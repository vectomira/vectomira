// Caratteri dell'editor: quali famiglie ci sono, quali nomi comuni sostituiscono, e la configurazione di Fontconfig che ne
// segue. Li scarica lingua.js; i file li prepara caratteri.sh. Va caricato dopo gtk-shell.js e prima di lingua.js.
//
//  - Nel programma ci sono solo DejaVu Sans (chiaro e nero) e DejaVu Sans Mono: bastano all'interfaccia e all'avvio.
//  - Ogni altra famiglia arriva dopo: subito, se un testo che entra la nomina; altrimenti in sottofondo, a finestra aperta.
//  - La sostituzione vale solo sullo schermo: un documento salvato tiene il nome che aveva ("Georgia").
//
// Un nome che non compare qui (Arial, Helvetica, Verdana, uno inventato) diventa sans-serif, cioe' DejaVu Sans.
(() => {
  'use strict';
  const FAMILIES = {
    serif: {
      family: 'Noto Serif', generic: 'serif',
      files: ['NotoSerif-Regular.ttf', 'NotoSerif-Italic.ttf', 'NotoSerif-Bold.ttf', 'NotoSerif-BoldItalic.ttf'],
      names: ['Times New Roman', 'Times', 'Georgia', 'Cambria', 'Constantia', 'Garamond', 'EB Garamond', 'Adobe Garamond Pro', 'Cormorant Garamond',
        'Palatino', 'Palatino Linotype', 'Book Antiqua', 'Bookman Old Style', 'Baskerville', 'Libre Baskerville', 'Didot', 'Bodoni MT', 'Bodoni 72',
        'Century', 'Century Schoolbook', 'Charter', 'Cochin', 'Hoefler Text', 'Perpetua', 'Rockwell', 'Minion Pro', 'Liberation Serif', 'DejaVu Serif',
        'Bitstream Vera Serif', 'Nimbus Roman', 'FreeSerif', 'Tinos', 'Merriweather', 'Playfair Display', 'PT Serif', 'Lora', 'Crimson Text',
        'Crimson Pro', 'Source Serif Pro', 'Source Serif 4', 'Roboto Serif', 'Roboto Slab', 'IBM Plex Serif', 'ui-serif'],
    },
    mono: {
      family: 'Noto Sans Mono', generic: 'monospace',
      files: ['NotoSansMono-Regular.ttf', 'NotoSansMono-Bold.ttf'],
      names: ['Courier New', 'Courier', 'Courier Prime', 'Consolas', 'Menlo', 'Monaco', 'SF Mono', 'Lucida Console', 'Lucida Sans Typewriter', 'Andale Mono',
        'Cascadia Code', 'Cascadia Mono', 'Liberation Mono', 'Bitstream Vera Sans Mono', 'Nimbus Mono PS', 'FreeMono', 'Cousine', 'Fira Code', 'Fira Mono',
        'JetBrains Mono', 'Source Code Pro', 'Roboto Mono', 'Ubuntu Mono', 'IBM Plex Mono', 'Space Mono', 'Inconsolata', 'ui-monospace'],
    },
    script: {
      family: 'Great Vibes', generic: 'cursive', files: ['GreatVibes-Regular.ttf'],
      names: ['Brush Script MT', 'Brush Script', 'Snell Roundhand', 'Zapfino', 'Apple Chancery', 'Monotype Corsiva', 'Lucida Calligraphy', 'Lucida Handwriting',
        'Segoe Script', 'Edwardian Script ITC', 'Palace Script MT', 'Vladimir Script', 'Dancing Script', 'Allura', 'Alex Brush', 'Parisienne', 'Pacifico'],
    },
    display: {
      family: 'Anton', generic: 'fantasy', files: ['Anton-Regular.ttf'],
      names: ['Impact', 'Haettenschweiler', 'League Gothic', 'Bebas Neue', 'Oswald'],
    },
    // Cinese. Il primo file ha i caratteri comuni; "all" li ha tutti, con un altro nome di famiglia (vedi cjk.sh)
    sansSC: {
      family: 'Noto Sans SC', files: ['cjk.otf'], all: 'cjk-tutti.otf', chinese: true,
      names: ['SimHei', '黑体', 'Microsoft YaHei', 'Microsoft YaHei UI', '微软雅黑', 'PingFang SC', 'PingFang TC', 'PingFang HK', '苹方', '苹方-简', 'Heiti SC', 'Heiti TC',
        '黑体-简', 'STHeiti', '华文黑体', 'STXihei', '华文细黑', 'Hiragino Sans GB', '冬青黑体简体中文', 'DengXian', '等线', 'YouYuan', '幼圆', 'Microsoft JhengHei',
        '微軟正黑體', 'WenQuanYi Micro Hei', 'WenQuanYi Zen Hei', '文泉驿微米黑', 'Source Han Sans SC', 'Source Han Sans CN', '思源黑体', 'Noto Sans CJK SC'],
    },
    serifSC: {
      family: 'Noto Serif SC', files: ['noto-serif-sc.otf'], all: 'noto-serif-sc-full.otf', chinese: true,
      names: ['SimSun', '宋体', 'NSimSun', '新宋体', 'SimSun-ExtB', 'Songti SC', 'Songti TC', '宋体-简', 'STSong', '华文宋体', 'STZhongsong', '华文中宋', 'FangSong', '仿宋',
        'FangSong_GB2312', 'STFangsong', '华文仿宋', 'KaiTi', '楷体', 'KaiTi_GB2312', 'STKaiti', '华文楷体', 'Kaiti SC', '楷体-简', 'MingLiU', 'PMingLiU', '細明體', '新細明體',
        'Source Han Serif SC', 'Source Han Serif CN', '思源宋体', 'Noto Serif CJK SC'],
    },
  };
  const SC = (key) => [FAMILIES[key].family, `${FAMILIES[key].family} Full`];
  // Ordine di ogni famiglia generica: prima il latino, poi il cinese dello stesso stile
  const GENERIC = {
    'sans-serif': ['DejaVu Sans', ...SC('sansSC'), ...SC('serifSC')],
    serif: [FAMILIES.serif.family, ...SC('serifSC'), ...SC('sansSC'), 'DejaVu Sans'],
    monospace: [FAMILIES.mono.family, 'DejaVu Sans Mono', ...SC('sansSC'), ...SC('serifSC')],
    cursive: [FAMILIES.script.family, ...SC('serifSC'), ...SC('sansSC'), 'DejaVu Sans'],
    fantasy: [FAMILIES.display.family, 'DejaVu Sans', ...SC('sansSC'), ...SC('serifSC')],
  };

  const family = (name) => `<family>${name}</family>`;
  const alias = (name, how, list) => `<alias binding="same">${family(name)}<${how}>${list.map(family).join('')}</${how}></alias>`;
  const other = Object.keys(GENERIC).map((g) => `<test qual="all" name="family" compare="not_eq"><string>${g}</string></test>`).join('');
  /** Al posto di demo/fonts/fonts.conf, che sta nel wasm. L'ordine conta: nomi, poi famiglie, poi generiche. */
  const config = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
<dir>/usr/share/fonts</dir><cachedir>/tmp/fontconfig</cachedir>
${['sans', 'system-ui', 'ui-sans-serif'].map((n) => alias(n, 'accept', ['sans-serif'])).join('\n')}
${alias('mono', 'accept', ['monospace'])}
${Object.values(FAMILIES).flatMap((f) => f.names.map((n) => alias(n, 'accept', f.chinese ? [f.family, `${f.family} Full`] : [f.family]))).join('\n')}
${Object.values(FAMILIES).filter((f) => f.generic).map((f) => alias(f.family, 'default', [f.generic])).join('\n')}
${alias('DejaVu Sans Mono', 'default', ['monospace'])}
${alias(FAMILIES.serifSC.family, 'default', ['serif'])}
<match target="pattern">${other}<edit name="family" mode="append_last"><string>sans-serif</string></edit></match>
${Object.entries(GENERIC).map(([name, list]) => alias(name, 'prefer', list)).join('\n')}
<config><rescan><int>0</int></rescan></config>
</fontconfig>
`;

  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tests = Object.entries(FAMILIES).map(([key, f]) => [key,
    new RegExp(`(?<![\\w-])(?:${[f.family, ...(f.generic ? [f.generic] : []), ...f.names].map(escape).join('|')})(?![\\w-])`, 'i')]);
  /** Famiglie nominate dove un testo parla di caratteri: font-family, font, -inkscape-font-specification. */
  function named(text) {
    const places = new Set();
    for (const [m] of text.replace(/&(?:quot|apos);/g, "'").matchAll(/font[^;}>]{1,300}/gi)) places.add(m);
    const all = [...places].join('\n');
    return new Set(tests.filter(([, test]) => test.test(all)).map(([key]) => key));
  }

  globalThis.inkscapeFonts = { FAMILIES, config, named };
})();
