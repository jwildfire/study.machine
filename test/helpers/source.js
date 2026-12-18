// A small JavaScript scanner for the source checks: it knows comments,
// strings, template literals and regular expression literals, so a check is
// not fooled by "//" inside a string or a quote inside a regex.

const REGEX_AFTER_WORD = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await',
]);

/**
 * Split source into code with its comments removed.
 *
 * @param {string} src
 * @param {{strings?: 'keep'|'blank'}} [options]
 *   `keep` (default) leaves string, template and regex literals as they are;
 *   `blank` replaces their contents with spaces (the quotes stay), so a check
 *   for an identifier does not match words inside text.
 * @returns {string}  The code, comments replaced by spaces (newlines kept).
 */
export function stripComments(src, { strings = 'keep' } = {}) {
  let out = '';
  let i = 0;
  const n = src.length;
  // what came before, to tell a regex from a division
  let prevSignificant = '';
  let prevWord = '';
  const braces = []; // for template literals: 'tpl' marks a ${ opened inside one

  const blankOf = (text) => (strings === 'blank' ? text.replace(/[^\n]/g, ' ') : text);
  const regexAllowed = () => {
    if (prevSignificant === '') return true;
    if (/[\w$)\]]/.test(prevSignificant)) return prevWord !== '' && REGEX_AFTER_WORD.has(prevWord);
    if (prevSignificant === '}') return true; // rough: after a block, a regex may start a statement
    return true;
  };

  function readQuoted(q) {
    let j = i + 1;
    while (j < n && src[j] !== q) {
      if (src[j] === '\\') j += 1;
      else if (src[j] === '\n') throw new SyntaxError(`unterminated string at ${i}`);
      j += 1;
    }
    if (j >= n) throw new SyntaxError(`unterminated string at ${i}`);
    out += q + blankOf(src.slice(i + 1, j)) + q;
    i = j + 1;
  }

  function readTemplatePart() {
    // i is just after a backtick or a closing } of ${...}
    let j = i;
    while (j < n && src[j] !== '`') {
      if (src[j] === '\\') {
        j += 2;
        continue;
      }
      if (src[j] === '$' && src[j + 1] === '{') {
        out += blankOf(src.slice(i, j)) + '${';
        i = j + 2;
        braces.push('tpl');
        return;
      }
      j += 1;
    }
    if (j >= n) throw new SyntaxError('unterminated template literal');
    out += blankOf(src.slice(i, j)) + '`';
    i = j + 1;
  }

  function readRegex() {
    let j = i + 1;
    let inClass = false;
    while (j < n) {
      const c = src[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '\n') throw new SyntaxError(`unterminated regex at ${i}`);
      if (inClass) {
        if (c === ']') inClass = false;
      } else if (c === '[') inClass = true;
      else if (c === '/') break;
      j += 1;
    }
    if (j >= n) throw new SyntaxError(`unterminated regex at ${i}`);
    j += 1;
    while (j < n && /[a-z]/i.test(src[j])) j += 1;
    const body = src.slice(i, j);
    out += strings === 'blank' ? '/' + ' '.repeat(body.length - 2) + '/' : body;
    i = j;
  }

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) throw new SyntaxError('unterminated comment');
      out += src.slice(i, end + 2).replace(/[^\n]/g, ' ');
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      readQuoted(c);
      prevSignificant = c;
      prevWord = '';
      continue;
    }
    if (c === '`') {
      out += '`';
      i += 1;
      readTemplatePart();
      prevSignificant = '`';
      prevWord = '';
      continue;
    }
    if (c === '/' && regexAllowed()) {
      readRegex();
      prevSignificant = ')';
      prevWord = '';
      continue;
    }
    if (c === '{') braces.push('{');
    if (c === '}') {
      const top = braces.pop();
      if (top === 'tpl') {
        out += '}';
        i += 1;
        readTemplatePart();
        prevSignificant = '`';
        prevWord = '';
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < n && /[\w$]/.test(src[j])) j += 1;
      const word = src.slice(i, j);
      out += word;
      i = j;
      prevSignificant = word[word.length - 1];
      prevWord = word;
      continue;
    }
    out += c;
    if (!/\s/.test(c)) {
      prevSignificant = c;
      prevWord = '';
    }
    i += 1;
  }
  return out;
}
