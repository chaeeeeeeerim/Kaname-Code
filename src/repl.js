'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');
const cfgMod = require('./config');
const { saveConfig, getApiKey } = cfgMod;
const promptMod = require('./prompt');
const openrouter = require('./openrouter');
const github = require('./github');
const extensions = require('./extensions');
const mcp = require('./mcp');
const tools = require('./tools');

const PINK = '\x1b[38;5;213m', DIM = '\x1b[2m', RESET = '\x1b[0m', BOLD = '\x1b[1m';
const useColor = () => process.stdout.isTTY && !process.env.NO_COLOR;
const pink = (s) => (useColor() ? PINK + s + RESET : s);
const dim = (s) => (useColor() ? DIM + s + RESET : s);
const bold = (s) => (useColor() ? BOLD + s + RESET : s);

function banner(cfg) {
  console.log(pink('  ╭─◡─╮'));
  console.log(pink('  │ ◕‿◕ │') + '  ' + bold('Kaname Code') + dim(`  v${cfgMod.VERSION} · marshmallow rosa derretido 🩷`));
  console.log(pink('  ╰─⌒─╯') + dim(`  modelo: ${cfg.model} · modo: ${cfg.mode}${cfg.repo ? ' · repo: ' + cfg.repo : ''}`));
  console.log(dim('  /ajuda para comandos · @plugin &skill #connector · /sair para sair'));
  if (!getApiKey(cfg)) console.log(pink('  ⚠ Sem chave do OpenRouter: rode `kaname token` (ou /token aqui) para configurar.'));
  console.log('');
}

const HELP = `
Comandos:
  /ajuda                     esta ajuda
  /modelos [busca]           listar/buscar modelos do OpenRouter
  /modelo <id>               trocar o modelo principal
  /fallback                  ver cadeia de fallback
  /fallback adicionar <id>   adicionar modelo OpenRouter ao fallback
  /fallback remover <id>     remover do fallback
  /fallback limpar           limpar o fallback
  /modo [padrao|roblox|web|revisor|professor]
  /sistema [editar|mostrar]  system prompt editável
  /token                     configurar chave do OpenRouter (oculta)
  /github                    status do GitHub
  /login                     login no GitHub (device flow)
  /repo [dono/repo]          escolher repo da sessão (sem arg: lista os seus)
  /arquivos [pasta]          listar arquivos do repo
  /branches [criar|apagar|trocar <nome>]
  /commits [n]               commits recentes
  /plugins [instalar dono/repo|remover|ligar|desligar|fixar|desfixar <nome>]
  /skills [instalar dono/repo|criar <nome>|remover|ligar|desligar|fixar <nome>]
  /connectors [adicionar <nome> <url> [token]|listar|testar <nome>|remover <nome>]
  /anexar <caminho>          anexar arquivo/imagem/vídeo à próxima mensagem
  /contexto                  mostrar context.md da sessão
  /compactar                 resumir a conversa no context.md
  /sair                      sair

Menções no prompt: @plugin  &skill  #connector   (ex.: "@olhos descreve isso", "&testes escreve testes")
Também entendo: "instala dono/repo como plugin" / "instala dono/repo como skill".
Fallback: só modelos OpenRouter que VOCÊ escolher; troca só quando esgota
(429, 402/sem créditos, contexto cheio, 404, 503). Nenhum modelo entra sozinho.
`.trim();

function newSession() {
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(cfgMod.sessionsDir(), id);
  cfgMod.ensureDir(dir);
  const contextPath = path.join(dir, 'context.md');
  fs.writeFileSync(contextPath, `# Contexto da sessão ${id}\n\n`, { mode: 0o600 });
  return { id, dir, contextPath };
}
function appendContext(session, text) {
  try { fs.appendFileSync(session.contextPath, text.endsWith('\n') ? text : text + '\n'); } catch (_) {}
}
function readContext(session) {
  try { return fs.readFileSync(session.contextPath, 'utf8'); } catch (_) { return ''; }
}

