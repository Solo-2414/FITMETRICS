// Progress meter for the global toast migration. Run from /frontend:  node scripts/check-toast-migration.mjs
// Exit code 0 only when no old-style feedback is left. A line may be kept on purpose by putting
//   toast-allow: <reason>
// in a comment on the same line or the line directly above (use it only for persistent banners).
// Field validation may use data-field-error="<reason>" on the rendered field message.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const rules = [
  { name: 'Bootstrap alert banner', re: /alert alert-(danger|success|warning|info)|className=\{?["'`]alert[ "'`]/ },
  { name: 'role alert feedback', re: /role=["']alert["']/ },
  { name: 'role alert inline color feedback', re: /role=["']alert["'][^>]*style=\{\{[^}]*\bcolor\s*:/ },
  { name: 'setError state rendered as message', re: /\{\s*(?:error|message|success|notice)\s*&&\s*<[^>]*(?:text-danger|text-success|role=["']alert)/ },
  { name: 'inline text-danger feedback', re: /text-danger/ },
  { name: 'inline red feedback color', re: /(?:color\s*:\s*["']?#f87171|className=["'][^"']*text-danger)/i },
  { name: 'window.alert', re: /window\.alert\s*\(/ },
  { name: 'alert()', re: /(^|[^\w.$])alert\s*\(/ },
  { name: 'window.confirm', re: /window\.confirm\s*\(/ },
  { name: 'old ClerkToast import', re: /ClerkToast/ },
  { name: 'page-rendered toast markup', re: /role=["']alert["'][^>]*className=\{?[^}]*toast/i },
];

const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) { if (entry !== 'node_modules') walk(full); } else if (/\.(jsx?|tsx?)$/.test(entry)) files.push(full);
  }
};
walk(root);

const findings = [];
for (const file of files) {
  const rel = relative(root, file).replaceAll('\\', '/');
  if (rel.startsWith('components/ui/toast/')) continue; // the toast system itself
  if (rel === 'components/ui/InlineError.jsx') continue; // shared inline-load error component
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const lines = source.split(/\r?\n/);
  const lineOffsets = [];
  let sourceOffset = 0;
  for (const line of lines) {
    lineOffsets.push(sourceOffset);
    sourceOffset += line.length + 1;
  }
  const fieldErrorRanges = [];
  const modalRanges = [];
  const inlineErrorRanges = [];
  const fieldErrorTag = /<([A-Za-z][\w.]*)\b[^>]*data-field-error=["']([^"']+)["'][^>]*>[\s\S]*?<\/\1>/gs;
  for (const match of source.matchAll(fieldErrorTag)) {
    if (match[2].trim().length >= 8 && match[2].trim() !== 'field-error') {
      fieldErrorRanges.push([match.index, match.index + match[0].length]);
    }
  }
  const modalTag = /<([A-Za-z][\w.]*)\b[^>]*role=["']dialog["'][^>]*>[\s\S]*?<\/\1>/gs;
  for (const match of source.matchAll(modalTag)) {
    modalRanges.push([match.index, match.index + match[0].length]);
  }
  const inlineErrorTag = /<InlineError\b[\s\S]*?\/>/gs;
  for (const match of source.matchAll(inlineErrorTag)) {
    inlineErrorRanges.push([match.index, match.index + match[0].length]);
  }
  const isFieldErrorAt = (index) => fieldErrorRanges.some(([start, end]) => index >= start && index < end);
  const isModalContentAt = (index) => modalRanges.some(([start, end]) => index >= start && index < end);
  const isInlineErrorAt = (index) => inlineErrorRanges.some(([start, end]) => index >= start && index < end);
  const lineOffset = (index) => source.slice(0, index).split(/\r?\n/).length - 1;
  const alertColorRanges = [];
  for (const match of source.matchAll(/<[A-Za-z][\w.]*\b[^>]*>/gs)) {
    const tag = match[0];
    if (!/role=["']alert["']/.test(tag) || !/style=\{\{[\s\S]*?\bcolor\s*:/.test(tag)) continue;
    const start = match.index;
    const end = start + tag.length;
    alertColorRanges.push([start, end]);
    if (isFieldErrorAt(start) || isModalContentAt(start)) continue;
    const line = lineOffset(start);
    const markerLines = [lines[line], lines[line - 1] || ''];
    if (markerLines.some((marker) => /toast-allow(?::|=)/.test(marker))) continue;
    findings.push({
      rel,
      line: line + 1,
      rule: 'role alert with inline color style',
      text: lines[line].trim().slice(0, 90),
    });
  }
  const setErrorState = /\[\s*([A-Za-z_$][\w$]*)\s*,\s*setError\w*\s*\]\s*=\s*useState\b/g;
  for (const match of source.matchAll(setErrorState)) {
    const message = new RegExp(`\\{\\s*${match[1]}\\s*\\}`, 'g');
    for (const rendered of source.matchAll(message)) {
      if (isFieldErrorAt(rendered.index) || isModalContentAt(rendered.index) || isInlineErrorAt(rendered.index)) continue;
      const line = lineOffset(rendered.index);
      if (/^\s*(?:const|let|var)\b/.test(lines[line])) continue;
      if (/\bInlineError\b/.test(lines[line])) continue;
      findings.push({
        rel,
        line: line + 1,
        rule: 'setError state rendered as a message',
        text: lines[line].trim().slice(0, 90),
      });
    }
  }
  lines.forEach((line, index) => {
    const offset = lineOffsets[index];
    for (const rule of rules) {
      if (!rule.re.test(line)) continue;
      if (rule.name === 'role alert feedback' && alertColorRanges.some(([start, end]) => offset >= start && offset < end)) continue;
      if (rule.name === 'role alert feedback' && isModalContentAt(offset)) continue;
      if (rule.name === 'setError state rendered as message' && isModalContentAt(offset)) continue;
      if (/toast-allow(?::|=)/.test(line) || /toast-allow(?::|=)/.test(lines[index - 1] || '')) continue;
      const markerLines = [line, lines[index - 1] || ''];
      const hasFieldErrorReason = markerLines.some((marker) => {
        const reason = marker.match(/(?:data-)?field-error(?::|=)\s*([^*"'\n]+)/i)?.[1]?.trim();
        return reason && reason.length >= 4 && reason !== 'field-error';
      });
      if (isFieldErrorAt(offset) || hasFieldErrorReason) continue;
      findings.push({ rel, line: index + 1, rule: rule.name, text: line.trim().slice(0, 90) });
    }
  });
}

const perFile = new Map();
for (const f of findings) perFile.set(f.rel, (perFile.get(f.rel) || 0) + 1);
for (const f of findings) console.log(`${f.rel}:${f.line}  [${f.rule}]  ${f.text}`);
console.log(`\n${findings.length} old-style feedback spot(s) in ${perFile.size} file(s) remaining.`);
if (perFile.size) console.log([...perFile].sort((a, b) => b[1] - a[1]).map(([f, n]) => `  ${n}  ${f}`).join('\n'));
process.exit(findings.length ? 1 : 0);
