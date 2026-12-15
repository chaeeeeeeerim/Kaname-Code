'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'web', 'js', 'core.js'),
  'utf8'
);
const sandbox = {};
vm.runInNewContext(source, sandbox);
const renderMarkdown = sandbox.KC.core.md.renderMarkdown;

test('mantém todo o HTML dentro de um único bloco de código', () => {
  const markdown = [
    '```html',
    '<!DOCTYPE html>',
    '<html lang="pt-BR">',
    '<head><title>Teste</title></head>',
    '<body><main>Conteúdo</main></body>',
    '</html>',
    '```'
  ].join('\n');

  const html = renderMarkdown(markdown);

  assert.equal((html.match(/class="codigo"/g) || []).length, 1);
  assert.match(html, /&lt;!DOCTYPE html&gt;/);
  assert.match(html, /&lt;html lang=&quot;pt-BR&quot;&gt;/);
  assert.match(html, /&lt;\/html&gt;/);
  assert.doesNotMatch(html, /<p>&lt;html/);
});

test('continua renderizando texto depois do fechamento do bloco', () => {
  const html = renderMarkdown([
    '```html',
    '<main>código</main>',
    '```',
    '',
    'Texto depois do código.'
  ].join('\n'));

  assert.match(html, /&lt;main&gt;código&lt;\/main&gt;/);
  assert.match(html, /<p>Texto depois do código\.<\/p>/);
});

test('preserva o restante da resposta quando o bloco não tem fechamento', () => {
  const html = renderMarkdown([
    '```html',
    '<!DOCTYPE html>',
    '<html>',
    '<body>fim</body>',
    '</html>'
  ].join('\n'));

  assert.match(html, /&lt;!DOCTYPE html&gt;[\s\S]*&lt;\/html&gt;/);
  assert.equal((html.match(/class="codigo"/g) || []).length, 1);
});