function parseMentions(text) {
  const plugins = [...text.matchAll(/(?:^|\s)@([\w.-]+)/g)].map((m) => m[1]);
  const skills = [...text.matchAll(/(?:^|\s)&([\w.-]+)/g)].map((m) => m[1]);
  const connectors = [...text.matchAll(/(?:^|\s)#([\w.-]+)/g)].map((m) => m[1]);
  return { plugins, skills, connectors };
}

async function buildMcpTools(cfg, names) {
  const out = [];
  for (const name of names) {
    const conn = cfg.connectors[name];
    if (!conn) { console.log(pink(`⚠ Connector #${name} não configurado. Use /connectors adicionar ${name} <url>.`)); continue; }
    try {
      const remote = await mcp.listTools(conn);
      for (const t of remote) {
        out.push({
          connector: name, remoteName: t.name,
          definition: { type: 'function', function: { name: `mcp_${name}_${t.name}`.replace(/[^\w-]/g, '_'), description: `[#${name}] ${t.description || t.name}`, parameters: t.inputSchema || { type: 'object', properties: {} } } },
        });
      }
      console.log(dim(`#${name}: ${remote.length} ferramenta(s) MCP disponíveis.`));
    } catch (e) { console.log(pink(`⚠ #${name}: ${e.message}`)); }
  }
  return out;
}

async function chatTurn(state, userText) {
  const { cfg, session } = state;
  if (!getApiKey(cfg)) { console.log(pink('Sem chave do OpenRouter. Rode /token ou `kaname token` primeiro.')); return; }

  // "instala dono/repo como plugin/skill"
  const installMatch = userText.match(/instala(?:r)?\s+([\w.-]+\/[\w.-]+)\s+como\s+(plugin|skill)/i);
  if (installMatch) {
    try {
      if (installMatch[2].toLowerCase() === 'plugin') {
        const r = await extensions.installPlugin(cfg, saveConfig, installMatch[1]);
        console.log(`✅ Plugin @${r.name} instalado de ${r.source} (${r.files} arquivos).`);
      } else {
        const names = await extensions.installSkillsFromRepo(cfg, saveConfig, installMatch[1]);
        console.log(`✅ Skill(s) instalada(s): ${names.map((n) => '&' + n).join(', ')}`);
      }
    } catch (e) { console.log(pink('Erro: ' + e.message)); }
    return;
  }

  const mentions = parseMentions(userText);
  const pinnedPlugins = extensions.listExtensions(cfg, 'plugin').filter((p) => p.pinned && p.enabled).map((p) => p.name);
  const pinnedSkills = extensions.listExtensions(cfg, 'skill').filter((s) => s.pinned && s.enabled).map((s) => s.name);
  const activePlugins = [...new Set([...mentions.plugins, ...pinnedPlugins])];
  const activeSkills = [...new Set([...mentions.skills, ...pinnedSkills])];
  const chips = [...activePlugins.map((n) => '@' + n), ...activeSkills.map((n) => '&' + n), ...mentions.connectors.map((n) => '#' + n)];
  if (chips.length) console.log(dim('ativos: ' + chips.join('  ')));

  const extras = [];
  for (const name of activePlugins) {
    const c = extensions.readExtensionContext('plugin', name);
    if (c) extras.push(c); else console.log(pink(`⚠ Plugin @${name} não encontrado. /plugins instalar dono/repo`));
  }
  for (const name of activeSkills) {
    const c = extensions.readExtensionContext('skill', name);
    if (c) extras.push(c); else console.log(pink(`⚠ Skill &${name} não encontrada. /skills instalar dono/repo`));
  }
  if (state.repo) extras.push(`Repo GitHub da sessão: ${state.repo}${state.branch ? ' (branch ' + state.branch + ')' : ''}. Use as ferramentas github_* para ler/escrever.`);
  const ctxMd = readContext(session).trim();
  if (ctxMd.length > 60) extras.push(`Contexto da sessão (context.md):\n${ctxMd.slice(-6000)}`);

  const userContent = buildUserContent(state, userText);
  state.history.push({ role: 'user', content: userContent });
  appendContext(session, `\n## Usuário\n${userText.slice(0, 2000)}\n`);

  const mcpTools = await buildMcpTools(cfg, mentions.connectors);
  const ctx = { cfg, repo: state.repo, branch: state.branch, mcpTools };
  const chain = [cfg.model, ...cfg.fallback.filter((m) => m !== cfg.model)];
  let partial = '';

  for (let mi = 0; mi < chain.length; mi++) {
    const model = chain[mi];
    let turnStreamed = '';
    try {
      let messages = [
        { role: 'system', content: promptMod.loadSystem(cfg, extras.join('\n\n')) },
        ...state.history.slice(-40),
      ];
      if (partial) {
        messages.push({ role: 'assistant', content: partial });
        messages.push({ role: 'user', content: 'O modelo anterior esgotou no meio da resposta. Continue exatamente de onde parou, sem repetir o que já foi dito, usando o context.md da sessão.' });
      }
      let finalText = '';
      for (let step = 0; step < 12; step++) {
        process.stdout.write(pink('kaname 🩷 '));
        let streamed = '';
        const r = await openrouter.chat(cfg, {
          model, messages, tools: tools.toolDefinitions(ctx),
          onToken: (t) => { streamed += t; turnStreamed += t; process.stdout.write(t); },
        });
        process.stdout.write('\n');
        finalText = streamed || r.content || '';
        if (!r.toolCalls || !r.toolCalls.length) break;
        messages.push({ role: 'assistant', content: r.content || '', tool_calls: r.toolCalls });
        for (const tc of r.toolCalls) {
          let args = {};
          try { args = JSON.parse(tc.function.arguments || '{}'); } catch (_) {}
          console.log(dim(`  ⚙ ${tc.function.name}(${JSON.stringify(args).slice(0, 160)})`));
          let result;
          try { result = await tools.executeTool(ctx, tc.function.name, args); }
          catch (e) { result = { erro: e.message }; }
          messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result).slice(0, 30000) });
          appendContext(session, `- ferramenta ${tc.function.name}: ${JSON.stringify(result).slice(0, 500)}`);
        }
        if (step === 11) console.log(dim('(limite de passos de ferramentas atingido)'));
      }
      const full = partial + finalText;
      state.history.push({ role: 'assistant', content: full });
      appendContext(session, `\n## Kaname (${model})\n${full.slice(0, 4000)}\n`);
      state.attachments = [];
      return;
    } catch (e) {
      const streamedSoFar = turnStreamed;
      if (openrouter.isExhaustion(e) && mi < chain.length - 1) {
        console.log(pink(`\n⚠ ${model} esgotou (${e.status || ''} ${e.message.slice(0, 160)}). Continuando com ${chain[mi + 1]} a partir do context.md…`));
        appendContext(session, `\n> Troca de modelo: ${model} esgotou; próximo: ${chain[mi + 1]}. Parcial até aqui registrado acima.\n`);
        if (streamedSoFar) partial += streamedSoFar;
        appendContext(session, `\n## Kaname parcial (${model}, esgotou)\n${partial.slice(-4000)}\n`);
        continue;
      }
      console.log(pink(`Erro (${model}): ${e.message}`));
      if (openrouter.isExhaustion(e)) console.log(dim('Dica: adicione reservas com /fallback adicionar <modelo-openrouter>.'));
      return;
    }
  }
}

