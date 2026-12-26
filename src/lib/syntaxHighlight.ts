export type SyntaxLanguage =
  | "html"
  | "css"
  | "js"
  | "json"
  | "md"
  | "py"
  | "sql"
  | "plain";

export type SyntaxTokenType =
  | "plain"
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "tag"
  | "attr"
  | "punct"
  | "heading"
  | "key";

export interface SyntaxToken {
  type: SyntaxTokenType;
  value: string;
}

export const SYNTAX_TOKEN_CLASS: Record<SyntaxTokenType, string> = {
  plain: "text-[#E2E8F0]",
  keyword: "text-[#93C5FD] font-medium",
  string: "text-[#86EFAC]",
  comment: "text-[#64748B] italic",
  number: "text-[#FCD34D]",
  tag: "text-[#7DD3FC]",
  attr: "text-[#C4B5FD]",
  punct: "text-[#94A3B8]",
  heading: "text-[#93C5FD] font-semibold",
  key: "text-[#7DD3FC]",
};

const JS_KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue",
  "debugger", "default", "delete", "do", "else", "enum", "export", "extends",
  "false", "finally", "for", "from", "function", "if", "implements", "import",
  "in", "instanceof", "interface", "let", "new", "null", "of", "package",
  "private", "protected", "public", "readonly", "return", "static", "super",
  "switch", "this", "throw", "true", "try", "type", "typeof", "undefined",
  "var", "void", "while", "with", "yield",
]);

const PY_KEYWORDS = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def",
  "del", "elif", "else", "except", "False", "finally", "for", "from", "global",
  "if", "import", "in", "is", "lambda", "None", "nonlocal", "not", "or", "pass",
  "raise", "return", "True", "try", "while", "with", "yield",
]);

const SQL_KEYWORDS = new Set([
  "add", "all", "alter", "and", "as", "asc", "between", "by", "case", "check",
  "column", "constraint", "create", "database", "default", "delete", "desc",
  "distinct", "drop", "else", "end", "exists", "false", "foreign", "from",
  "full", "group", "having", "in", "index", "inner", "insert", "into", "is",
  "join", "key", "left", "like", "limit", "not", "null", "offset", "on", "or",
  "order", "outer", "primary", "references", "returning", "right", "select",
  "set", "table", "then", "true", "union", "unique", "update", "values", "view",
  "when", "where", "with",
]);

const CSS_KEYWORDS = new Set([
  "important", "inherit", "initial", "unset", "none", "auto", "solid", "dashed",
  "flex", "grid", "block", "inline", "inline-flex", "inline-block", "relative",
  "absolute", "fixed", "sticky", "hidden", "visible", "center", "transparent",
]);

const MAX_HIGHLIGHT_CHARS = 250_000;

export function detectHighlightLanguage(filePath: string): SyntaxLanguage {
  const clean = filePath.trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return "plain";
  const ext = clean.slice(dot + 1);
  if (ext === "html" || ext === "htm" || ext === "svg" || ext === "xml") return "html";
  if (ext === "css" || ext === "scss" || ext === "less") return "css";
  if (
    ext === "js" ||
    ext === "jsx" ||
    ext === "ts" ||
    ext === "tsx" ||
    ext === "mjs" ||
    ext === "cjs"
  ) {
    return "js";
  }
  if (ext === "json" || ext === "jsonc") return "json";
  if (ext === "md" || ext === "markdown" || ext === "mdx") return "md";
  if (ext === "py" || ext === "pyw") return "py";
  if (ext === "sql") return "sql";
  return "plain";
}

