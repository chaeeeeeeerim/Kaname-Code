'use strict';
const readline = require('readline');
// Leitura oculta (sem eco) quando TTY; em pipe, lê uma linha normalmente.
function promptHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
      process.stderr.write(question);
      rl.once('line', (line) => { rl.close(); resolve(line.trim()); });
      rl.once('close', () => resolve(''));
      return;
    }
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch) => {
      if (ch === '\n' || ch === '\r' || ch === '\u0004') {
        stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData);
        process.stdout.write('\n'); resolve(value);
      } else if (ch === '\u0003') { // Ctrl+C
        stdin.setRawMode(false); process.stdout.write('\n'); process.exit(130);
      } else if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
      else value += ch;
    };
    stdin.on('data', onData);
  });
}
module.exports = { promptHidden };
