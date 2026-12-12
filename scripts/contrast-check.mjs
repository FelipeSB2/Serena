/*
 * Verifica contraste WCAG 2.1 (AA) da paleta Serena proposta no plano de
 * experiência visual (azul profundo, sálvia, lavanda, pêssego, off-white).
 * Uso: node scripts/contrast-check.mjs
 */

function luminance(hex) {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

const CASES = [
  // [descrição, fg, bg, mínimo]
  ['primária sobre surface (texto/links)', '#1E3A5F', '#FAF8F2', 4.5],
  ['primária sobre card branco', '#1E3A5F', '#FFFFFF', 4.5],
  ['branco sobre primária (botões/sidebar)', '#FFFFFF', '#1E3A5F', 4.5],
  ['branco sobre primária-hover', '#FFFFFF', '#2A4C77', 4.5],
  ['ink sobre surface (corpo)', '#1E2A3D', '#FAF8F2', 4.5],
  ['ink sobre card', '#1E2A3D', '#FFFFFF', 4.5],
  ['ink sobre cream (pêssego claro)', '#1E2A3D', '#F9E7D7', 4.5],
  ['ink-muted sobre surface (secundário)', '#5C6B82', '#FAF8F2', 4.5],
  ['ink-muted sobre card', '#5C6B82', '#FFFFFF', 4.5],
  ['ink sobre sage-soft (blocos claros)', '#1E2A3D', '#DCE7D6', 4.5],
  ['ink sobre lavender-soft', '#1E2A3D', '#E7E0F4', 4.5],
  ['ink sobre peach-soft', '#1E2A3D', '#F9E4D4', 4.5],
  ['branco sobre gradiente ocean (ponto médio #27536E)', '#FFFFFF', '#27536E', 4.5],
  ['branco sobre deepblue (vidro escuro)', '#FAF8F2', '#16283F', 4.5],
  ['ink sobre glass (branco 62% sobre surface ≈ #FCFBF7)', '#1E2A3D', '#FCFBF7', 4.5],
  ['sage-deep decorativo grande sobre branco', '#5F7D68', '#FFFFFF', 3.0],
  ['primary-soft accent de marca sobre branco', '#44688F', '#FFFFFF', 3.0],
  ['alert sobre branco', '#B3502F', '#FFFFFF', 4.5],
  ['gold sobre branco', '#9A6A1F', '#FFFFFF', 4.5],
  ['success sobre branco', '#1F7A50', '#FFFFFF', 4.5],
];

let failures = 0;
for (const [label, fg, bg, min] of CASES) {
  const ratio = contrast(fg, bg);
  const ok = ratio >= min;
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${ratio.toFixed(2)}:1 (mín ${min})  ${label}  ${fg} em ${bg}`,
  );
}
console.log(failures === 0 ? '\nTodos os casos aprovados.' : `\n${failures} caso(s) reprovados.`);
process.exit(failures === 0 ? 0 : 1);