function isIdentStart(ch: string): boolean {
  return (
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch === "$"
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isHexDigit(ch: string): boolean {
  return (
    isDigit(ch) ||
    (ch >= "a" && ch <= "f") ||
    (ch >= "A" && ch <= "F")
  );
}

function pushToken(out: SyntaxToken[], type: SyntaxTokenType, value: string): void {
  if (!value) return;
  const last = out[out.length - 1];
  if (last && last.type === type) {
    last.value += value;
  } else {
    out.push({ type, value });
  }
}

function splitTokensByLine(tokens: SyntaxToken[]): SyntaxToken[][] {
  const lines: SyntaxToken[][] = [[]];
  for (const token of tokens) {
    const parts = token.value.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lines.push([]);
      if (parts[i]) {
        pushToken(lines[lines.length - 1], token.type, parts[i]);
      }
    }
  }
  return lines;
}

function tokenizeNumber(src: string, start: number): number {
  let i = start;
  if (src[i] === "0" && (src[i + 1] === "x" || src[i + 1] === "X")) {
    i += 2;
    while (i < src.length && isHexDigit(src[i])) i++;
    return i;
  }
  while (i < src.length && (isDigit(src[i]) || src[i] === "_")) i++;
  if (src[i] === "." && i + 1 < src.length && isDigit(src[i + 1])) {
    i++;
    while (i < src.length && (isDigit(src[i]) || src[i] === "_")) i++;
  }
  if ((src[i] === "e" || src[i] === "E") && i + 1 < src.length) {
    let exp = i + 1;
    if (src[exp] === "+" || src[exp] === "-") exp++;
    if (exp < src.length && isDigit(src[exp])) {
      i = exp;
      while (i < src.length && isDigit(src[i])) i++;
    }
  }
  return i;
}

function tokenizeQuoted(src: string, start: number, quote: string, multiline: boolean): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    if (!multiline && ch === "\n") {
      return i;
    }
    i++;
  }
  return src.length;
}

