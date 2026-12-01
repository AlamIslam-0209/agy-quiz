const KEYWORDS = new Set([
  'abstract', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const',
  'continue', 'default', 'def', 'delete', 'do', 'elif', 'else', 'enum', 'except',
  'export', 'extends', 'false', 'final', 'finally', 'for', 'from', 'function', 'if',
  'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'match', 'new',
  'none', 'null', 'or', 'and', 'not', 'override', 'package', 'private', 'protected',
  'public', 'raise', 'return', 'select', 'where', 'join', 'group', 'order', 'by',
  'insert', 'into', 'values', 'update', 'set', 'create', 'table', 'primary', 'key',
  'static', 'super', 'switch', 'this', 'throw', 'throws', 'true', 'try', 'typeof',
  'var', 'void', 'while', 'with', 'yield'
]);

const TYPES = new Set([
  'boolean', 'byte', 'char', 'double', 'float', 'int', 'long', 'short', 'string',
  'String', 'Integer', 'Double', 'Boolean', 'List', 'ArrayList', 'Map', 'HashMap',
  'Set', 'Object', 'System', 'Math', 'Number', 'Array', 'Promise', 'VARCHAR', 'INT'
]);

/**
 * Safely render text containing inline backtick code spans (`code`) into a container element.
 * @param {HTMLElement} container
 * @param {string} text
 */
export function renderInlineText(container, text) {
  const str = String(text ?? '');
  const parts = str.split(/(`[^`]+`)/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      const code = document.createElement('code');
      code.className = 'inline-code';
      code.textContent = part.slice(1, -1);
      container.appendChild(code);
    } else {
      container.appendChild(document.createTextNode(part));
    }
  }
}

const TOKEN_RE = /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[A-Za-z_]\w*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\()|\b[A-Za-z_]\w*\b)/g;

/**
 * Tokenize a single line of code into DOM nodes with semantic syntax spans.
 * @param {HTMLElement} parent
 * @param {string} line
 */
function renderHighlightedLine(parent, line) {
  if (!line) {
    parent.appendChild(document.createTextNode(' '));
    return;
  }

  let lastIdx = 0;
  TOKEN_RE.lastIndex = 0;
  let match;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parent.appendChild(document.createTextNode(line.slice(lastIdx, match.index)));
    }

    const token = match[0];
    let cls = null;

    if (token.startsWith('//') || token.startsWith('/*') || token.startsWith('#') || token.startsWith('--')) {
      cls = 'tok-comment';
    } else if (token.startsWith('"') || token.startsWith("'")) {
      cls = 'tok-string';
    } else if (token.startsWith('@')) {
      cls = 'tok-type';
    } else if (/^\d/.test(token)) {
      cls = 'tok-number';
    } else if (KEYWORDS.has(token) || KEYWORDS.has(token.toLowerCase())) {
      cls = 'tok-keyword';
    } else if (TYPES.has(token)) {
      cls = 'tok-type';
    } else if (line[match.index + token.length] === '(') {
      cls = 'tok-fn';
    }

    if (cls) {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = token;
      parent.appendChild(span);
    } else {
      parent.appendChild(document.createTextNode(token));
    }

    lastIdx = TOKEN_RE.lastIndex;
  }

  if (lastIdx < line.length) {
    parent.appendChild(document.createTextNode(line.slice(lastIdx)));
  }
}

/**
 * Build a crisp code block element with language tag, line numbers, and copy button.
 * @param {string} code
 * @param {string} language
 * @param {(text: string, btn: HTMLButtonElement) => void} onCopy
 * @param {string} [copyLabel]
 */
export function buildCodeBlock(code, language = '', onCopy, copyLabel = 'Copy') {
  const wrap = document.createElement('div');
  wrap.className = 'code-frame';

  const bar = document.createElement('div');
  bar.className = 'code-frame-bar';

  const langLabel = document.createElement('span');
  langLabel.className = 'code-lang';
  langLabel.textContent = (language || 'code').toUpperCase();

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'code-copy-btn';
  copyBtn.textContent = copyLabel;
  copyBtn.addEventListener('click', () => onCopy?.(code, copyBtn));

  bar.appendChild(langLabel);
  bar.appendChild(copyBtn);

  const pre = document.createElement('pre');
  pre.className = 'code-pre';

  const lines = String(code ?? '').split('\n');
  lines.forEach((lineText, idx) => {
    const row = document.createElement('div');
    row.className = 'code-line';

    const ln = document.createElement('span');
    ln.className = 'code-ln';
    ln.textContent = String(idx + 1);

    const content = document.createElement('span');
    content.className = 'code-text';
    renderHighlightedLine(content, lineText);

    row.appendChild(ln);
    row.appendChild(content);
    pre.appendChild(row);
  });

  wrap.appendChild(bar);
  wrap.appendChild(pre);
  return wrap;
}