function buildUserContent(state, userText) {
  const atts = state.attachments || [];
  if (!atts.length) return userText;
  const parts = [{ type: 'text', text: userText }];
  for (const att of atts) {
    if (att.kind === 'image') parts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
    else parts.push({ type: 'text', text: `\n[Anexo: ${att.name}]\n${att.text}` });
  }
  return parts;
}

async function attachFile(state, file) {
  const resolved = path.resolve(file.replace(/^~/, process.env.HOME || '~'));
  if (!fs.existsSync(resolved)) throw new Error(`Arquivo não encontrado: ${file}`);
  const ext = path.extname(resolved).toLowerCase();
  const name = path.basename(resolved);
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(ext)) {
    const data = fs.readFileSync(resolved);
    state.attachments.push({ kind: 'image', name, dataUrl: `data:${tools.mimeFor(resolved)};base64,${data.toString('base64')}` });
    console.log(`🖼  Imagem anexada: ${name} (vai para o modelo; se ele não tiver visão, mencione @olhos).`);
  } else if (['.mp4', '.mov', '.webm', '.mkv', '.avi'].includes(ext)) {
    if (tools.hasFfmpeg()) {
      const frame = path.join(state.session.dir, `frame-${Date.now()}.jpg`);
      execFileSync('ffmpeg', ['-y', '-i', resolved, '-vf', 'fps=1/5', '-frames:v', '1', frame], { stdio: 'ignore' });
      const data = fs.readFileSync(frame);
      state.attachments.push({ kind: 'image', name: name + ' (frame)', dataUrl: `data:image/jpeg;base64,${data.toString('base64')}` });
      console.log(`🎬 Vídeo: extraí 1 frame com ffmpeg e anexei como imagem. (Análise completa de vídeo não é feita aqui.)`);
    } else {
      console.log(pink('🎬 Vídeo anexado, mas sem ffmpeg não consigo extrair frames. Instale ffmpeg ou descreva o vídeo manualmente na próxima mensagem.'));
      state.attachments.push({ kind: 'text', name, text: `(vídeo ${name}: sem ffmpeg para extrair frames; aguardando descrição manual)` });
    }
  } else {
    const text = fs.readFileSync(resolved, 'utf8').slice(0, 60000);
    state.attachments.push({ kind: 'text', name, text });
    console.log(`📎 Arquivo anexado: ${name} (${text.length} caracteres entram no contexto).`);
  }
}

