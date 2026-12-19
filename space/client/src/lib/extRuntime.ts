// Motor de ferramentas das extensões do Kaname Code 
//
// Plugin/skill ativo não é só uma instruçãozinha no prompt: ele
// destrava ferramentas de verdade para o modelo, no espírito do
// Claude Code (onde skill tem bash, arquivos e scripts):
//
// - carregar_parte_extensao: carrega a skill interna/comando/agente
//   certo do pacote, na etapa certa (divulgação progressiva — um
//   pacote com 52 skills não despeja tudo de uma vez).
// - executar_script_extensao: roda script JavaScript do pacote numa
//   caixa isolada (Web Worker sem DOM, sem localStorage e SEM as
//   chaves do usuário), com sistema de arquivos virtual: /extensao/
//   (arquivos do pacote) e /projeto/ (arquivos do repo deste chat).
//   fs/path/process/console/require funcionam; arquivo escrito na
//   caixa volta para o modelo salvar no repo com github_commit_files.
// - executar_codigo/http_requisicao: viraram ferramentas principais
//   do agente (lib/agentTools.ts), valendo nas duas abas; a caixa
//   isolada daqui (runInSandbox) é a mesma que elas usam.
// - analisar_projeto: preflight determinístico do repo (segredos
//   vazados, config de app mobile, metadados de loja, placeholders…)
//   — a versão que roda aqui das checagens tipo `gplay preflight` /
//   `asc validate`, sobre os arquivos do repositório.
//
// Limite honesto: Python, shell e CLI de computador (asc, gplay,
// Xcode, gradle, EAS…) não rodam no navegador. O inventário da
// extensão marca esses scripts como "precisa de computador" e o
// modelo entrega o comando exato em vez de fingir que rodou.

import {
  analyzeExtension,
  capabilitiesSummary,
  extensionFiles,
  parseSkillDoc,
  SIGIL,
  slugify,
  type ExtCapabilities,
  type Extension,
} from "./extensions";
import { fetchFileText, fetchTree, looksLikeTextFile, type GHTreeItem } from "./github";
import type { ToolCall, ToolDef } from "./openrouter";

// ---------- arquivos do projeto (repo deste chat) ----------

export interface ProjectSnapshot {
  repo: string;
  branch: string;
  /** Arquivos de texto baixados (caminho relativo ao repo). */
  files: { path: string; content: string }[];
  /** Árvore completa (para checar existência/tamanho sem baixar). */
  tree: GHTreeItem[];
  truncated: boolean;
  skipped: number;
}

const PROJECT_MAX_FILES = 350;
const PROJECT_MAX_CHARS = 2_500_000;
const PROJECT_MAX_FILE = 250_000;

/** Arquivos que o preflight e os scripts mais precisam ler. */
function projectFilePriority(path: string): number {
  const base = path.split("/").pop()?.toLowerCase() ?? "";
  if (
    [
      "package.json", "app.json", "app.config.js", "app.config.ts", "eas.json",
      "androidmanifest.xml", "info.plist", "privacyinfo.xcprivacy",
      "build.gradle", "build.gradle.kts", "settings.gradle", "podfile",
      ".gitignore", "readme.md", "license", "license.md", "privacy.md",
      "pubspec.yaml", "cargo.toml", "go.mod", "requirements.txt",
      "project.pbxproj", "index.html", "manifest.json", "tauri.conf.json",
    ].includes(base)
  ) {
    return 0;
  }
  if (/(^|\/)(fastlane|store|metadata|screenshots?)\//i.test(path)) return 1;
  if (/\.(json|ya?ml|toml|xml|plist|gradle|properties|env\.example)$/i.test(path)) return 2;
  if (/\.(md|txt)$/i.test(path)) return 3;
  return 4;
}

/**
 * Baixa os arquivos de texto do repo (com teto) para o preflight e
 * para a caixa isolada enxergar o projeto em /projeto/.
 */
export async function loadProjectSnapshot(
  repo: string,
  branch: string,
  token: string | null,
): Promise<ProjectSnapshot> {
  const { items, truncated } = await fetchTree(repo, branch, token);
  const blobs = items.filter((i) => i.type === "blob");
  const candidates = blobs
    .filter(
      (i) =>
        (i.size ?? 0) <= PROJECT_MAX_FILE &&
        (looksLikeTextFile(i.path, i.size) || projectFilePriority(i.path) === 0),
    )
    .sort(
      (a, b) =>
        projectFilePriority(a.path) - projectFilePriority(b.path) ||
        (a.size ?? 0) - (b.size ?? 0) ||
        a.path.localeCompare(b.path),
    );
  const chosen: GHTreeItem[] = [];
  let budget = PROJECT_MAX_CHARS;
  let skipped = 0;
  for (const item of candidates) {
    const cost = item.size ?? 20_000;
    if (chosen.length >= PROJECT_MAX_FILES || cost > budget) {
      skipped += 1;
      continue;
    }
    budget -= cost;
    chosen.push(item);
  }
  const files: { path: string; content: string }[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(10, chosen.length) }, async () => {
    for (;;) {
      const item = chosen[next];
      next += 1;
      if (!item) return;
      try {
        const content = await fetchFileText(repo, item.path, branch, token);
        files.push({ path: item.path, content });
      } catch {
        skipped += 1;
      }
    }
  });
  await Promise.all(workers);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { repo, branch, files, tree: items, truncated, skipped };
}

// ---------- analisar_projeto (preflight) ----------

type CheckLevel = "erro" | "atencao" | "ok" | "info";

interface Check {
  level: CheckLevel;
  section: string;
  text: string;
}

const SECRET_CONTENT_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: "chave privada" },
  { re: /\bghp_[A-Za-z0-9]{30,}\b/, label: "token do GitHub" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/, label: "token do GitHub" },
  { re: /\bsk-[A-Za-z0-9_-]{32,}\b/, label: "chave de API (sk-…)" },
  { re: /\bAKIA[A-Z0-9]{16}\b/, label: "chave AWS" },
  { re: /\bAIza[A-Za-z0-9_-]{30,}\b/, label: "chave Google" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, label: "token do Slack" },
];

const DANGEROUS_ANDROID_PERMISSIONS = [
  "CAMERA", "RECORD_AUDIO", "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION",
  "READ_CONTACTS", "WRITE_CONTACTS", "READ_SMS", "SEND_SMS", "CALL_PHONE",
  "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE", "READ_MEDIA_IMAGES",
  "BODY_SENSORS", "ACCESS_BACKGROUND_LOCATION", "SYSTEM_ALERT_WINDOW",
  "REQUEST_INSTALL_PACKAGES", "QUERY_ALL_PACKAGES",
];

function findFile(
  snapshot: ProjectSnapshot,
  predicate: (path: string) => boolean,
): { path: string; content: string } | undefined {
  return snapshot.files.find((f) => predicate(f.path));
}

function treeHas(snapshot: ProjectSnapshot, predicate: (path: string) => boolean): boolean {
  return snapshot.tree.some((i) => i.type === "blob" && predicate(i.path));
}

