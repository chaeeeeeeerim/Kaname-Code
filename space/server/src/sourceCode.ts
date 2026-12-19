// Código-fonte do Kaname Code embutido no servidor, para a exportação
// em .zip das Configurações (o app é open source e o zip leva o app
// INTEIRO: cada função, design, UI, servidor, migrações e docs).
// Cada arquivo entra como texto na hora do build (`with { type: "text" }`
// do Bun), então o zip sempre traz o código da versão que está
// rodando — editou um arquivo, a próxima exportação já vem com ele.
// Arquivo NOVO precisa ser adicionado nesta lista para entrar no zip
// (a conferência é automática: lista do zip x arquivos do projeto).
//
// Os arquivos do próprio servidor (actions.ts, schema.ts, web.ts e
// este sourceCode.ts) não estão aqui: o Bun não importa como texto um
// módulo que já faz parte do bundle do servidor. Eles vão embutidos
// no cliente (client/src/lib/serverSource.ts) e a exportação junta
// as duas partes na hora de montar o zip. As imagens binárias
// (marshmallow.webp e icon.webp) também entram pelo cliente, como
// bytes, sem passar por texto.
//
// Fora do zip, só o que não é código do app: banco de dados,
// conversas, chaves/tokens (que nem moram no código), artefatos e
// arquivos do ambiente do usuário, e o bundle compilado (gerado a
// partir deste código pelo build — nada escondido, é reproduzível).
//
// O TypeScript não conhece import de texto, daí o ts-ignore em
// cada linha; quem resolve é o bundler (Bun), embutindo o conteúdo.

// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import AGENTSMd from "../../AGENTS.md" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import XmdsIcon from "../../.xmds-icon" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import DATAPLANMd from "../../DATA-PLAN.md" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import BunLock from "../../bun.lock" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import BunfigToml from "../../bunfig.toml" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import PackageJson from "../../package.json" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import SpaceJson from "../../space.json" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import TsconfigBaseJson from "../../tsconfig.base.json" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientBuildMjs from "../../client/build.mjs" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientIndexHtml from "../../client/index.html" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcAppTsx from "../../client/src/App.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcApiTs from "../../client/src/api.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcAssetsMediaGenerationMarshmallow1797359307Json from "../../client/src/assets/media-generation-marshmallow-1797359307.json" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsArtifactViewerTsx from "../../client/src/components/ArtifactViewer.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsExtensionsPanelTsx from "../../client/src/components/ExtensionsPanel.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsKanameSymbolTsx from "../../client/src/components/KanameSymbol.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsMagicallyPanelTsx from "../../client/src/components/MagicallyPanel.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsMarshmallowTsx from "../../client/src/components/Marshmallow.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsModelIconTsx from "../../client/src/components/ModelIcon.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsPanelsTsx from "../../client/src/components/Panels.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsWorkspacePanelTsx from "../../client/src/components/WorkspacePanel.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsProviderIconsTs from "../../client/src/components/providerIcons.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcGlobalsDTs from "../../client/src/globals.d.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibAgentToolsTs from "../../client/src/lib/agentTools.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibArtifactsTs from "../../client/src/lib/artifacts.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibBuiltinsTs from "../../client/src/lib/builtins.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibContextMdTs from "../../client/src/lib/contextMd.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibExtRuntimeTs from "../../client/src/lib/extRuntime.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibExtensionsTs from "../../client/src/lib/extensions.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibGithubTs from "../../client/src/lib/github.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibGithubToolsTs from "../../client/src/lib/githubTools.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibKanameTs from "../../client/src/lib/kaname.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibMagicallyTs from "../../client/src/lib/magically.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibMarkdownTsx from "../../client/src/lib/markdown.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibMcpTs from "../../client/src/lib/mcp.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibMediaTs from "../../client/src/lib/media.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibOpenrouterTs from "../../client/src/lib/openrouter.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibPromptTs from "../../client/src/lib/prompt.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibProvidersTs from "../../client/src/lib/providers.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibServerSourceTs from "../../client/src/lib/serverSource.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibSourceExportTs from "../../client/src/lib/sourceExport.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibTypesTs from "../../client/src/lib/types.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibWorkspaceTs from "../../client/src/lib/workspace.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibXclaudeTs from "../../client/src/lib/xclaude.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibZipTs from "../../client/src/lib/zip.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcMainTsx from "../../client/src/main.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcThemeCss from "../../client/src/theme.css" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientTsconfigJson from "../../client/tsconfig.json" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ServerTsconfigJson from "../../server/tsconfig.json" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0001InitialSql from "../../drizzle/0001_initial.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0002KanameCodeSessionsSql from "../../drizzle/0002_kaname_code_sessions.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0003ExtensionsPluginsSkillsConnectorsSql from "../../drizzle/0003_extensions_plugins_skills_connectors.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0004ContextMdPorSessaoSql from "../../drizzle/0004_context_md_por_sessao.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0005BranchDoRepoPorSessaoSql from "../../drizzle/0005_branch_do_repo_por_sessao.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0006AbasArtefatosEAmbienteInternoSql from "../../drizzle/0006_abas_artefatos_e_ambiente_interno.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import Drizzle0007MagicallyMiniAmbienteDeTreinoSql from "../../drizzle/0007_magically_mini_ambiente_de_treino.sql" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import DrizzleMetaJournalJson from "../../drizzle/meta/_journal.json" with { type: "text" };

// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcComponentsExtTileTsx from "../../client/src/components/ExtTile.tsx" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibAppPreferencesTs from "../../client/src/lib/appPreferences.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibExtLogTs from "../../client/src/lib/extLog.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibRustCoreTs from "../../client/src/lib/rustCore.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import ClientSrcLibRustCoreWasmTs from "../../client/src/lib/rustCoreWasm.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import RustReadmeMd from "../../rust/README.md" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import RustBuildWasmSh from "../../rust/build-wasm.sh" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import RustKanameCoreCargoToml from "../../rust/kaname-core/Cargo.toml" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import RustKanameCoreCargoLock from "../../rust/kaname-core/Cargo.lock" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import RustKanameCoreSrcLibRs from "../../rust/kaname-core/src/lib.rs" with { type: "text" };

export interface SourceFile {
  path: string;
  content: string;
}

/** Todos os arquivos-fonte exportáveis embutidos no servidor. */
export const SOURCE_FILES: SourceFile[] = [
  { path: ".xmds-icon", content: XmdsIcon },
  { path: "AGENTS.md", content: AGENTSMd },
  { path: "DATA-PLAN.md", content: DATAPLANMd },
  { path: "bun.lock", content: BunLock },
  { path: "bunfig.toml", content: BunfigToml },
  { path: "package.json", content: PackageJson },
  { path: "space.json", content: SpaceJson },
  { path: "tsconfig.base.json", content: TsconfigBaseJson },
  { path: "client/build.mjs", content: ClientBuildMjs },
  { path: "client/index.html", content: ClientIndexHtml },
  { path: "client/src/App.tsx", content: ClientSrcAppTsx },
  { path: "client/src/api.ts", content: ClientSrcApiTs },
  { path: "client/src/assets/media-generation-marshmallow-1797359307.json", content: ClientSrcAssetsMediaGenerationMarshmallow1797359307Json },
  { path: "client/src/components/ArtifactViewer.tsx", content: ClientSrcComponentsArtifactViewerTsx },
  { path: "client/src/components/ExtensionsPanel.tsx", content: ClientSrcComponentsExtensionsPanelTsx },
  { path: "client/src/components/KanameSymbol.tsx", content: ClientSrcComponentsKanameSymbolTsx },
  { path: "client/src/components/MagicallyPanel.tsx", content: ClientSrcComponentsMagicallyPanelTsx },
  { path: "client/src/components/Marshmallow.tsx", content: ClientSrcComponentsMarshmallowTsx },
  { path: "client/src/components/ModelIcon.tsx", content: ClientSrcComponentsModelIconTsx },
  { path: "client/src/components/Panels.tsx", content: ClientSrcComponentsPanelsTsx },
  { path: "client/src/components/WorkspacePanel.tsx", content: ClientSrcComponentsWorkspacePanelTsx },
  { path: "client/src/components/providerIcons.ts", content: ClientSrcComponentsProviderIconsTs },
  { path: "client/src/globals.d.ts", content: ClientSrcGlobalsDTs },
  { path: "client/src/lib/agentTools.ts", content: ClientSrcLibAgentToolsTs },
  { path: "client/src/lib/artifacts.ts", content: ClientSrcLibArtifactsTs },
  { path: "client/src/lib/builtins.ts", content: ClientSrcLibBuiltinsTs },
  { path: "client/src/lib/contextMd.ts", content: ClientSrcLibContextMdTs },
  { path: "client/src/lib/extRuntime.ts", content: ClientSrcLibExtRuntimeTs },
  { path: "client/src/lib/extensions.ts", content: ClientSrcLibExtensionsTs },
  { path: "client/src/lib/github.ts", content: ClientSrcLibGithubTs },
  { path: "client/src/lib/githubTools.ts", content: ClientSrcLibGithubToolsTs },
  { path: "client/src/lib/kaname.ts", content: ClientSrcLibKanameTs },
  { path: "client/src/lib/magically.ts", content: ClientSrcLibMagicallyTs },
  { path: "client/src/lib/markdown.tsx", content: ClientSrcLibMarkdownTsx },
  { path: "client/src/lib/mcp.ts", content: ClientSrcLibMcpTs },
  { path: "client/src/lib/media.ts", content: ClientSrcLibMediaTs },
  { path: "client/src/lib/openrouter.ts", content: ClientSrcLibOpenrouterTs },
  { path: "client/src/lib/prompt.ts", content: ClientSrcLibPromptTs },
  { path: "client/src/lib/providers.ts", content: ClientSrcLibProvidersTs },
  { path: "client/src/lib/serverSource.ts", content: ClientSrcLibServerSourceTs },
  { path: "client/src/lib/sourceExport.ts", content: ClientSrcLibSourceExportTs },
  { path: "client/src/lib/types.ts", content: ClientSrcLibTypesTs },
  { path: "client/src/lib/workspace.ts", content: ClientSrcLibWorkspaceTs },
  { path: "client/src/lib/xclaude.ts", content: ClientSrcLibXclaudeTs },
  { path: "client/src/lib/zip.ts", content: ClientSrcLibZipTs },
  { path: "client/src/main.tsx", content: ClientSrcMainTsx },
  { path: "client/src/theme.css", content: ClientSrcThemeCss },
  { path: "client/tsconfig.json", content: ClientTsconfigJson },
  { path: "server/tsconfig.json", content: ServerTsconfigJson },
  { path: "drizzle/0001_initial.sql", content: Drizzle0001InitialSql },
  { path: "drizzle/0002_kaname_code_sessions.sql", content: Drizzle0002KanameCodeSessionsSql },
  { path: "drizzle/0003_extensions_plugins_skills_connectors.sql", content: Drizzle0003ExtensionsPluginsSkillsConnectorsSql },
  { path: "drizzle/0004_context_md_por_sessao.sql", content: Drizzle0004ContextMdPorSessaoSql },
  { path: "drizzle/0005_branch_do_repo_por_sessao.sql", content: Drizzle0005BranchDoRepoPorSessaoSql },
  { path: "drizzle/0006_abas_artefatos_e_ambiente_interno.sql", content: Drizzle0006AbasArtefatosEAmbienteInternoSql },
  { path: "drizzle/0007_magically_mini_ambiente_de_treino.sql", content: Drizzle0007MagicallyMiniAmbienteDeTreinoSql },
  { path: "drizzle/meta/_journal.json", content: DrizzleMetaJournalJson },
  { path: "client/src/components/ExtTile.tsx", content: ClientSrcComponentsExtTileTsx },
  { path: "client/src/lib/appPreferences.ts", content: ClientSrcLibAppPreferencesTs },
  { path: "client/src/lib/extLog.ts", content: ClientSrcLibExtLogTs },
  { path: "client/src/lib/rustCore.ts", content: ClientSrcLibRustCoreTs },
  { path: "client/src/lib/rustCoreWasm.ts", content: ClientSrcLibRustCoreWasmTs },
  { path: "rust/README.md", content: RustReadmeMd },
  { path: "rust/build-wasm.sh", content: RustBuildWasmSh },
  { path: "rust/kaname-core/Cargo.toml", content: RustKanameCoreCargoToml },
  { path: "rust/kaname-core/Cargo.lock", content: RustKanameCoreCargoLock },
  { path: "rust/kaname-core/src/lib.rs", content: RustKanameCoreSrcLibRs },
];