async function handleCommand(state, line, rl) {
  const { cfg } = state;
  const [cmd, ...rest] = line.slice(1).trim().split(/\s+/);
  const arg = rest.join(' ').trim();
  const c = (cmd || '').toLowerCase();
  try {
    switch (c) {
      case 'ajuda': case 'help': console.log(HELP); return true;
      case 'sair': case 'exit': case 'quit': return false;
      case 'token': {
        const { promptHidden } = require('./input');
        const raw = await promptHidden('Cole a chave do OpenRouter (oculta): ');
        const key = cfgMod.sanitizeApiKey(raw);
        if (key && key.startsWith('sk-or-')) { cfg.openrouterApiKey = key; saveConfig(cfg); console.log('✅ Chave salva (oculta na config 600): ' + cfgMod.maskSecret(key)); }
        else if (key) console.log('⚠ Isso não parece uma chave do OpenRouter (começa com sk-or-). Nada foi salvo.');
        return true;
      }
      case 'modelos': {
        const models = await openrouter.fetchModels(cfg, arg === 'atualizar');
        const q = arg && arg !== 'atualizar' ? arg.toLowerCase() : '';
        const list = models.filter((m) => !q || m.id.toLowerCase().includes(q)).slice(0, 60);
        console.log(list.map((m) => `  ${m.id === cfg.model ? '●' : ' '} ${m.id}`).join('\n') || '  (nenhum modelo encontrado)');
        console.log(dim(`  ${models.length} modelos no catálogo. /modelo <id> para trocar.`));
        return true;
      }
      case 'modelo': {
        if (!arg) { console.log('Modelo atual: ' + cfg.model); return true; }
        if (/^(muse|kaname)\b/i.test(arg)) { console.log(pink('Esse modelo não existe aqui: só modelos do OpenRouter, escolhidos por você.')); return true; }
        cfg.model = arg; saveConfig(cfg); console.log('✅ Modelo: ' + arg); return true;
      }
      case 'fallback': {
        const [sub, ...r] = rest; const val = r.join(' ');
        if (!sub) console.log(cfg.fallback.length ? 'Fallback: ' + cfg.fallback.join(' → ') : 'Fallback vazio. Adicione com /fallback adicionar <modelo-openrouter>.');
        else if (sub === 'adicionar' && val) {
          if (/^(muse|kaname)\b/i.test(val)) console.log(pink('Só modelos do OpenRouter entram no fallback.'));
          else if (!cfg.fallback.includes(val)) { cfg.fallback.push(val); saveConfig(cfg); console.log('✅ Fallback: ' + cfg.fallback.join(' → ')); }
          else console.log('Já está no fallback.');
        } else if (sub === 'remover' && val) { cfg.fallback = cfg.fallback.filter((m) => m !== val); saveConfig(cfg); console.log('✅ Fallback: ' + (cfg.fallback.join(' → ') || '(vazio)')); }
        else if (sub === 'limpar') { cfg.fallback = []; saveConfig(cfg); console.log('✅ Fallback limpo.'); }
        else console.log('Uso: /fallback [adicionar|remover <id>|limpar]');
        return true;
      }
      case 'modo': {
        if (!arg) { console.log('Modo atual: ' + cfg.mode + ' · opções: padrao, roblox, web, revisor, professor'); return true; }
        cfg.mode = promptMod.normalizeMode(arg); saveConfig(cfg); console.log('✅ Modo: ' + cfg.mode); return true;
      }
      case 'sistema': {
        const p = promptMod.ensureSystemFile();
        if (arg === 'mostrar' || !arg) { console.log(dim(p)); console.log(fs.readFileSync(p, 'utf8')); }
        else if (arg === 'editar') {
          const editor = process.env.EDITOR || 'nano';
          try { execFileSync(editor, [p], { stdio: 'inherit' }); console.log('✅ System prompt salvo em ' + p); }
          catch (_) { console.log(`Edite manualmente: ${p} (EDITOR=${editor} não abriu).`); }
        } else console.log('Uso: /sistema [mostrar|editar]');
        return true;
      }
      case 'github':
        console.log(cfg.githubToken ? `GitHub: logado${cfg.githubUser ? ' como ' + cfg.githubUser : ''} (token oculto)` : 'GitHub: não logado. /login para entrar; leitura de repo público funciona sem login.');
        console.log('Repo da sessão: ' + (state.repo || '(nenhum — /repo dono/repo)'));
        return true;
      case 'login': await github.deviceLogin(cfg, saveConfig); return true;
      case 'repo': {
        if (!arg) {
          if (cfg.githubToken) {
            const repos = await github.listUserRepos(cfg);
            console.log(repos.map((r) => `  ${r.full_name}${r.private ? ' (privado)' : ''}`).join('\n') || '  (nenhum repo)');
            console.log(dim('  /repo dono/repo para escolher.'));
          } else console.log('Uso: /repo dono/repo (sem login, só leitura de repo público).');
          return true;
        }
        const { full } = github.parseRepo(arg);
        const info = await github.getRepo(cfg, full).catch((e) => { throw new Error(`Não consegui acessar ${full}: ${e.message}`); });
        state.repo = full; state.branch = cfg.branch || '';
        cfg.repo = full; saveConfig(cfg);
        console.log(`✅ Repo da sessão: ${full} (branch padrão: ${info.default_branch})`);
        return true;
      }
      case 'arquivos': {
        if (!state.repo) { console.log('Escolha um repo primeiro: /repo dono/repo'); return true; }
        const files = await github.listFiles(cfg, state.repo, arg || '', state.branch || undefined);
        console.log(files.length ? files.map((f) => `  ${f.type === 'dir' ? '📁' : '📄'} ${f.path}`).join('\n') : '  (vazio — repo sem arquivos/commits ainda)');
        return true;
      }
      case 'branches': {
        if (!state.repo) { console.log('Escolha um repo primeiro: /repo dono/repo'); return true; }
        const [sub, name] = rest;
        if (sub === 'criar' && name) { await github.createBranch(cfg, state.repo, name, state.branch || undefined); console.log('✅ Branch criada: ' + name); }
        else if (sub === 'apagar' && name) { await github.deleteBranch(cfg, state.repo, name); console.log('✅ Branch apagada: ' + name); }
        else if (sub === 'trocar' && name) { state.branch = name; cfg.branch = name; saveConfig(cfg); console.log('✅ Branch da sessão: ' + name); }
        else {
          const bs = await github.listBranches(cfg, state.repo);
          console.log(bs.length ? bs.map((b) => `  ${b.name === state.branch ? '●' : ' '} ${b.name}`).join('\n') : '  (sem branches — repo vazio)');
        }
        return true;
      }
      case 'commits': {
        if (!state.repo) { console.log('Escolha um repo primeiro: /repo dono/repo'); return true; }
        const cs = await github.listCommits(cfg, state.repo, state.branch || undefined, parseInt(arg, 10) || 20);
        console.log(cs.length ? cs.map((x) => `  ${x.sha} ${x.message}`).join('\n') : '  (sem commits — repo vazio)');
        return true;
      }
      case 'plugins': case 'skills': {
        const kind = c === 'plugins' ? 'plugin' : 'skill';
        const sigil = kind === 'plugin' ? '@' : '&';
        const [sub, ...r] = rest; const val = r.join(' ');
        if (!sub || sub === 'listar') {
          const list = extensions.listExtensions(cfg, kind);
          console.log(list.length ? list.map((p) => `  ${p.enabled ? '●' : '○'} ${sigil}${p.name}${p.pinned ? ' 📌' : ''}${p.builtin ? ' (pré-instalado)' : ''} — ${p.description || p.source || ''}`).join('\n') : `  (nenhuma ${kind} — /${c} instalar dono/repo)`);
        } else if (sub === 'instalar' && val) {
          if (kind === 'plugin') { const res = await extensions.installPlugin(cfg, saveConfig, val); console.log(`✅ @${res.name} instalado (${res.files} arquivos).`); }
          else { const names = await extensions.installSkillsFromRepo(cfg, saveConfig, val); console.log('✅ Instalada(s): ' + names.map((n) => '&' + n).join(', ')); }
        } else if (sub === 'criar' && kind === 'skill' && val) {
          const [name, ...desc] = val.split(/\s+/);
          extensions.createSkill(cfg, saveConfig, name, desc.join(' '));
          console.log(`✅ &${name} criada. Edite o SKILL.md em ${path.join(cfgMod.extensionsDir(), 'skills', name, 'SKILL.md')}`);
        } else if (['remover', 'ligar', 'desligar', 'fixar', 'desfixar'].includes(sub) && val) {
          if (sub === 'remover') { extensions.removeExtension(cfg, saveConfig, kind, val); console.log(`✅ ${sigil}${val} removido.`); }
          else {
            const patch = sub === 'ligar' ? { enabled: true } : sub === 'desligar' ? { enabled: false } : sub === 'fixar' ? { pinned: true, enabled: true } : { pinned: false };
            extensions.setState(cfg, saveConfig, kind, val, patch);
            console.log(`✅ ${sigil}${val}: ${sub}.`);
          }
        } else console.log(`Uso: /${c} [instalar dono/repo|remover|ligar|desligar|fixar|desfixar <nome>]`);
        return true;
      }
      case 'connectors': {
        const [sub, name, url, token] = rest;
        if (!sub || sub === 'listar') {
          const names = Object.keys(cfg.connectors);
          console.log(names.length ? names.map((n) => `  #${n} — ${cfg.connectors[n].url}${cfg.connectors[n].token ? ' (token oculto)' : ''}`).join('\n') : '  (nenhum — /connectors adicionar <nome> <url> [token])');
        } else if (sub === 'adicionar' && name && url) {
          cfg.connectors[extensions.safeName(name)] = { url, token: token || '' };
          saveConfig(cfg); console.log(`✅ #${name} salvo. Teste com /connectors testar ${name}.`);
        } else if (sub === 'testar' && name) {
          const conn = cfg.connectors[name];
          if (!conn) { console.log(pink(`#${name} não configurado.`)); return true; }
          const r = await mcp.testConnector(conn);
          console.log(`✅ #${name} respondeu${r.server && r.server.name ? ' (' + r.server.name + ')' : ''}: ${r.tools.length} ferramenta(s): ${r.tools.map((t) => t.name).join(', ') || '(nenhuma)'}`);
        } else if (sub === 'remover' && name) { delete cfg.connectors[name]; saveConfig(cfg); console.log(`✅ #${name} removido.`); }
        else console.log('Uso: /connectors [adicionar <nome> <url> [token]|listar|testar <nome>|remover <nome>]');
        return true;
      }
      case 'anexar': {
        if (!arg) { console.log('Uso: /anexar <caminho>'); return true; }
        await attachFile(state, arg); return true;
      }
      case 'contexto': {
        console.log(dim(state.session.contextPath));
        console.log(readContext(state.session).slice(-4000) || '(vazio)');
        return true;
      }
      case 'compactar': {
        const summary = state.history.map((m) => `${m.role}: ${typeof m.content === 'string' ? m.content.slice(0, 300) : '[conteúdo multimodal]'}`).join('\n');
        appendContext(state.session, `\n## Resumo (compactado em ${new Date().toISOString()})\n${summary.slice(-6000)}\n`);
        state.history = state.history.slice(-6);
        console.log('✅ Conversa compactada no context.md: ' + state.session.contextPath);
        return true;
      }
      default:
        console.log(pink(`Comando desconhecido: /${c}. Veja /ajuda.`));
        return true;
    }
  } catch (e) {
    console.log(pink('Erro: ' + e.message));
    return true;
  }
}