function parseJsonSafe(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Preflight determinístico sobre os arquivos do repo: o que dá para
 * checar de verdade aqui (sem compilar e sem falar com as lojas).
 * Nunca mostra valor de segredo — só o arquivo onde ele mora.
 */
export function analyzeProject(
  snapshot: ProjectSnapshot,
  foco: string = "tudo",
): string {
  const checks: Check[] = [];
  const add = (level: CheckLevel, section: string, text: string) =>
    checks.push({ level, section, text });
  const paths = snapshot.tree.filter((i) => i.type === "blob").map((i) => i.path);
  const contentByPath = new Map(snapshot.files.map((f) => [f.path, f.content]));

  // ---- stack detectada ----
  const pkgFile = findFile(snapshot, (p) => p === "package.json");
  const pkg = pkgFile ? parseJsonSafe(pkgFile.content) : null;
  const deps = {
   ...((pkg?.dependencies as Record<string, unknown> | undefined) ?? {}),
   ...((pkg?.devDependencies as Record<string, unknown> | undefined) ?? {}),
  };
  const isExpo = "expo" in deps || treeHas(snapshot, (p) => /(^|\/)app\.json$/.test(p) && p.split("/").length <= 2);
  const isReactNative = "react-native" in deps;
  const isAndroid =
    treeHas(snapshot, (p) => /AndroidManifest\.xml$/.test(p)) ||
    treeHas(snapshot, (p) => /(^|\/)build\.gradle(\.kts)?$/.test(p));
  const isIos =
    treeHas(snapshot, (p) => /\.xcodeproj\//.test(p) || /project\.pbxproj$/.test(p)) ||
    treeHas(snapshot, (p) => /(^|\/)Info\.plist$/.test(p));
  const isSwift = paths.some((p) => p.endsWith(".swift"));
  const isKotlin = paths.some((p) => p.endsWith(".kt") || p.endsWith(".kts"));
  const isFlutter = treeHas(snapshot, (p) => p === "pubspec.yaml");
  const isWeb = treeHas(snapshot, (p) => /(^|\/)index\.html$/.test(p));
  const stacks = [
    isExpo ? "Expo" : null,
    isReactNative && !isExpo ? "React Native" : null,
    isFlutter ? "Flutter" : null,
    isAndroid ? "Android" : null,
    isIos ? "iOS" : null,
    isSwift && !isIos ? "Swift" : null,
    isKotlin && !isAndroid ? "Kotlin" : null,
    isWeb && !isExpo ? "web" : null,
  ].filter((s): s is string => Boolean(s));
  const isMobile = isExpo || isReactNative || isAndroid || isIos || isFlutter;

  // ---- segurança / geral ----
  const secretFiles = paths.filter((p) => {
    const base = p.split("/").pop()?.toLowerCase() ?? "";
    return (
      (base === ".env" || (/^\.env\./.test(base) && !/example|sample|template/.test(base))) ||
      /\.(p8|keystore|jks|pem|key)$/i.test(base) ||
      base === "id_rsa" ||
      /service[-_]?account.*\.json$/i.test(base)
    );
  });
  for (const path of secretFiles.slice(0, 10)) {
    add("erro", "segurança", `arquivo de segredo commitado: ${path} — tira do repo, põe no.gitignore e rotaciona a chave (ela já vazou no histórico)`);
  }
  let secretHits = 0;
  for (const file of snapshot.files) {
    if (secretHits >= 10) break;
    for (const { re, label } of SECRET_CONTENT_PATTERNS) {
      if (re.test(file.content)) {
        add("erro", "segurança", `possível ${label} dentro de ${file.path} — move para variável de ambiente/segredo e rotaciona`);
        secretHits += 1;
        break;
      }
    }
  }
  if (secretFiles.length === 0 && secretHits === 0) {
    add("ok", "segurança", "nenhum segredo óbvio commitado (arquivos.env/.p8/keystore nem padrões de chave conhecidos)");
  }
  const gitignore = contentByPath.get(".gitignore");
  if (!gitignore) {
    add("atencao", "geral", "sem.gitignore na raiz — segredo e node_modules podem entrar no repo sem querer");
  } else {
    const missing = [".env", "node_modules"].filter((s) => !gitignore.includes(s));
    if (missing.length > 0 && pkg) {
      add("atencao", "geral", `.gitignore não cobre ${missing.join(" e ")}`);
    } else {
      add("ok", "geral", ".gitignore presente");
    }
  }
  if (!treeHas(snapshot, (p) => /^readme\.md$/i.test(p))) {
    add("atencao", "geral", "sem README.md na raiz");
  }
  if (!treeHas(snapshot, (p) => /^licen[cs]e/i.test(p))) {
    add("info", "geral", "sem arquivo de licença na raiz (se for open source, as lojas e o GitHub gostam de ver)");
  }
  const placeholderFiles: string[] = [];
  let todoCount = 0;
  for (const file of snapshot.files) {
    if (/\b(lorem ipsum|placeholder text|your[_-]?api[_-]?key[_-]?here|example\.com\/privacy)\b/i.test(file.content)) {
      placeholderFiles.push(file.path);
    }
    todoCount += (file.content.match(/\b(TODO|FIXME)\b/g) ?? []).length;
  }
  if (placeholderFiles.length > 0) {
    add("atencao", "geral", `texto placeholder em ${placeholderFiles.slice(0, 6).join(", ")}${placeholderFiles.length > 6 ? "…" : ""} — loja reprova app com placeholder visível`);
  }
  if (todoCount > 0) {
    add("info", "geral", `${todoCount} TODO/FIXME espalhados pelo código`);
  }
  const bigFiles = snapshot.tree.filter((i) => (i.size ?? 0) > 10_000_000);
  if (bigFiles.length > 0) {
    add("atencao", "geral", `${bigFiles.length} arquivo(s) acima de 10 MB no repo (ex.: ${bigFiles[0]?.path}) — incha o app e o clone`);
  }

  // ---- mobile: Expo / React Native ----
  const versions: { onde: string; versao: string }[] = [];
  if (typeof pkg?.version === "string") versions.push({ onde: "package.json", versao: pkg.version });
  if (isExpo || isReactNative) {
    const appJsonFile = findFile(snapshot, (p) => /(^|\/)app\.json$/.test(p));
    const appJson = appJsonFile ? parseJsonSafe(appJsonFile.content) : null;
    const expo = (appJson?.expo as Record<string, unknown> | undefined) ?? appJson;
    if (!appJson && !treeHas(snapshot, (p) => /app\.config\.(js|ts)$/.test(p))) {
      add("erro", "mobile", "projeto Expo/RN sem app.json nem app.config — sem nome, ícone e bundle id o build de loja não sai");
    } else if (expo) {
      const name = expo.name;
      const slug = expo.slug;
      const version = expo.version;
      if (typeof version === "string") versions.push({ onde: "app.json", versao: version });
      if (!name || !slug) add("atencao", "mobile", "app.json sem name/slug completos");
      if (!version) add("atencao", "mobile", "app.json sem version — a loja exige versão nova a cada envio");
      const icon = typeof expo.icon === "string" ? expo.icon.replace(/^\.\//, "") : null;
      if (!icon) {
        add("erro", "mobile", "app.json sem icon — App Store e Google Play exigem ícone (1024×1024)");
      } else if (!treeHas(snapshot, (p) => p === icon || p.endsWith(`/${icon}`))) {
        add("erro", "mobile", `ícone declarado no app.json (${icon}) não existe no repo`);
      } else {
        add("ok", "mobile", `ícone declarado e presente (${icon})`);
      }
      if (!expo.splash && !treeHas(snapshot, (p) => /splash/i.test(p))) {
        add("info", "mobile", "sem splash screen configurada");
      }
      const ios = expo.ios as Record<string, unknown> | undefined;
      const android = expo.android as Record<string, unknown> | undefined;
      if (!ios?.bundleIdentifier) {
        add("atencao", "mobile", "app.json sem ios.bundleIdentifier — precisa para App Store/TestFlight");
      }
      if (!android?.package) {
        add("atencao", "mobile", "app.json sem android.package — precisa para Google Play");
      }
      const permissions = Array.isArray(android?.permissions)
        ? (android.permissions as unknown[]).map(String)
        : [];
      const dangerous = permissions.filter((p) =>
        DANGEROUS_ANDROID_PERMISSIONS.some((d) => p.toUpperCase().endsWith(d)),
      );
      if (dangerous.length > 0) {
        add("atencao", "mobile", `permissões sensíveis no app.json (${dangerous.join(", ")}) — cada uma precisa de justificativa na Play e texto de uso no iOS`);
      }
    }
    if (isExpo && !treeHas(snapshot, (p) => /(^|\/)eas\.json$/.test(p))) {
      add("info", "mobile", "sem eas.json — build/submit pela nuvem (EAS) ainda não está configurado");
    }
  }

  // ---- mobile: Android nativo ----
  if (isAndroid) {
    const manifest = findFile(snapshot, (p) => /AndroidManifest\.xml$/.test(p));
    if (manifest) {
      const perms = [...manifest.content.matchAll(/android\.permission\.([A-Z_]+)/g)].map(
        (m) => m[1] ?? "",
      );
      const dangerous = [...new Set(perms.filter((p) => DANGEROUS_ANDROID_PERMISSIONS.includes(p)))];
      if (dangerous.length > 0) {
        add("atencao", "mobile", `AndroidManifest pede permissões sensíveis (${dangerous.join(", ")}) — a Play pede declaração de uso e pode exigir vídeo demonstrando`);
      } else if (perms.length > 0) {
        add("ok", "mobile", `AndroidManifest com ${perms.length} permissão(ões), nenhuma das sensíveis clássicas`);
      }
      if (/usesCleartextTraffic\s*=\s*"true"/.test(manifest.content)) {
        add("atencao", "mobile", "AndroidManifest com usesCleartextTraffic=true (HTTP sem criptografia) — a Play pode barrar");
      }
      if (/android:debuggable\s*=\s*"true"/.test(manifest.content)) {
        add("erro", "mobile", "AndroidManifest com android:debuggable=true — build de produção não pode ir assim");
      }
    }
    const gradleFile = snapshot.files.find(
      (f) => /build\.gradle(\.kts)?$/.test(f.path) && /version(Name|Code)/.test(f.content),
    );
    if (gradleFile) {
      const versionName = /versionName\s*[= ]\s*["']([^"']+)["']/.exec(gradleFile.content)?.[1];
      const versionCode = /versionCode\s*[= ]\s*(\d+)/.exec(gradleFile.content)?.[1];
      const targetSdk = /targetSdk(?:Version)?\s*[= ]\s*(\d+)/.exec(gradleFile.content)?.[1];
      if (versionName) versions.push({ onde: "build.gradle", versao: versionName });
      if (!versionCode) add("atencao", "mobile", "build.gradle sem versionCode legível — a Play exige versionCode maior a cada envio");
      if (targetSdk && Number(targetSdk) < 34) {
        add("atencao", "mobile", `targetSdk ${targetSdk} no build.gradle — a Play exige target recente para enviar/atualizar (confere o mínimo atual no Play Console)`);
      }
    }
  }

  // ---- mobile: iOS nativo ----
  if (isIos) {
    const plist = findFile(snapshot, (p) => /(^|\/)Info\.plist$/.test(p));
    if (plist) {
      const usageKeys = [...plist.content.matchAll(/<key>(NS[A-Za-z]+UsageDescription)<\/key>/g)].map(
        (m) => m[1] ?? "",
      );
      if (usageKeys.length > 0) {
        add("ok", "mobile", `Info.plist com textos de uso: ${[...new Set(usageKeys)].join(", ")}`);
      } else {
        add("info", "mobile", "Info.plist sem nenhum NS*UsageDescription — se o app usa câmera/localização/microfone, a Apple reprova sem o texto");
      }
    }
    if (!treeHas(snapshot, (p) => /PrivacyInfo\.xcprivacy$/.test(p))) {
      add("atencao", "mobile", "sem PrivacyInfo.xcprivacy — a Apple exige o manifesto de privacidade para APIs de razão requerida e SDKs comuns");
    } else {
      add("ok", "mobile", "PrivacyInfo.xcprivacy presente");
    }
    const pbxproj = findFile(snapshot, (p) => /project\.pbxproj$/.test(p));
    if (pbxproj) {
      const marketing = /MARKETING_VERSION\s*=\s*([^;]+);/.exec(pbxproj.content)?.[1]?.trim();
      if (marketing) versions.push({ onde: "projeto iOS", versao: marketing });
      if (!/PRODUCT_BUNDLE_IDENTIFIER\s*=/.test(pbxproj.content)) {
        add("atencao", "mobile", "projeto iOS sem PRODUCT_BUNDLE_IDENTIFIER legível");
      }
    }
  }

  // ---- lojas ----
  if (isMobile) {
    const privacyMention = snapshot.files.some((f) =>
      /privacy|privacidade/i.test(f.path) ||
      /pol[ií]tica de privacidade|privacy policy/i.test(f.content),
    );
    if (!privacyMention) {
      add("erro", "lojas", "nenhuma política de privacidade encontrada no repo — App Store e Google Play exigem URL pública dela");
    } else {
      add("ok", "lojas", "política de privacidade mencionada/presente no repo (confere se a URL pública está no ar)");
    }
    const metadataFiles = paths.filter((p) =>
      /(^|\/)(fastlane\/metadata|store|metadata)\//i.test(p),
    );
    if (metadataFiles.length === 0) {
      add("info", "lojas", "sem pasta de metadados da loja no repo (fastlane/metadata, store/…) — descrição, palavras-chave e novidades vivem só no console");
    } else {
      add("ok", "lojas", `${metadataFiles.length} arquivo(s) de metadados da loja no repo`);
    }
    const screenshots = paths.filter(
      (p) => /screenshot/i.test(p) && /\.(png|jpe?g)$/i.test(p),
    );
    if (screenshots.length === 0) {
      add("info", "lojas", "nenhuma captura de tela (screenshots/) no repo — as duas lojas exigem capturas nos tamanhos certos");
    } else {
      add("ok", "lojas", `${screenshots.length} captura(s) de tela no repo`);
    }
    if (!treeHas(snapshot, (p) => /(changelog|whatsnew|what-s-new)/i.test(p))) {
      add("info", "lojas", "sem changelog/whatsnew no repo — o texto de “novidades” de cada versão fica manual");
    }
  }

  // ---- versões batendo? ----
  const distinctVersions = [...new Set(versions.map((v) => v.versao))];
  if (distinctVersions.length > 1) {
    add(
      "atencao",
      "geral",
      `versões divergentes: ${versions.map((v) => `${v.onde}=${v.versao}`).join(", ")} — alinha antes de enviar para a loja`,
    );
  } else if (versions.length > 1) {
    add("ok", "geral", `versão ${distinctVersions[0]} consistente em ${versions.map((v) => v.onde).join(", ")}`);
  }

  if (isWeb && !isMobile) {
    const index = findFile(snapshot, (p) => /(^|\/)index\.html$/.test(p));
    if (index) {
      if (!/<title>[^<]{2,}<\/title>/i.test(index.content)) {
        add("atencao", "web", "index.html sem <title> decente");
      }
      if (!/name=["']viewport["']/i.test(index.content)) {
        add("atencao", "web", "index.html sem meta viewport — quebra no celular");
      }
      if (!/name=["']description["']/i.test(index.content)) {
        add("info", "web", "index.html sem meta description");
      }
    }
  }

  // ---- relatório ----
  const focoNorm = foco.toLowerCase();
  const sectionFilter: Record<string, string[] | null> = {
    tudo: null,
    geral: ["geral", "web"],
    seguranca: ["segurança"],
    segurança: ["segurança"],
    mobile: ["mobile", "lojas"],
    lojas: ["lojas", "mobile"],
    loja: ["lojas", "mobile"],
  };
  const allowed = sectionFilter[focoNorm] ?? null;
  const shown = allowed ? checks.filter((c) => allowed.includes(c.section)) : checks;
  const icon: Record<CheckLevel, string> = {
    erro: "Erro",
    atencao: "Aviso",
    ok: "OK",
    info: "Info",
  };
  const count = (level: CheckLevel) => shown.filter((c) => c.level === level).length;
  const lines: string[] = [
    `Preflight de ${snapshot.repo} (branch ${snapshot.branch}): ${paths.length} arquivos no repo, ${snapshot.files.length} de texto lidos${snapshot.skipped > 0 ? `, ${snapshot.skipped} fora do teto de leitura` : ""}${snapshot.truncated ? " (árvore truncada pelo GitHub — repo gigante)" : ""}.`,
    `Stack detectada: ${stacks.length > 0 ? stacks.join(" + ") : "não reconhecida (projeto genérico)"}.`,
    `Resultado: ${count("erro")} bloqueio(s), ${count("atencao")} atenção(ões), ${count("ok")} ok, ${count("info")} observação(ões).`,
    "",
  ];
  const order: CheckLevel[] = ["erro", "atencao", "ok", "info"];
  for (const level of order) {
    for (const check of shown.filter((c) => c.level === level)) {
      lines.push(`${icon[level]} [${check.section}] ${check.text}`);
    }
  }
  if (focoNorm === "mobile" && !isMobile) {
    lines.push("", "Info: Não detectei stack mobile neste repo (Expo/RN/Android/iOS/Flutter) — as checagens de loja não se aplicam aqui.");
  }
  lines.push(
    "",
    "Isto é checagem sobre os arquivos do repo, feita aqui no aparelho: não compila o app, não fala com App Store Connect/Play Console e não garante aprovação. O que falta para enviar de verdade (contas de desenvolvedor, assinatura, build, upload) continua precisando das contas do usuário e, no iOS, de Mac ou build na nuvem.",
  );
  return lines.join("\n");
}

// ---------- caixa isolada (sandbox) ----------
//
// Web Worker descartável: sem DOM, sem localStorage (logo, sem as
// chaves do OpenRouter/GitHub/connectors), sem IndexedDB. O script
// enxerga um sistema de arquivos virtual (/extensao/<slug>/… e
// /projeto/…) e NÃO tem rede: script de extensão com acesso ao
// código do projeto não pode mandar nada para fora. API pública é
// pela ferramenta http_requisicao, mediada e visível.
// Arquivo escrito na caixa NÃO vai direto para o repo: volta para o
// modelo, que salva com github_commit_files se o usuário pediu.

export interface SandboxResult {
  ok: boolean;
  logs: string[];
  resultText: string;
  writtenFiles: { path: string; content: string }[];
  error: string | null;
  exitCode: number;
}

const SANDBOX_WORKER_SOURCE = String.raw`
'use strict';
var __logs = [];
var __logChars = 0;
var __files = {};
var __written = {};
var __dirs = {};
var __cwd = '/projeto';
var __args = [];
var __entrada = '';
var __moduleCache = {};
var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function __fmt(v) {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (v instanceof Error) return v.stack || v.message;
  try {
    var s = JSON.stringify(v, function (k, val) {
      if (typeof val === 'bigint') return String(val) + 'n';
      if (val instanceof Map) return Array.from(val.entries());
      if (val instanceof Set) return Array.from(val.values());
      if (typeof val === 'function') return '[função]';
      if (val instanceof Uint8Array) return '[bytes ' + val.length + ']';
      return val;
    }, 2);
    return s === undefined ? String(v) : s;
  } catch (e) {
    try { return String(v); } catch (e2) { return '[valor ilegível]'; }
  }
}
function __log(level, args) {
  var line = Array.prototype.map.call(args, __fmt).join(' ');
  if (level !== 'log') line = '[' + level + '] ' + line;
  if (__logs.length < 300 && __logChars < 40000) {
    __logs.push(line);
    __logChars += line.length;
  }
}
var __console = {
  log: function () { __log('log', arguments); },
  info: function () { __log('log', arguments); },
  debug: function () { __log('log', arguments); },
  warn: function () { __log('warn', arguments); },
  error: function () { __log('error', arguments); },
  dir: function (v) { __log('log', [v]); },
  table: function (v) { __log('log', [v]); },
  time: function () {},
  timeEnd: function () {},
  count: function () {},
  assert: function (c) { if (!c) __log('error', ['Assertion failed']); },
};
globalThis.console = __console;
try { globalThis.indexedDB = undefined; } catch (e) {}
try { globalThis.caches = undefined; } catch (e) {}
try { globalThis.BroadcastChannel = undefined; } catch (e) {}
// Sem rede dentro da caixa: script de extensão enxerga os arquivos do
// projeto, então NÃO pode falar com a internet (senão um pacote
// malicioso mandaria seu código privado para fora). Quem chama API é
// a ferramenta http_requisicao, mediada pelo modelo e visível no
// terminal — nunca o script sozinho.
function __noNetwork(what) {
  return function () {
    throw new Error(
      what + ' não existe na caixa isolada: script de extensão não acessa a rede (proteção do seu código). ' +
      'Se precisar de uma API pública, peça para o modelo usar a ferramenta http_requisicao.'
    );
  };
}
try { globalThis.fetch = __noNetwork('fetch'); } catch (e) {}
try { globalThis.XMLHttpRequest = __noNetwork('XMLHttpRequest'); } catch (e) {}
try { globalThis.WebSocket = __noNetwork('WebSocket'); } catch (e) {}
try { globalThis.EventSource = __noNetwork('EventSource'); } catch (e) {}
try { globalThis.importScripts = __noNetwork('importScripts'); } catch (e) {}
try {
  if (globalThis.navigator) globalThis.navigator.sendBeacon = __noNetwork('sendBeacon');
} catch (e) {}

// ----- Buffer mínimo -----
class __Buffer extends Uint8Array {
  toString(enc) {
    if (enc === 'hex') {
      var hex = '';
      for (var i = 0; i < this.length; i++) hex += this[i].toString(16).padStart(2, '0');
      return hex;
    }
    if (enc === 'base64') {
      var bin = '';
      for (var j = 0; j < this.length; j++) bin += String.fromCharCode(this[j]);
      return btoa(bin);
    }
    return new TextDecoder().decode(this);
  }
}
__Buffer.from = function (data, enc) {
  var bytes;
  if (typeof data === 'string') {
    if (enc === 'base64') {
      var bin = atob(data);
      bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else if (enc === 'hex') {
      bytes = new Uint8Array(Math.floor(data.length / 2));
      for (var j = 0; j < bytes.length; j++) bytes[j] = parseInt(data.substr(j * 2, 2), 16);
    } else {
      bytes = new TextEncoder().encode(data);
    }
  } else if (Array.isArray(data) || data instanceof Uint8Array) {
    bytes = Uint8Array.from(data);
  } else {
    bytes = new Uint8Array(0);
  }
  var b = new __Buffer(bytes.length);
  b.set(bytes);
  return b;
};
__Buffer.alloc = function (n) { return new __Buffer(n); };
__Buffer.concat = function (list) {
  var total = 0;
  list.forEach(function (b) { total += b.length; });
  var out = new __Buffer(total);
  var at = 0;
  list.forEach(function (b) { out.set(b, at); at += b.length; });
  return out;
};
__Buffer.isBuffer = function (v) { return v instanceof __Buffer; };
__Buffer.byteLength = function (s) { return new TextEncoder().encode(String(s)).length; };
globalThis.Buffer = __Buffer;

// ----- sha256 (para crypto.createHash) -----
function __sha256(ascii) {
  function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
  var maxWord = Math.pow(2, 32);
  var result = '';
  var words = [];
  var asciiBitLength = ascii.length * 8;
  var hash = (__sha256.h = __sha256.h || []);
  var k = (__sha256.k = __sha256.k || []);
  var primeCounter = k.length;
  var isComposite = {};
  for (var candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (var j = 0; j < ascii.length; j++) {
    var code = ascii.charCodeAt(j);
    if (code >> 8) return __sha256(unescape(encodeURIComponent(arguments[0])));
    words[j >> 2] |= code << (((3 - j) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;
  for (var block = 0; block < words.length;) {
    var w = words.slice(block, (block += 16));
    var oldHash = hash;
    hash = hash.slice(0, 8);
    for (var t = 0; t < 64; t++) {
      var w15 = w[t - 15], w2 = w[t - 2];
      var a = hash[0], e = hash[4];
      var temp1 =
        hash[7] +
        (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[t] +
        (w[t] =
          t < 16
            ? w[t]
            : (w[t - 16] +
                (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) +
                w[t - 7] +
                (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) |
              0);
      var temp2 =
        (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }
    for (var h = 0; h < 8; h++) hash[h] = (hash[h] + oldHash[h]) | 0;
  }
  for (var n = 0; n < 8; n++) {
    for (var b = 3; b + 1; b--) {
      var byte = (hash[n] >> (b * 8)) & 255;
      result += (byte < 16 ? '0' : '') + byte.toString(16);
    }
  }
  return result;
}

// ----- caminhos e arquivos virtuais -----
function __norm(p) {
  var parts = String(p).split('/');
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var seg = parts[i];
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return '/' + out.join('/');
}
function __resolve(p) {
  p = String(p);
  if (p.charAt(0) === '/') return __norm(p);
  return __norm(__cwd + '/' + p);
}
function __dirnameOf(p) {
  var abs = __norm(p);
  var at = abs.lastIndexOf('/');
  return at <= 0 ? '/' : abs.slice(0, at);
}
function __lookup(p) {
  var abs = __resolve(p);
  if (__files[abs] !== undefined) return abs;
  var rel = String(p).replace(/^\.?\//, '');
  var tries = ['/projeto/' + rel];
  var seen = {};
  Object.keys(__files).forEach(function (key) {
    var m = /^\/extensao\/([^/]+)\//.exec(key);
    if (m && !seen[m[1]]) {
      seen[m[1]] = true;
      tries.push('/extensao/' + m[1] + '/' + rel);
    }
  });
  for (var i = 0; i < tries.length; i++) {
    var candidate = __norm(tries[i]);
    if (__files[candidate] !== undefined) return candidate;
  }
  return null;
}
function __isDir(abs) {
  if (abs === '/' || __dirs[abs]) return true;
  var prefix = abs + '/';
  var keys = Object.keys(__files);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf(prefix) === 0) return true;
  }
  return false;
}
function __enoent(p) {
  var err = new Error('ENOENT: arquivo/pasta não existe na caixa isolada: ' + p + ' (arquivos do projeto ficam em /projeto/, os da extensão em /extensao/)');
  err.code = 'ENOENT';
  return err;
}
var __path = {
  sep: '/',
  delimiter: ':',
  normalize: function (p) { return __norm(p); },
  join: function () {
    return __norm(Array.prototype.slice.call(arguments).join('/'));
  },
  resolve: function () {
    var parts = Array.prototype.slice.call(arguments);
    var joined = parts.join('/');
    return joined.charAt(0) === '/' ? __norm(joined) : __norm(__cwd + '/' + joined);
  },
  dirname: function (p) { return __dirnameOf(p); },
  basename: function (p, ext) {
    var base = String(p).split('/').filter(Boolean).pop() || '';
    if (ext && base.slice(-ext.length) === ext) base = base.slice(0, -ext.length);
    return base;
  },
  extname: function (p) {
    var base = String(p).split('/').pop() || '';
    var at = base.lastIndexOf('.');
    return at > 0 ? base.slice(at) : '';
  },
  isAbsolute: function (p) { return String(p).charAt(0) === '/'; },
  relative: function (from, to) {
    var a = __resolve(from).split('/').filter(Boolean);
    var b = __resolve(to).split('/').filter(Boolean);
    var i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    var out = [];
    for (var j = i; j < a.length; j++) out.push('..');
    return out.concat(b.slice(i)).join('/');
  },
  parse: function (p) {
    var dir = __dirnameOf(p);
    var base = __path.basename(p);
    var ext = __path.extname(p);
    return { root: '/', dir: dir, base: base, ext: ext, name: base.slice(0, base.length - ext.length) };
  },
  format: function (o) { return __norm((o.dir || '/') + '/' + (o.base || (o.name || '') + (o.ext || ''))); },
};
var __fs = {
  existsSync: function (p) {
    var abs = __lookup(p);
    return abs !== null || __isDir(__resolve(p));
  },
  readFileSync: function (p, enc) {
    var abs = __lookup(p);
    if (abs === null) throw __enoent(p);
    var content = __files[abs];
    var encoding = typeof enc === 'string' ? enc : enc && enc.encoding;
    return encoding ? content : __Buffer.from(content);
  },
  writeFileSync: function (p, data) {
    var abs = __resolve(p);
    var content = data instanceof Uint8Array ? new TextDecoder().decode(data) : String(data);
    __files[abs] = content;
    __written[abs] = content;
  },
  appendFileSync: function (p, data) {
    var abs = __resolve(p);
    var prev = __files[abs] || '';
    var content = prev + (data instanceof Uint8Array ? new TextDecoder().decode(data) : String(data));
    __files[abs] = content;
    __written[abs] = content;
  },
  readdirSync: function (p, opts) {
    var abs = __resolve(p);
    if (!__isDir(abs)) throw __enoent(p);
    var prefix = abs === '/' ? '/' : abs + '/';
    var names = {};
    Object.keys(__files).concat(Object.keys(__dirs)).forEach(function (key) {
      if (key.indexOf(prefix) === 0) {
        var rest = key.slice(prefix.length);
        var name = rest.split('/')[0];
        if (name) names[name] = rest.indexOf('/') !== -1 || __dirs[prefix + name] === true;
      }
    });
    var list = Object.keys(names).sort();
    if (opts && opts.withFileTypes) {
      return list.map(function (name) {
        var isDir = names[name];
        return {
          name: name,
          isDirectory: function () { return isDir; },
          isFile: function () { return !isDir; },
        };
      });
    }
    return list;
  },
  statSync: function (p) {
    var abs = __lookup(p);
    var resolved = __resolve(p);
    if (abs === null && !__isDir(resolved)) throw __enoent(p);
    var isDir = abs === null;
    return {
      isDirectory: function () { return isDir; },
      isFile: function () { return !isDir; },
      size: isDir ? 0 : __files[abs].length,
      mtime: new Date(),
      ctime: new Date(),
      atime: new Date(),
    };
  },
  mkdirSync: function (p) {
    __dirs[__resolve(p)] = true;
  },
  unlinkSync: function (p) {
    var abs = __lookup(p);
    if (abs === null) throw __enoent(p);
    delete __files[abs];
    delete __written[abs];
  },
  rmSync: function (p) {
    var abs = __resolve(p);
    Object.keys(__files).forEach(function (key) {
      if (key === abs || key.indexOf(abs + '/') === 0) {
        delete __files[key];
        delete __written[key];
      }
    });
    delete __dirs[abs];
  },
  renameSync: function (from, to) {
    var abs = __lookup(from);
    if (abs === null) throw __enoent(from);
    var dest = __resolve(to);
    __files[dest] = __files[abs];
    __written[dest] = __files[abs];
    delete __files[abs];
    delete __written[abs];
  },
  copyFileSync: function (from, to) {
    var abs = __lookup(from);
    if (abs === null) throw __enoent(from);
    var dest = __resolve(to);
    __files[dest] = __files[abs];
    __written[dest] = __files[abs];
  },
  accessSync: function (p) {
    if (!__fs.existsSync(p)) throw __enoent(p);
  },
  realpathSync: function (p) {
    return __lookup(p) || __resolve(p);
  },
  createReadStream: function () {
    throw new Error('createReadStream não existe na caixa isolada — usa readFileSync');
  },
  createWriteStream: function () {
    throw new Error('createWriteStream não existe na caixa isolada — usa writeFileSync');
  },
};
__fs.lstatSync = __fs.statSync;
__fs.promises = {
  readFile: async function (p, enc) { return __fs.readFileSync(p, enc); },
  writeFile: async function (p, data) { return __fs.writeFileSync(p, data); },
  appendFile: async function (p, data) { return __fs.appendFileSync(p, data); },
  readdir: async function (p, opts) { return __fs.readdirSync(p, opts); },
  stat: async function (p) { return __fs.statSync(p); },
  lstat: async function (p) { return __fs.statSync(p); },
  mkdir: async function (p) { return __fs.mkdirSync(p); },
  unlink: async function (p) { return __fs.unlinkSync(p); },
  rm: async function (p) { return __fs.rmSync(p); },
  rename: async function (a, b) { return __fs.renameSync(a, b); },
  copyFile: async function (a, b) { return __fs.copyFileSync(a, b); },
  access: async function (p) { return __fs.accessSync(p); },
};

// ----- módulos embutidos (shims) -----
var __process = {
  argv: ['node', 'codigo'],
  env: {},
  platform: 'browser',
  arch: 'wasm',
  version: 'kaname-sandbox',
  pid: 1,
  cwd: function () { return __cwd; },
  exit: function (code) {
    var err = new Error('process.exit(' + (code || 0) + ')');
    err.__kcExit = code || 0;
    throw err;
  },
  stdout: { write: function (s) { __log('log', [String(s).replace(/\n$/, '')]); return true; } },
  stderr: { write: function (s) { __log('error', [String(s).replace(/\n$/, '')]); return true; } },
  nextTick: function (fn) { queueMicrotask(fn); },
  on: function () { return __process; },
  once: function () { return __process; },
  emitWarning: function (m) { __log('warn', [m]); },
  hrtime: function () { return [0, 0]; },
};
class __EventEmitter {
  constructor() { this._handlers = {}; }
  on(ev, fn) { (this._handlers[ev] = this._handlers[ev] || []).push(fn); return this; }
  once(ev, fn) {
    var self = this;
    var wrapped = function () { self.off(ev, wrapped); fn.apply(null, arguments); };
    return this.on(ev, wrapped);
  }
  off(ev, fn) {
    this._handlers[ev] = (this._handlers[ev] || []).filter(function (f) { return f !== fn; });
    return this;
  }
  emit(ev) {
    var args = Array.prototype.slice.call(arguments, 1);
    (this._handlers[ev] || []).forEach(function (fn) { fn.apply(null, args); });
    return true;
  }
}
var __builtins = {
  fs: __fs,
  'fs/promises': __fs.promises,
  path: __path,
  os: {
    platform: function () { return 'browser'; },
    arch: function () { return 'wasm'; },
    homedir: function () { return '/projeto'; },
    tmpdir: function () { return '/tmp'; },
    hostname: function () { return 'kaname-code'; },
    EOL: '\n',
    cpus: function () { return [{}]; },
    totalmem: function () { return 0; },
    freemem: function () { return 0; },
    userInfo: function () { return { username: 'kaname' }; },
  },
  util: {
    promisify: function (fn) {
      return function () {
        var args = Array.prototype.slice.call(arguments);
        return new Promise(function (resolve, reject) {
          fn.apply(null, args.concat([function (err, val) { err ? reject(err) : resolve(val); }]));
        });
      };
    },
    format: function () {
      var args = Array.prototype.slice.call(arguments);
      var fmt = String(args.shift() || '');
      return fmt.replace(/%[sdj%]/g, function (token) {
        if (token === '%%') return '%';
        var val = args.shift();
        return token === '%j' ? __fmt(val) : String(val);
      }) + (args.length ? ' ' + args.map(__fmt).join(' ') : '');
    },
    inspect: function (v) { return __fmt(v); },
    types: { isDate: function (v) { return v instanceof Date; } },
  },
  events: { EventEmitter: __EventEmitter },
  assert: Object.assign(
    function (value, message) { if (!value) throw new Error(message || 'Assertion failed'); },
    {
      ok: function (value, message) { if (!value) throw new Error(message || 'Assertion failed'); },
      equal: function (a, b, message) { if (a != b) throw new Error(message || (__fmt(a) + ' != ' + __fmt(b))); },
      strictEqual: function (a, b, message) { if (a !== b) throw new Error(message || (__fmt(a) + ' !== ' + __fmt(b))); },
      deepStrictEqual: function (a, b, message) {
        if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(message || 'deepStrictEqual falhou');
      },
    }
  ),
  crypto: {
    randomUUID: function () { return crypto.randomUUID(); },
    randomBytes: function (n) { return __Buffer.from(crypto.getRandomValues(new Uint8Array(n))); },
    createHash: function (algo) {
      if (String(algo).toLowerCase() !== 'sha256') {
        throw new Error('createHash(' + algo + ') não existe na caixa isolada (só sha256) — usa crypto.subtle.digest para o resto');
      }
      var data = '';
      return {
        update: function (chunk) {
          data += chunk instanceof Uint8Array ? new TextDecoder().decode(chunk) : String(chunk);
          return this;
        },
        digest: function (enc) {
          var hex = __sha256(data);
          if (enc === 'hex' || !enc) return enc ? hex : __Buffer.from(hex, 'hex');
          if (enc === 'base64') return __Buffer.from(hex, 'hex').toString('base64');
          return hex;
        },
      };
    },
  },
  url: { URL: URL, URLSearchParams: URLSearchParams, pathToFileURL: function (p) { return new URL('file://' + __resolve(p)); } },
  querystring: {
    parse: function (s) { return Object.fromEntries(new URLSearchParams(s)); },
    stringify: function (o) { return new URLSearchParams(o).toString(); },
  },
  timers: { setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval },
  buffer: { Buffer: __Buffer },
  process: __process,
};

// ----- import/export simples -> require/module.exports -----
function __transform(code, isCodigo) {
  var exported = [];
  var out = String(code).replace(/^#!.*\n/, '');
  out = out.replace(/^\s*import\s+([A-Za-z_$][\w$]*)\s*,\s*\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?/gm, function (m, def, named, mod) {
    return 'const ' + def + ' = (() => { const m = require(' + JSON.stringify(mod) + '); return m && m.default !== undefined ? m.default : m; })(); const {' + named.replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2') + '} = require(' + JSON.stringify(mod) + ');';
  });
  out = out.replace(/^\s*import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?/gm, 'const $1 = require("$2");');
  out = out.replace(/^\s*import\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?/gm, function (m, named, mod) {
    return 'const {' + named.replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2') + '} = require(' + JSON.stringify(mod) + ');';
  });
  out = out.replace(/^\s*import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?/gm, 'const $1 = (() => { const m = require("$2"); return m && m.default !== undefined ? m.default : m; })();');
  out = out.replace(/^\s*import\s+['"]([^'"]+)['"];?/gm, 'require("$1");');
  out = out.replace(/^\s*export\s+default\s+(function|class)\s+([A-Za-z_$][\w$]*)/gm, function (m, kind, name) {
    exported.push('module.exports = ' + name + ';');
    return kind + ' ' + name;
  });
  out = out.replace(/^\s*export\s+default\s+/gm, isCodigo ? 'return ' : 'module.exports = ');
  out = out.replace(/^\s*export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm, function (m, kind, name) {
    exported.push('exports.' + name + ' = ' + name + ';');
    return kind + ' ' + name;
  });
  out = out.replace(/^\s*export\s+\{([^}]*)\};?/gm, function (m, named) {
    return named.split(',').map(function (part) {
      var pieces = part.trim().split(/\s+as\s+/);
      if (!pieces[0]) return '';
      return 'exports.' + (pieces[1] || pieces[0]) + ' = ' + pieces[0] + ';';
    }).join(' ');
  });
  if (exported.length && !isCodigo) out += '\n' + exported.join('\n');
  return out;
}

function __evalModule(absPath) {
  if (__moduleCache[absPath]) return __moduleCache[absPath].exports;
  var code = __files[absPath];
  if (/\.json$/i.test(absPath)) {
    var parsed = JSON.parse(code);
    __moduleCache[absPath] = { exports: parsed };
    return parsed;
  }
  var module = { exports: {} };
  __moduleCache[absPath] = module;
  var fn = new Function(
    'module', 'exports', 'require', '__dirname', '__filename', 'process', 'console', 'Buffer',
    __transform(code, false)
  );
  fn(module, module.exports, __makeRequire(__dirnameOf(absPath)), __dirnameOf(absPath), absPath, __process, __console, __Buffer);
  return module.exports;
}

function __makeRequire(dir) {
  return function (request) {
    var name = String(request).replace(/^node:/, '');
    if (__builtins[name]) return __builtins[name];
    var candidates = [];
    if (name.charAt(0) === '.' || name.charAt(0) === '/') {
      var base = name.charAt(0) === '/' ? __norm(name) : __norm(dir + '/' + name);
      candidates = [base, base + '.js', base + '.mjs', base + '.json', base + '/index.js'];
    } else {
      var pkgBase = '/projeto/node_modules/' + name;
      var pkgJsonPath = pkgBase + '/package.json';
      if (__files[pkgJsonPath] !== undefined) {
        try {
          var pkg = JSON.parse(__files[pkgJsonPath]);
          if (pkg.main) candidates.push(__norm(pkgBase + '/' + pkg.main));
        } catch (e) {}
      }
      candidates.push(pkgBase + '/index.js', pkgBase + '.js', '/extensao/node_modules/' + name + '/index.js');
    }
    for (var i = 0; i < candidates.length; i++) {
      if (__files[candidates[i]] !== undefined) return __evalModule(candidates[i]);
    }
    throw new Error(
      'Cannot find module ' + JSON.stringify(request) +
      ' — a caixa isolada não instala pacotes npm nem roda binário de computador. ' +
      'Usa só o que já está no pacote/projeto e os módulos embutidos (fs, path, os, util, crypto, events, assert, url). Rede não existe na caixa isolada.'
    );
  };
}

self.onmessage = async function (ev) {
  var msg = ev.data || {};
  __files = msg.files || {};
  __written = {};
  __dirs = {};
  __moduleCache = {};
  __logs = [];
  __logChars = 0;
  __cwd = msg.cwd || '/projeto';
  __args = msg.args || [];
  __entrada = msg.entrada || '';
  __process.argv = ['node', msg.scriptPath || 'codigo'].concat(__args.map(String));
  globalThis.args = __args;
  globalThis.entrada = __entrada;
  globalThis.arquivos = __files;
  globalThis.fs = __fs;
  globalThis.path = __path;
  globalThis.process = __process;
  globalThis.require = __makeRequire(__cwd);
  var result;
  var exitCode = 0;
  var error = null;
  try {
    if (msg.mode === 'script') {
      var abs = __lookup(msg.scriptPath);
      if (abs === null) throw __enoent(msg.scriptPath);
      var module = { exports: {} };
      __moduleCache[abs] = module;
      var fn = new AsyncFunction(
        'module', 'exports', 'require', '__dirname', '__filename', 'process', 'console', 'Buffer',
        __transform(__files[abs], false)
      );
      await fn(module, module.exports, __makeRequire(__dirnameOf(abs)), __dirnameOf(abs), abs, __process, __console, __Buffer);
      result = module.exports;
      if (result && typeof result === 'object' && Object.keys(result).length === 0) result = undefined;
    } else {
      var run = new AsyncFunction(__transform(msg.code || '', true));
      result = await run();
    }
  } catch (e) {
    if (e && e.__kcExit !== undefined) {
      exitCode = e.__kcExit;
      if (exitCode !== 0) error = 'terminou com process.exit(' + exitCode + ')';
    } else {
      error = (e && e.stack) || String(e);
    }
  }
  var written = Object.keys(__written).map(function (p) {
    return { path: p, content: __written[p] };
  });
  self.postMessage({
    ok: !error,
    logs: __logs,
    result: result === undefined ? '' : __fmt(result),
    written: written,
    error: error,
    exitCode: exitCode,
  });
};
`;

export interface SandboxRequest {
  mode: "codigo" | "script";
  code?: string;
  scriptPath?: string;
  args?: string[];
  entrada?: string;
  /** Sistema de arquivos virtual: caminho absoluto -> conteúdo. */
  files: Record<string, string>;
  cwd: string;
  timeoutMs?: number;
}

/** Roda código/script na caixa isolada e devolve logs, retorno e arquivos escritos. */
export function runInSandbox(request: SandboxRequest): Promise<SandboxResult> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      const blob = new Blob([SANDBOX_WORKER_SOURCE], { type: "text/javascript" });
      worker = new Worker(URL.createObjectURL(blob));
    } catch (err) {
      resolve({
        ok: false,
        logs: [],
        resultText: "",
        writtenFiles: [],
        error: `não consegui abrir a caixa isolada neste navegador: ${err instanceof Error ? err.message : "erro desconhecido"}`,
        exitCode: 1,
      });
      return;
    }
    const timeoutMs = request.timeoutMs ?? 25_000;
    let settled = false;
    const finish = (result: SandboxResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({
        ok: false,
        logs: [],
        resultText: "",
        writtenFiles: [],
        error: `tempo esgotado na caixa isolada (${Math.round(timeoutMs / 1000)}s) — o código foi interrompido. Divide a tarefa ou evita loop/rede lenta.`,
        exitCode: 1,
      });
    }, timeoutMs);
    worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data as {
        ok: boolean;
        logs: string[];
        result: string;
        written: { path: string; content: string }[];
        error: string | null;
        exitCode: number;
      };
      finish({
        ok: data.ok,
        logs: data.logs ?? [],
        resultText: data.result ?? "",
        writtenFiles: data.written ?? [],
        error: data.error,
        exitCode: data.exitCode ?? 0,
      });
    };
    worker.onerror = (ev) => {
      finish({
        ok: false,
        logs: [],
        resultText: "",
        writtenFiles: [],
        error: `erro na caixa isolada: ${ev.message || "falha desconhecida"}`,
        exitCode: 1,
      });
    };
    worker.postMessage({
      mode: request.mode,
      code: request.code ?? "",
      scriptPath: request.scriptPath ?? "",
      args: request.args ?? [],
      entrada: request.entrada ?? "",
      files: request.files,
      cwd: request.cwd,
    });
  });
}

