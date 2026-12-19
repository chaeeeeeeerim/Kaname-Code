/** As duas abas do app: Kaname (padrão, sem GitHub/extensões) e
 *  Kaname Code (completo, pelo menu dos tracinhos). */
export type AppMode = "kaname" | "code";

import type { CustomProviderConfig } from "./providers";

export type { CustomProviderConfig };

export interface Settings {
  /** Aba atual do app. Guardada só neste aparelho: aparelho novo
   *  sempre abre na aba Kaname, que é a padrão. */
  mode: AppMode;
  /** Cadeia de fallback: referências "provedor::modelo" (mistura provedores). */
  chain: string[];
  /** Provedor de API atual (openrouter, groq, anthropic, custom-…). */
  activeProviderId: string;
  /** Provedores personalizados (nome + Base URL; a chave fica no aparelho). */
  customProviders: CustomProviderConfig[];
  presetId: string;
  customPrompt: string;
  extraInstructions: string;
  kanameMd: string;
  temperature: number;
  maxTokens: number; // 0 = automático
  reasoningEffort: string; // "" = padrão do modelo
  repo: string | null;
  branch: string | null;
  activeSessionId: number | null;
  onboarded: boolean;
  /** Limpeza única: tira modelos Muse que entraram sozinhos na cadeia
   *  automática antiga. Depois disso, escolha manual é respeitada. */
  museChainCleaned: boolean;
  /** Plugins pré-instalados já foram semeados uma vez (se o usuário
   *  apagar um, ele não volta sozinho). */
  builtinsInstalled: boolean;
  /** Plugin @xclaude (bmdragos/xclaude) já foi semeado uma vez —
   *  chegou depois dos outros pré-instalados, então tem a própria
   *  marca para entrar também em quem já usava o app. */
  xclaudeInstalled: boolean;
  /** Limpeza única da cadeia (2026-12-16): tira Muse, modelos que
   *  não conversam (música/áudio) e repetidos, e ordena as reservas
   *  por nível (elite → intermediário → leve). */
  chainTierCleaned: boolean;
  /** Kaname Magically Mini 1 lendo artigos da web sozinho
   *  (ao abrir o app e em horário agendado). */
  magicallyAutoRead: boolean;
  /** Qual arquivo do Magically está baixado neste aparelho. */
  magicallyVariant: "padrao" | "leve" | "mini";
  /** Conta Kaname Code = conta do GitHub conectada. Perfil público
   *  (login/nome/avatar) guardado p/ saudação e menu; o token, nunca. */
  accountLogin: string | null;
  accountName: string | null;
  accountAvatar: string | null;
  /** App Preferences: tema do app inteiro. */
  appTheme: "escuro" | "claro";
  /** App Preferences: Liquid Glass ligado (desligado remove o blur). */
  liquidGlass: boolean;
  /** App Preferences: cor de destaque no lugar do rosa (hex). */
  accentColor: string;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "kaname",
  chain: [],
  activeProviderId: "openrouter",
  customProviders: [],
  presetId: "kaname",
  customPrompt: "",
  extraInstructions: "",
  kanameMd: "",
  temperature: 0.7,
  maxTokens: 0,
  reasoningEffort: "",
  repo: null,
  branch: null,
  activeSessionId: null,
  onboarded: false,
  museChainCleaned: false,
  builtinsInstalled: false,
  xclaudeInstalled: false,
  chainTierCleaned: false,
  magicallyAutoRead: true,
  magicallyVariant: "padrao",
  accountLogin: null,
  accountName: null,
  accountAvatar: null,
  appTheme: "escuro",
  liquidGlass: true,
  accentColor: "#f27dab",
};

export interface AttachedFile {
  path: string;
  content: string;
  repo: string;
}

export interface MsgMeta {
  model?: string;
  /** Artefato criado nesta nota: vira cartão clicável na conversa. */
  artifactId?: number;
  artifactTitle?: string;
  artifactKind?: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  costUsd?: number | null;
  kind?: "info" | "warn" | "error" | "tool" | "success";
  link?: string;
  /** nota longa (pré-voo/cascata): mostra resumo + detalhes expansíveis */
  expandable?: boolean;
  /** cascata parou sem entregar: botão continuar retoma este pedido */
  retryText?: string;
  incomplete?: boolean;
}

export interface Msg {
  id: number;
  role: "user" | "assistant" | "note";
  content: string;
  meta: MsgMeta | null;
  createdAt: string;
}

export type PanelId =
  | "modelos"
  | "provedores"
  | "fallback"
  | "github"
  | "repo"
  | "extensoes"
  | "sistema"
  | "sessoes"
  | "chaves"
  | "contexto"
  | "ajuda"
  | "conta"
  | "configuracoes"
  | "busca"
  | "artefatos"
  | "ambiente"
  | "magically";