function completer(cfg) {
  return (line) => {
    const commands = ['/ajuda', '/modelos', '/modelo ', '/fallback', '/modo ', '/sistema', '/token', '/github', '/login', '/repo ', '/arquivos', '/branches', '/commits', '/plugins', '/skills', '/connectors', '/anexar ', '/contexto', '/compactar', '/sair'];
    let hits = [];
    const mention = line.match(/([@&#])[\w.-]*$/);
    if (line.startsWith('/') && !line.includes(' ')) hits = commands.filter((x) => x.startsWith(line));
    else if (mention) {
      const sigil = mention[1];
      const names = sigil === '@' ? extensions.listExtensions(cfg, 'plugin').map((p) => '@' + p.name)
        : sigil === '&' ? extensions.listExtensions(cfg, 'skill').map((s) => '&' + s.name)
        : Object.keys(cfg.connectors).map((n) => '#' + n);
      const prefix = line.slice(0, mention.index);
      hits = names.filter((n) => n.startsWith(mention[0])).map((n) => prefix + n + ' ');
    }
    return [hits.length ? hits : [], line];
  };
}

async function startRepl(cfg, initialPrompt) {
  extensions.seedBuiltins(cfg, saveConfig);
  promptMod.ensureSystemFile();
  const state = { cfg, session: newSession(), history: [], attachments: [], repo: cfg.repo || '', branch: cfg.branch || '' };
  banner(cfg);
  if (initialPrompt) { await chatTurn(state, initialPrompt); return state; }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, completer: completer(cfg), prompt: pink('você › ') });
  rl.prompt();
  for await (const raw of rl) {
    const line = raw.trim();
    if (line) {
      if (line.startsWith('/')) {
        const keep = await handleCommand(state, line, rl);
        if (!keep) break;
      } else {
        await chatTurn(state, line);
      }
    }
    rl.prompt();
  }
  console.log(pink('tchau 🩷'));
  return state;
}
module.exports = { startRepl, banner, HELP, parseMentions, handleCommand, chatTurn };