// ---------- ferramentas destravadas pela extensão ativa ----------

export const EXT_RUNTIME_TOOL_NAMES = new Set([
  "carregar_parte_extensao",
  "executar_script_extensao",
  "analisar_projeto",
  // executar_codigo e http_requisicao viraram ferramentas principais
  // do agente (lib/agentTools.ts), valendo nas duas abas — aqui elas
  // não se repetem para o modelo não receber nome duplicado.
]);

function inventoryLine(active: Extension[]): string {
  return active
    .map((ext) => {
      const summary = capabilitiesSummary(analyzeExtension(ext));
      return `${SIGIL[ext.kind]}${ext.slug}${summary ? ` (${summary})` : ""}`;
    })
    .join("; ");
}

/** Ferramentas de execução que plugin/skill ativo entrega ao modelo. */
export function buildExtRuntimeTools(
  active: Extension[],
  hasRepo: boolean,
): ToolDef[] {
  if (active.length === 0) return [];
  const inventory = inventoryLine(active);
  const tools: ToolDef[] = [
    {
      type: "function",
      function: {
        name: "carregar_parte_extensao",
        description: `[extensões ativas: ${inventory}] Carrega uma parte do pacote na hora certa: uma skill interna (tipo="skill"), um comando (tipo="comando", com argumentos) ou um agente (tipo="agente"). Use antes de cada etapa de um pacote grande — é assim que pacote com dezenas de skills funciona sem despejar tudo no contexto. Devolve as instruções daquela parte e os arquivos vizinhos dela.`,
        parameters: {
          type: "object",
          properties: {
            extensao: { type: "string", description: "slug da extensão ativa, sem @ ou &" },
            tipo: { type: "string", enum: ["skill", "comando", "agente"], description: "que parte carregar" },
            nome: { type: "string", description: "nome da skill interna/comando/agente (como aparece no inventário)" },
            argumentos: { type: "string", description: "argumentos do comando (substituem $ARGUMENTS), quando tipo=comando" },
          },
          required: ["extensao", "tipo", "nome"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "executar_script_extensao",
        description: `[extensões ativas: ${inventory}] Executa DE VERDADE um script JavaScript do pacote numa caixa isolada no aparelho (sem suas chaves), com os arquivos da extensão em /extensao/<slug>/ e ${hasRepo ? "os arquivos do repo deste chat em /projeto/" : "sem repo escolhido (escolha em + → escolher repo para o script enxergar o projeto)"}. Script Python/shell/CLI de computador não roda aqui — a ferramenta explica e você entrega o comando exato, sem fingir que rodou.`,
        parameters: {
          type: "object",
          properties: {
            extensao: { type: "string", description: "slug da extensão ativa, sem @ ou &" },
            script: { type: "string", description: "caminho do script dentro do pacote (como aparece no inventário)" },
            argumentos: {
              type: "array",
              items: { type: "string" },
              description: "argumentos de linha de comando (process.argv[2…])",
            },
            entrada: { type: "string", description: "texto de entrada disponível para o script como global `entrada`" },
          },
          required: ["extensao", "script"],
        },
      },
    },
  ];
  if (hasRepo) {
    tools.push({
      type: "function",
      function: {
        name: "analisar_projeto",
        description: `[extensões ativas] Preflight determinístico do repositório deste chat, lendo os arquivos de verdade: segredos commitados,.gitignore, placeholders, config de app mobile (Expo/app.json, AndroidManifest, Info.plist, privacidade), metadados de loja (política de privacidade, screenshots, changelog) e versões divergentes. Use antes de dizer que um app está pronto para enviar, e para conferir o que falta — não invente o resultado das checagens.`,
        parameters: {
          type: "object",
          properties: {
            foco: {
              type: "string",
              enum: ["tudo", "geral", "seguranca", "mobile", "lojas"],
              description: "recorte do relatório (padrão: tudo)",
            },
          },
          required: [],
        },
      },
    });
  }
  return tools;
}

export interface ExtRuntimeDeps {
  active: Extension[];
  repo: string | null;
  branch: string;
  ghToken: string | null;
  note: (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void;
}

const RESULT_CAP = 14_000;

function capText(text: string, cap: number = RESULT_CAP): string {
  return text.length > cap
    ? `${text.slice(0, cap)}\n\n[…cortado pelo Kaname Code: ${text.length.toLocaleString("pt-BR")} caracteres no total]`
    : text;
}

function parseArgs(call: ToolCall): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(call.arguments || "{}") as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return null;
  }
}

/** Executor das ferramentas de extensão (uma instância por mensagem). */
export function createExtRuntimeRunner(
  deps: ExtRuntimeDeps,
): (call: ToolCall) => Promise<string> {
  const capsById = new Map<number, ExtCapabilities>(
    deps.active.map((ext) => [ext.id, analyzeExtension(ext)]),
  );
  let snapshotPromise: Promise<ProjectSnapshot> | null = null;
  const loadSnapshot = (): Promise<ProjectSnapshot> => {
    if (!deps.repo) {
      return Promise.reject(
        new Error("nenhum repo escolhido neste chat — escolha em + → escolher repo"),
      );
    }
    snapshotPromise ??= loadProjectSnapshot(deps.repo, deps.branch, deps.ghToken);
    return snapshotPromise;
  };

  const findExtension = (raw: unknown): Extension | undefined => {
    const slug = String(raw ?? "").replace(/^[@&]/, "").trim().toLowerCase();
    return (
      deps.active.find((e) => e.slug === slug) ??
      (deps.active.length === 1 ? deps.active[0] : undefined)
    );
  };

  /** Sistema de arquivos virtual: pacote(s) + projeto. */
  const buildVirtualFs = async (): Promise<Record<string, string>> => {
    const files: Record<string, string> = {};
    for (const ext of deps.active) {
      let budget = 3_500_000;
      const sorted = [...extensionFiles(ext)].sort(
        (a, b) => a.content.length - b.content.length,
      );
      for (const file of sorted) {
        if (file.content.length > budget) continue;
        budget -= file.content.length;
        files[`/extensao/${ext.slug}/${file.path}`] = file.content;
      }
      const instructions =
        ext.kind === "plugin"
          ? (ext.content as { instructions: string }).instructions
          : (ext.content as { instructions: string }).instructions;
      files[`/extensao/${ext.slug}/INSTRUCOES.md`] = instructions;
    }
    if (deps.repo) {
      try {
        const snapshot = await loadSnapshot();
        for (const file of snapshot.files) {
          files[`/projeto/${file.path}`] = file.content;
        }
      } catch {
        /* sem projeto na caixa: o script recebe ENOENT e o modelo explica */
      }
    }
    return files;
  };

  const formatSandbox = (title: string, result: SandboxResult): string => {
    const parts: string[] = [title];
    if (result.logs.length > 0) {
      parts.push(`Saída (console):\n${capText(result.logs.join("\n"), 8_000)}`);
    }
    if (result.resultText) {
      parts.push(`Retorno:\n${capText(result.resultText, 8_000)}`);
    }
    if (result.writtenFiles.length > 0) {
      const written = result.writtenFiles.map((file) => {
        const rel = file.path.replace(/^\/projeto\//, "");
        const inProject = file.path.startsWith("/projeto/");
        return `--- arquivo gerado: ${file.path} (${file.content.length.toLocaleString("pt-BR")} caracteres)${inProject ? ` — para salvar no repo, usa github_commit_files com caminho "${rel}" e este conteúdo` : ""}\n${capText(file.content, 6_000)}`;
      });
      parts.push(written.join("\n\n"));
    }
    if (result.error) {
      parts.push(
        `Erro: ${capText(result.error, 3_000)}\nExplique o erro ao usuário e corrija o código/argumentos se der — não finja que funcionou.`,
      );
    } else if (result.logs.length === 0 && !result.resultText && result.writtenFiles.length === 0) {
      parts.push("Rodou sem imprimir nada e sem retorno.");
    }
    return capText(parts.join("\n\n"), 20_000);
  };

  return async (call: ToolCall): Promise<string> => {
    const args = parseArgs(call);
    if (!args) return "Argumentos inválidos: não é JSON válido.";

    if (call.name === "carregar_parte_extensao") {
      const ext = findExtension(args.extensao);
      if (!ext) {
        return `Extensão "${String(args.extensao ?? "")}" não está ativa nesta mensagem. Ativas: ${deps.active.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ") || "nenhuma"}.`;
      }
      const caps = capsById.get(ext.id) ?? analyzeExtension(ext);
      const tipo = String(args.tipo ?? "skill");
      const nome = slugify(String(args.nome ?? ""));
      const parts =
        tipo === "comando"
          ? caps.commands.map((c) => ({ slug: c.name, path: c.path, label: `comando /${c.name}` }))
          : tipo === "agente"
            ? caps.agents.map((a) => ({ slug: a.name, path: a.path, label: `agente ${a.name}` }))
            : caps.subSkills.map((s) => ({ slug: s.slug, path: s.path, label: `skill interna ${s.slug}` }));
      const part =
        parts.find((p) => p.slug === nome) ??
        parts.find((p) => p.slug.includes(nome) || nome.includes(p.slug));
      if (!part) {
        return `${SIGIL[ext.kind]}${ext.slug} não tem ${tipo} "${String(args.nome ?? "")}". Disponíveis: ${parts.map((p) => p.slug).join(", ") || "nenhum"}.`;
      }
      const file = extensionFiles(ext).find((f) => f.path === part.path);
      if (!file) return `Arquivo ${part.path} não está instalado em ${SIGIL[ext.kind]}${ext.slug} — reinstala a extensão para baixar o pacote completo.`;
      const doc = parseSkillDoc(file.content, part.slug);
      let body = doc.body;
      if (tipo === "comando") {
        const argumentos = String(args.argumentos ?? "");
        const words = argumentos.split(/\s+/).filter(Boolean);
        body = body
          .replace(/\$ARGUMENTS\b/g, argumentos)
          .replace(/\$(\d)\b/g, (_m, n: string) => words[Number(n) - 1] ?? "");
        if (argumentos && !/\$ARGUMENTS|\$\d/.test(file.content)) {
          body += `\n\nArgumentos do usuário: ${argumentos}`;
        }
      }
      // arquivos vizinhos da parte (referências/scripts daquela skill)
      const folder = part.path.replace(/\/[^/]+$/, "");
      const siblings = extensionFiles(ext)
        .filter((f) => f.path !== part.path && (folder ? f.path.startsWith(`${folder}/`) : false))
        .map((f) => `- ${f.path} (${f.content.length.toLocaleString("pt-BR")} caracteres)`);
      deps.note(
        `⏺ carregar_parte_extensao(${SIGIL[ext.kind]}${ext.slug}: ${part.label})`,
        "tool",
      );
      return capText(
        [
          `${part.label} de ${SIGIL[ext.kind]}${ext.slug} carregado (${part.path}). Siga estas instruções para esta etapa${doc.allowedTools ? ` (ferramentas declaradas: ${doc.allowedTools})` : ""}:`,
          body,
          siblings.length > 0
            ? `Arquivos vizinhos desta parte (leia com ler_arquivo_plugin, execute script JavaScript com executar_script_extensao):\n${siblings.slice(0, 40).join("\n")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        26_000,
      );
    }

    if (call.name === "executar_script_extensao") {
      const ext = findExtension(args.extensao);
      if (!ext) {
        return `Extensão "${String(args.extensao ?? "")}" não está ativa nesta mensagem. Ativas: ${deps.active.map((e) => `${SIGIL[e.kind]}${e.slug}`).join(" ") || "nenhuma"}.`;
      }
      const caps = capsById.get(ext.id) ?? analyzeExtension(ext);
      const wanted = String(args.script ?? "").trim();
      const script =
        caps.scripts.find((s) => s.path === wanted) ??
        caps.scripts.find((s) => s.path.endsWith(`/${wanted}`) || s.path.includes(wanted));
      if (!script) {
        return `${SIGIL[ext.kind]}${ext.slug} não tem script "${wanted}" instalado. Scripts do pacote: ${caps.scripts.map((s) => s.path).join(", ") || "nenhum — se a extensão foi instalada antes desta versão, reinstala para baixar os scripts"}.`;
      }
      if (!script.runnable) {
        deps.note(
          `⏺ executar_script_extensao(${script.path})\n⎿ não roda aqui: ${script.reason}`,
          "warn",
        );
        return `O script ${script.path} (${script.lang}) NÃO executou: ${script.reason}. Não afirme que ele rodou. Leia o script com ler_arquivo_plugin(plugin="${ext.slug}", caminho="${script.path}") para entender o que ele faz: se for processamento de dados ou chamada de API pública, reimplemente a lógica com executar_codigo; se depender de computador/CLI/conta da loja, faça aqui a parte possível (código, config, metadados, analisar_projeto) e entregue ao usuário o comando exato para rodar no computador, com os pré-requisitos.`;
      }
      const argumentos = Array.isArray(args.argumentos)
        ? args.argumentos.map(String)
        : [];
      deps.note(
        `⏺ executar_script_extensao(${SIGIL[ext.kind]}${ext.slug}: ${script.path}${argumentos.length > 0 ? ` ${argumentos.join(" ")}` : ""})`,
        "tool",
      );
      const files = await buildVirtualFs();
      const result = await runInSandbox({
        mode: "script",
        scriptPath: `/extensao/${ext.slug}/${script.path}`,
        args: argumentos,
        entrada: String(args.entrada ?? ""),
        files,
        cwd: deps.repo ? "/projeto" : `/extensao/${ext.slug}`,
      });
      deps.note(
        result.ok
          ? `⎿ script rodou na caixa isolada${result.writtenFiles.length > 0 ? ` · gerou ${result.writtenFiles.length} arquivo(s)` : ""}`
          : `⎿ script falhou: ${(result.error ?? "erro").split("\n")[0]?.slice(0, 140)}`,
        result.ok ? "success" : "warn",
      );
      return formatSandbox(
        `Script ${script.path} de ${SIGIL[ext.kind]}${ext.slug} executado na caixa isolada do aparelho${deps.repo ? `, com o projeto em /projeto/` : ""}.`,
        result,
      );
    }

    if (call.name === "analisar_projeto") {
      if (!deps.repo) {
        return "Nenhum repo escolhido neste chat — o preflight lê os arquivos do repositório. Peça para o usuário escolher em + → escolher repo (ou /repo dono/repo).";
      }
      const foco = String(args.foco ?? "tudo");
      deps.note(`⏺ analisar_projeto(${deps.repo} · foco: ${foco})`, "tool");
      try {
        const snapshot = await loadSnapshot();
        const report = analyzeProject(snapshot, foco);
        const summaryLine = report.split("\n")[2] ?? "";
        deps.note(`⎿ ${summaryLine}`, "tool");
        return capText(
          `${report}\n\nUse este relatório de verdade: corrija o que der para corrigir no repo (github_write_file/github_commit_files), carregue a skill interna da etapa se a extensão tiver uma, e separe claramente o que só o usuário/computador resolve (contas, assinatura, build, upload).`,
          18_000,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : "erro desconhecido";
        deps.note(`⎿ preflight falhou: ${message}`, "error");
        return `Não consegui ler o repo para o preflight: ${message}. Explique isso sem inventar checagem.`;
      }
    }

    return `Ferramenta desconhecida: ${call.name}`;
  };
}

// ---------- aprovação do MCP embutido ----------
//
// Servidor MCP que veio dentro do pacote (.mcp.json/manifesto) NÃO
// conecta sozinho: o destino foi escolhido pelo pacote, não pelo
// usuário. Ele aprova cada servidor (extensão + URL) no card da
// extensão; a aprovação fica só neste aparelho. Sem aprovação, o
// servidor não conecta nem com a extensão fixada.

const EMBEDDED_MCP_APPROVED_KEY = "kaname-code:embedded-mcp-approved";

function embeddedMcpKey(extSlug: string, url: string): string {
  return `${extSlug}|${url}`;
}

function readApprovedEmbeddedMcp(): string[] {
  try {
    const raw = localStorage.getItem(EMBEDDED_MCP_APPROVED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function isEmbeddedMcpApproved(extSlug: string, url: string): boolean {
  return readApprovedEmbeddedMcp().includes(embeddedMcpKey(extSlug, url));
}

export function setEmbeddedMcpApproved(
  extSlug: string,
  url: string,
  approved: boolean,
): void {
  try {
    const key = embeddedMcpKey(extSlug, url);
    const current = readApprovedEmbeddedMcp().filter((k) => k !== key);
    if (approved) current.push(key);
    localStorage.setItem(EMBEDDED_MCP_APPROVED_KEY, JSON.stringify(current));
  } catch {
    /* armazenamento indisponível: aprovação não persiste */
  }
}
