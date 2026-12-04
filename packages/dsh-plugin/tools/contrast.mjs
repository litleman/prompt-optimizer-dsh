const pairs = [
  ["light label-primary/base", "#1f2328", "#ffffff"],
  ["light label-secondary/layer1", "#57606a", "#f7f8f9"],
  ["light label-tertiary/layer1", "#6e7781", "#f7f8f9"],
  ["light accent/base", "#0f766e", "#ffffff"],
  ["light accent/layer1", "#0f766e", "#f7f8f9"],
  ["light brand/layer1", "#4f46e5", "#f7f8f9"],
  ["light warm/layer1", "#a2561a", "#f7f8f9"],
  ["dark label-primary/base", "#e9eaec", "#17181a"],
  ["dark label-secondary/layer1", "#b9bcc2", "#1e2023"],
  ["dark label-tertiary/layer1", "#8b9097", "#1e2023"],
  ["dark accent/layer1", "#5eead4", "#1e2023"],
  ["dark brand/layer1", "#a5b4fc", "#1e2023"],
  ["dark warm/layer1", "#f0b27a", "#1e2023"],
];
const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
for (const [name, fg, bg] of pairs) {
  const a = lum(fg), b = lum(bg);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  console.log(name.padEnd(30), ratio.toFixed(2) + ":1", ratio >= 4.5 ? "ok" : ratio >= 3 ? "3:1-only" : "LOW");
}
