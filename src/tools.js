'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const github = require('./github');
const extensions = require('./extensions');
const openrouter = require('./openrouter');
const mcp = require('./mcp');

function fn(name, description, properties, required = []) {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}
const str = (description) => ({ type: 'string', description });

function toolDefinitions(ctx) {
  const tools = [
    fn('ler_plugin', 'Ler um arquivo de um plugin instalado sob demanda', { nome: str('nome do plugin'), caminho: str('caminho relativo dentro do plugin') }, ['nome', 'caminho']),
    fn('ler_skill', 'Ler um arquivo de uma skill instalada sob demanda', { nome: str('nome da skill'), caminho: str('caminho relativo') }, ['nome', 'caminho']),
    fn('olhos_descrever', 'Descrever uma imagem local usando modelo de visão do OpenRouter', { caminho: str('caminho da imagem'), pergunta: str('o que observar (opcional)') }, ['caminho']),
    fn('gerar_imagem', 'Gerar imagem via modelo de imagem do OpenRouter e salvar localmente', { prompt: str('descrição detalhada da imagem'), arquivo: str('arquivo de saída (opcional)') }, ['prompt']),
    fn('recortar_texto', 'Extrair trecho de arquivo de texto por linhas (recorta-e-cola)', { caminho: str('arquivo'), inicio: { type: 'number' }, fim: { type: 'number' } }, ['caminho']),
    fn('recortar_ppm', 'Recortar imagem PPM (P3/P6) sem dependências; PNG/JPEG não são suportados aqui', { caminho: str('arquivo .ppm'), x: { type: 'number' }, y: { type: 'number' }, largura: { type: 'number' }, altura: { type: 'number' }, saida: str('arquivo de saída') }, ['caminho', 'x', 'y', 'largura', 'altura']),
    fn('codigo_para_midia', 'Gerar roteiro + HTML animado de terminal a partir de código', { codigo: str('código ou texto'), titulo: str('título'), saida: str('arquivo .html de saída (opcional)') }, ['codigo']),
  ];
  if (ctx.repo) {
    tools.push(
      fn('github_listar_arquivos', 'Listar arquivos do repo da sessão', { caminho: str('pasta (opcional)') }),
      fn('github_ler_arquivo', 'Ler arquivo do repo', { caminho: str('caminho') }, ['caminho']),
      fn('github_buscar_codigo', 'Buscar código no repo', { consulta: str('termo') }, ['consulta']),
      fn('github_listar_branches', 'Listar branches', {}),
      fn('github_criar_branch', 'Criar branch (exige login)', { nome: str('nome'), a_partir_de: str('branch base (opcional)') }, ['nome']),
      fn('github_apagar_branch', 'Apagar branch (exige login)', { nome: str('nome') }, ['nome']),
      fn('github_comparar_branches', 'Comparar branches base...head', { base: str('base'), head: str('head') }, ['base', 'head']),
      fn('github_listar_commits', 'Listar commits recentes', { limite: { type: 'number' } }),
      fn('github_ver_commit', 'Ver diff de um commit', { sha: str('sha') }, ['sha']),
      fn('github_escrever_arquivo', 'Escrever/criar arquivo commitando (exige login; inicializa repo vazio)', { caminho: str('caminho'), conteudo: str('conteúdo completo'), mensagem: str('mensagem do commit') }, ['caminho', 'conteudo']),
      fn('github_editar_arquivo', 'Substituir trecho exato em arquivo commitando (exige login)', { caminho: str('caminho'), trecho_antigo: str('trecho exato'), trecho_novo: str('novo trecho'), mensagem: str('mensagem') }, ['caminho', 'trecho_antigo', 'trecho_novo']),
      fn('github_mover_arquivo', 'Mover/renomear arquivo commitando (exige login)', { de: str('origem'), para: str('destino'), mensagem: str('mensagem') }, ['de', 'para']),
      fn('github_apagar_arquivo', 'Apagar arquivo commitando (exige login)', { caminho: str('caminho'), mensagem: str('mensagem') }, ['caminho']),
      fn('github_listar_prs', 'Listar pull requests', { estado: str('open/closed/all') }),
      fn('github_criar_pr', 'Criar pull request (exige login)', { titulo: str('título'), head: str('branch origem'), base: str('branch destino'), corpo: str('descrição') }, ['titulo', 'head', 'base']),
      fn('github_listar_issues', 'Listar issues', { estado: str('open/closed/all') }),
      fn('github_criar_issue', 'Criar issue (exige login)', { titulo: str('título'), corpo: str('descrição') }, ['titulo']),
    );
  }
  for (const t of ctx.mcpTools || []) tools.push(t.definition);
  return tools;
}

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  return { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp' }[ext] || 'application/octet-stream';
}
async function describeImage(cfg, file, question) {
  const data = fs.readFileSync(file);
  const url = `data:${mimeFor(file)};base64,${data.toString('base64')}`;
  const r = await openrouter.chatOnce(cfg, {
    model: cfg.visionModel,
    messages: [{ role: 'user', content: [
      { type: 'text', text: question || 'Descreva esta imagem em português, com detalhes úteis para programar/design.' },
      { type: 'image_url', image_url: { url } },
    ] }],
  });
  return r.content;
}
async function generateImage(cfg, prompt, outFile) {
  const r = await openrouter.chatOnce(cfg, {
    model: cfg.imageModel, modalities: ['image', 'text'],
    messages: [{ role: 'user', content: prompt }],
  });
  const images = r.images || (r.raw && r.raw.choices && r.raw.choices[0] && r.raw.choices[0].message && r.raw.choices[0].message.images) || [];
  const first = images[0];
  const dataUrl = first && (first.image_url ? first.image_url.url : first.url);
  if (!dataUrl || !String(dataUrl).startsWith('data:')) {
    throw new Error(`O modelo ${cfg.imageModel} não devolveu imagem (resposta: ${(r.content || '').slice(0, 200) || 'vazia'}). Confira o modelo de imagem com /config ou tente outro via "kaname config set imagem <id>".`);
  }
  const m = String(dataUrl).match(/^data:([^;]+);base64,(.*)$/s);
  const ext = (m[1].split('/')[1] || 'png').replace('jpeg', 'jpg');
  const out = outFile || path.join(process.cwd(), `kaname-imagem-${Date.now()}.${ext}`);
  fs.writeFileSync(out, Buffer.from(m[2], 'base64'));
  return { arquivo: out, modelo: cfg.imageModel };
}
function cropPpm(file, x, y, w, h, out) {
  const buf = fs.readFileSync(file);
  const head = buf.slice(0, 2).toString('ascii');
  if (head !== 'P3' && head !== 'P6') throw new Error('recortar_ppm só aceita PPM (P3/P6). Para PNG/JPEG, converta antes (ex.: ffmpeg/ImageMagick, se existirem) — sem dependências não recorto esses formatos.');
  // Parser simples de cabeçalho PPM (sem comentários complexos além de linhas #).
  let i = 2; const tokens = [];
  while (tokens.length < 3 && i < buf.length) {
    const c = String.fromCharCode(buf[i]);
    if (c === '#') { while (i < buf.length && buf[i] !== 10) i++; }
    else if (/\s/.test(c)) i++;
    else { let t = ''; while (i < buf.length && !/\s/.test(String.fromCharCode(buf[i]))) t += String.fromCharCode(buf[i++]); tokens.push(t); }
  }
  i++; // um whitespace após maxval
  const [W, H, max] = tokens.map(Number);
  if (max !== 255) throw new Error('PPM com maxval diferente de 255 não é suportado.');
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const cw = Math.min(Math.floor(w), W - x0), ch = Math.min(Math.floor(h), H - y0);
  if (cw <= 0 || ch <= 0) throw new Error('Região de recorte fora da imagem.');
  let pixels;
  if (head === 'P6') pixels = buf.slice(i, i + W * H * 3);
  else pixels = Buffer.from(buf.slice(i).toString('ascii').trim().split(/\s+/).map(Number));
  const outBuf = Buffer.alloc(cw * ch * 3);
  for (let row = 0; row < ch; row++) {
    const src = ((y0 + row) * W + x0) * 3;
    pixels.copy(outBuf, row * cw * 3, src, src + cw * 3);
  }
  const dest = out || file.replace(/\.ppm$/i, '') + '-recorte.ppm';
  fs.writeFileSync(dest, Buffer.concat([Buffer.from(`P6\n${cw} ${ch}\n255\n`), outBuf]));
  return { arquivo: dest, largura: cw, altura: ch };
}
function codeToMedia(codigo, titulo, out) {
  const esc = String(codigo).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const title = titulo || 'Kaname Code';
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>
<style>body{background:#0a0a0a;color:#ffd7ea;font-family:ui-monospace,monospace;display:grid;place-items:center;min-height:100vh;margin:0}
.term{width:min(860px,92vw);border:1px solid #ff8fc7;border-radius:14px;padding:20px;background:#111;box-shadow:0 0 40px #ff8fc733}
pre{white-space:pre-wrap;line-height:1.55}.dot{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:6px}</style></head>
<body><div class="term"><span class="dot" style="background:#ff5f57"></span><span class="dot" style="background:#febc2e"></span><span class="dot" style="background:#28c840"></span>
<h1 style="font-size:18px">🩷 ${title.replace(/</g, '&lt;')}</h1><pre id="c"></pre></div>
<script>const t=${JSON.stringify(esc)};let i=0;const el=document.getElementById('c');
(function tick(){el.innerHTML=t.slice(0,i).replace(/&lt;/g,'<').replace(/&amp;/g,'&')+'▌';i++;if(i<=t.length)setTimeout(tick,18)})();</script></body></html>`;
  const dest = out || path.join(process.cwd(), `kaname-midia-${Date.now()}.html`);
  fs.writeFileSync(dest, html);
  return { arquivo: dest, roteiro: `Abertura: terminal preto com detalhes rosa, título "${title}". O código é digitado caractere a caractere. Narração sugerida: explique o objetivo, mostre o trecho principal e feche com o resultado. Áudio automático só com modelo de áudio configurado.` };
}
function hasFfmpeg() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch (_) { return false; }
}

async function executeTool(ctx, name, args) {
  const { cfg } = ctx;
  const repo = ctx.repo, branch = ctx.branch || undefined;
  switch (name) {
    case 'ler_plugin': return extensions.readExtensionFile('plugin', args.nome, args.caminho);
    case 'ler_skill': return extensions.readExtensionFile('skill', args.nome, args.caminho);
    case 'olhos_descrever': return { descricao: await describeImage(cfg, args.caminho, args.pergunta) };
    case 'gerar_imagem': return generateImage(cfg, args.prompt, args.arquivo);
    case 'recortar_texto': {
      const lines = fs.readFileSync(args.caminho, 'utf8').split('\n');
      const a = Math.max(1, args.inicio || 1), b = Math.min(lines.length, args.fim || lines.length);
      return { trecho: lines.slice(a - 1, b).join('\n'), linhas: `${a}-${b} de ${lines.length}` };
    }
    case 'recortar_ppm': return cropPpm(args.caminho, args.x, args.y, args.largura, args.altura, args.saida);
    case 'codigo_para_midia': return codeToMedia(args.codigo, args.titulo, args.saida);
    case 'github_listar_arquivos': return github.listFiles(cfg, repo, args.caminho || '', branch);
    case 'github_ler_arquivo': return github.readFile(cfg, repo, args.caminho, branch);
    case 'github_buscar_codigo': return github.searchCode(cfg, repo, args.consulta);
    case 'github_listar_branches': return github.listBranches(cfg, repo);
    case 'github_criar_branch': return github.createBranch(cfg, repo, args.nome, args.a_partir_de);
    case 'github_apagar_branch': return github.deleteBranch(cfg, repo, args.nome);
    case 'github_comparar_branches': return github.compareBranches(cfg, repo, args.base, args.head);
    case 'github_listar_commits': return github.listCommits(cfg, repo, branch, args.limite || 20);
    case 'github_ver_commit': return github.getCommit(cfg, repo, args.sha);
    case 'github_escrever_arquivo': return github.writeFile(cfg, repo, args.caminho, args.conteudo, args.mensagem, branch);
    case 'github_editar_arquivo': return github.editFile(cfg, repo, args.caminho, args.trecho_antigo, args.trecho_novo, args.mensagem, branch);
    case 'github_mover_arquivo': return github.moveFile(cfg, repo, args.de, args.para, args.mensagem, branch);
    case 'github_apagar_arquivo': return github.deleteFile(cfg, repo, args.caminho, args.mensagem, branch);
    case 'github_listar_prs': return github.listPRs(cfg, repo, args.estado || 'open');
    case 'github_criar_pr': return github.createPR(cfg, repo, args.titulo, args.head, args.base, args.corpo);
    case 'github_listar_issues': return github.listIssues(cfg, repo, args.estado || 'open');
    case 'github_criar_issue': return github.createIssue(cfg, repo, args.titulo, args.corpo);
    default: {
      const mcpTool = (ctx.mcpTools || []).find((t) => t.definition.function.name === name);
      if (mcpTool) return mcp.callTool(cfg.connectors[mcpTool.connector], mcpTool.remoteName, args);
      throw new Error(`Ferramenta desconhecida: ${name}`);
    }
  }
}
module.exports = { toolDefinitions, executeTool, describeImage, generateImage, cropPpm, codeToMedia, hasFfmpeg, mimeFor };