function tokenizeJs(src: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "/" && next === "/") {
      const end = src.indexOf("\n", i + 2);
      const stop = end === -1 ? src.length : end;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const stop = tokenizeQuoted(src, i, ch, ch === "`");
      pushToken(tokens, "string", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isDigit(ch)) {
      const stop = tokenizeNumber(src, i);
      pushToken(tokens, "number", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end])) end++;
      const word = src.slice(i, end);
      pushToken(tokens, JS_KEYWORDS.has(word) ? "keyword" : "plain", word);
      i = end;
      continue;
    }
    if ("{}[]();:,.=+-*/<>!&|?~%^".includes(ch)) {
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizeJson(src: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "/" && next === "/") {
      const end = src.indexOf("\n", i + 2);
      const stop = end === -1 ? src.length : end;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const stop = tokenizeQuoted(src, i, ch, false);
      let look = stop;
      while (look < src.length && (src[look] === " " || src[look] === "\t")) look++;
      const isKey = src[look] === ":";
      pushToken(tokens, isKey ? "key" : "string", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isDigit(ch) || (ch === "-" && next !== undefined && isDigit(next))) {
      const start = ch === "-" ? i + 1 : i;
      const stop = tokenizeNumber(src, start);
      pushToken(tokens, "number", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end])) end++;
      const word = src.slice(i, end);
      const isKw = word === "true" || word === "false" || word === "null";
      pushToken(tokens, isKw ? "keyword" : "plain", word);
      i = end;
      continue;
    }
    if ("{}[]:,".includes(ch)) {
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizeCss(src: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  let braceDepth = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const stop = tokenizeQuoted(src, i, ch, false);
      pushToken(tokens, "string", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === "@") {
      let end = i + 1;
      while (end < src.length && /[A-Za-z0-9_-]/.test(src[end])) end++;
      pushToken(tokens, "keyword", src.slice(i, end));
      i = end;
      continue;
    }
    if (ch === "#") {
      let end = i + 1;
      while (end < src.length && /[A-Za-z0-9_-]/.test(src[end])) end++;
      const word = src.slice(i, end);
      const isHex = word.length > 1 && /^[0-9a-fA-F]{3,8}$/.test(word.slice(1));
      pushToken(tokens, braceDepth > 0 && isHex ? "number" : "tag", word);
      i = end;
      continue;
    }
    if (isDigit(ch)) {
      let end = tokenizeNumber(src, i);
      while (end < src.length && /[a-zA-Z%]/.test(src[end])) end++;
      pushToken(tokens, "number", src.slice(i, end));
      i = end;
      continue;
    }
    if (/[A-Za-z_-]/.test(ch)) {
      let end = i + 1;
      while (end < src.length && /[A-Za-z0-9_-]/.test(src[end])) end++;
      const word = src.slice(i, end);
      let look = end;
      while (look < src.length && (src[look] === " " || src[look] === "\t")) look++;
      if (braceDepth > 0 && src[look] === ":") {
        pushToken(tokens, "key", word);
      } else if (CSS_KEYWORDS.has(word.toLowerCase())) {
        pushToken(tokens, "keyword", word);
      } else if (braceDepth === 0) {
        pushToken(tokens, "tag", word);
      } else {
        pushToken(tokens, "plain", word);
      }
      i = end;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    if ("()[]:;,.>*+~=!\"'".includes(ch)) {
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizeHtml(src: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  let inTag = false;
  let expectTagName = false;

  while (i < src.length) {
    const ch = src[i];

    if (!inTag) {
      if (src.startsWith("<!--", i)) {
        const end = src.indexOf("-->", i + 4);
        const stop = end === -1 ? src.length : end + 3;
        pushToken(tokens, "comment", src.slice(i, stop));
        i = stop;
        continue;
      }
      if (ch === "<") {
        inTag = true;
        expectTagName = true;
        pushToken(tokens, "punct", "<");
        i++;
        if (src[i] === "/" || src[i] === "!") {
          pushToken(tokens, "punct", src[i]);
          i++;
        }
        continue;
      }
      const nextLt = src.indexOf("<", i);
      const stop = nextLt === -1 ? src.length : nextLt;
      pushToken(tokens, "plain", src.slice(i, stop));
      i = stop;
      continue;
    }

    if (ch === ">") {
      pushToken(tokens, "punct", ">");
      inTag = false;
      expectTagName = false;
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === ">") {
      pushToken(tokens, "punct", "/>");
      inTag = false;
      expectTagName = false;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const stop = tokenizeQuoted(src, i, ch, true);
      pushToken(tokens, "string", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (expectTagName && /[A-Za-z0-9:_-]/.test(ch)) {
      let end = i + 1;
      while (end < src.length && /[A-Za-z0-9:_-]/.test(src[end])) end++;
      pushToken(tokens, "tag", src.slice(i, end));
      expectTagName = false;
      i = end;
      continue;
    }
    if (/[A-Za-z_:@-]/.test(ch)) {
      let end = i + 1;
      while (end < src.length && /[A-Za-z0-9_:.-]/.test(src[end])) end++;
      pushToken(tokens, "attr", src.slice(i, end));
      i = end;
      continue;
    }
    if (ch === "=" || ch === "/") {
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizePython(src: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    if (ch === "#") {
      const end = src.indexOf("\n", i + 1);
      const stop = end === -1 ? src.length : end;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (src.startsWith('"""', i) || src.startsWith("'''", i)) {
      const delim = src.slice(i, i + 3);
      const end = src.indexOf(delim, i + 3);
      const stop = end === -1 ? src.length : end + 3;
      pushToken(tokens, "string", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const stop = tokenizeQuoted(src, i, ch, false);
      pushToken(tokens, "string", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === "@") {
      let end = i + 1;
      while (end < src.length && /[A-Za-z0-9_.]/.test(src[end])) end++;
      pushToken(tokens, "attr", src.slice(i, end));
      i = end;
      continue;
    }
    if (isDigit(ch)) {
      const stop = tokenizeNumber(src, i);
      pushToken(tokens, "number", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end])) end++;
      const word = src.slice(i, end);
      pushToken(tokens, PY_KEYWORDS.has(word) ? "keyword" : "plain", word);
      i = end;
      continue;
    }
    if ("{}[]();:,.=+-*/<>!&|~%^".includes(ch)) {
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizeSql(src: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "-" && next === "-") {
      const end = src.indexOf("\n", i + 2);
      const stop = end === -1 ? src.length : end;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      pushToken(tokens, "comment", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === "'" && src[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (src[j] === "'") {
          j++;
          break;
        }
        j++;
      }
      pushToken(tokens, "string", src.slice(i, j));
      i = j;
      continue;
    }
    if (ch === '"') {
      const stop = tokenizeQuoted(src, i, '"', false);
      pushToken(tokens, "key", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isDigit(ch)) {
      const stop = tokenizeNumber(src, i);
      pushToken(tokens, "number", src.slice(i, stop));
      i = stop;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end])) end++;
      const word = src.slice(i, end);
      pushToken(tokens, SQL_KEYWORDS.has(word.toLowerCase()) ? "keyword" : "plain", word);
      i = end;
      continue;
    }
    if ("();:,.=+-*/<>!|".includes(ch)) {
      pushToken(tokens, "punct", ch);
      i++;
      continue;
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizeMarkdownLine(line: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  if (/^\s{0,3}#{1,6}\s/.test(line)) {
    return [{ type: "heading", value: line }];
  }
  if (/^\s*```/.test(line)) {
    return [{ type: "comment", value: line }];
  }
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "`") {
      const end = line.indexOf("`", i + 1);
      if (end !== -1) {
        pushToken(tokens, "string", line.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    if (line.startsWith("**", i)) {
      const end = line.indexOf("**", i + 2);
      if (end !== -1) {
        pushToken(tokens, "keyword", line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
    }
    if (ch === "[" ) {
      const closeBracket = line.indexOf("]", i + 1);
      if (closeBracket !== -1 && line[closeBracket + 1] === "(") {
        const closeParen = line.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          pushToken(tokens, "tag", line.slice(i, closeBracket + 1));
          pushToken(tokens, "punct", "(");
          pushToken(tokens, "attr", line.slice(closeBracket + 2, closeParen));
          pushToken(tokens, "punct", ")");
          i = closeParen + 1;
          continue;
        }
      }
    }
    if (i === 0 && /^\s*(?:[-*+]|\d+\.)\s/.test(line)) {
      const match = line.match(/^\s*(?:[-*+]|\d+\.)\s/);
      if (match) {
        pushToken(tokens, "punct", match[0]);
        i = match[0].length;
        continue;
      }
    }
    if (i === 0 && /^\s*>/.test(line)) {
      const match = line.match(/^\s*>/);
      if (match) {
        pushToken(tokens, "comment", match[0]);
        i = match[0].length;
        continue;
      }
    }
    pushToken(tokens, "plain", ch);
    i++;
  }
  return tokens;
}

function tokenizeMarkdown(src: string): SyntaxToken[][] {
  const lines = src.split("\n");
  let inFence = false;
  return lines.map((line) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return [{ type: "comment", value: line }];
    }
    if (inFence) {
      return [{ type: "string", value: line }];
    }
    return tokenizeMarkdownLine(line);
  });
}

export function tokenizeCode(code: string, language: SyntaxLanguage): SyntaxToken[][] {
  const normalized = code.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (language === "plain" || normalized.length > MAX_HIGHLIGHT_CHARS) {
    return normalized.split("\n").map((line) => (line ? [{ type: "plain", value: line }] : []));
  }
  switch (language) {
    case "html":
      return splitTokensByLine(tokenizeHtml(normalized));
    case "css":
      return splitTokensByLine(tokenizeCss(normalized));
    case "js":
      return splitTokensByLine(tokenizeJs(normalized));
    case "json":
      return splitTokensByLine(tokenizeJson(normalized));
    case "py":
      return splitTokensByLine(tokenizePython(normalized));
    case "sql":
      return splitTokensByLine(tokenizeSql(normalized));
    case "md":
      return tokenizeMarkdown(normalized);
  }
}
