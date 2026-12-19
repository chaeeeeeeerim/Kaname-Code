// Painel do Kaname Magically Mini 1 — o ambiente separado do modelo
// local do usuário: baixar/carregar o modelo no aparelho, conversar
// direto com ele, treino (código, diálogo e coragem), leituras da
// web, avaliação e agentes treinadores. Quem responde aqui é ele
// mesmo, local; nenhum outro modelo se passa por ele.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Brain,
  Download,
  GraduationCap,
  Heart,
  Loader2,
  Play,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import {
  MAGICALLY_EVAL,
  MAGICALLY_NAME,
  MAGICALLY_VARIANTS,
  deleteMagicallyCache,
  isMagicallySpaceError,
  loadMagically,
  magicallyCacheState,
  magicallyDatasetJsonl,
  magicallyIsLoaded,
  magicallyStorageInfo,
  runMagicallyTurn,
  type MagicallyExample,
  type MagicallyStorageInfo,
  type MagicallyVariantId,
} from "../lib/magically";
import { downloadUrl, formatBytes } from "../lib/media";
import type { Settings } from "../lib/types";
import { Marshmallow } from "./Marshmallow";

type ExampleKind = MagicallyExample["kind"];

interface Reading {
  id: number;
  topic: string;
  title: string;
  url: string;
  excerpt: string;
  source: string;
  createdAt: string;
}

interface Run {
  id: number;
  kind: string;
  title: string;
  summary: string;
  detail: string;
  score: number | null;
  createdAt: string;
}

const KIND_LABEL: Record<ExampleKind, string> = {
  codigo: "Código",
  dialogo: "Diálogo",
  coragem: "Coragem",
  leitura: "Leitura",
  correcao: "Correção",
};

export function MagicallyPanel(props: {
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Manda uma mensagem no chat (agente treinador da cadeia atual). */
  onSendToAgent: (text: string) => void;
  note: (text: string, kind?: "info" | "warn" | "error" | "tool" | "success") => void;
}) {
  const { settings, updateSettings } = props;
  const [examples, setExamples] = useState<MagicallyExample[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [cachedBytes, setCachedBytes] = useState(0);
  const [cachedByVariant, setCachedByVariant] = useState<
    Record<MagicallyVariantId, number>
  >({ padrao: 0, leve: 0, mini: 0 });
  const [storage, setStorage] = useState<MagicallyStorageInfo | null>(null);
  const [spaceBlocked, setSpaceBlocked] = useState(false);
  const [loaded, setLoaded] = useState(magicallyIsLoaded());
  const [downloading, setDownloading] = useState<{ loaded: number; total: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"modelo" | "treino" | "leitura" | "coragem">("modelo");
  const [chatInput, setChatInput] = useState("");
  const [chatLog, setChatLog] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<ExampleKind>("codigo");
  const [newPrompt, setNewPrompt] = useState("");
  const [newResponse, setNewResponse] = useState("");
  const [readTopic, setReadTopic] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const variant =
    MAGICALLY_VARIANTS.find((v) => v.id === settings.magicallyVariant) ??
    (MAGICALLY_VARIANTS[0] as (typeof MAGICALLY_VARIANTS)[number]);
  const downloaded = cachedByVariant[variant.id] >= variant.bytes * 0.98;
  // parcial da variante selecionada x outra variante guardada: baixar
  // apaga as duas coisas antes, então as duas contam como espaço
  // recuperável — mas o rótulo precisa dizer o que é cada uma
  const partialBytes = downloaded ? 0 : cachedByVariant[variant.id];
  const otherStoredBytes = cachedBytes - cachedByVariant[variant.id];
  const miniVariant = MAGICALLY_VARIANTS.find((v) => v.id === "mini");
  const noRoomForVariant =
    !downloaded &&
    storage !== null &&
    storage.quota > 0 &&
    storage.free + partialBytes + otherStoredBytes < variant.bytes * 0.99;

  const refresh = useCallback(async () => {
    try {
      const [state, cache, storageInfo] = await Promise.all([
        api.magicallyState({}),
        magicallyCacheState(),
        magicallyStorageInfo(),
      ]);
      setExamples(state.examples);
      setReadings(state.readings);
      setRuns(state.runs);
      setCachedBytes(cache.total);
      setCachedByVariant(cache.byVariant);
      setStorage(storageInfo);
      setLoaded(magicallyIsLoaded());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui abrir o ambiente do Magically.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      // currículo inicial uma única vez (editável/apagável depois)
      await api.magicallySeed({}).catch(() => undefined);
      await refresh();
    })();
  }, [refresh]);

  const download = async (
    variantId: MagicallyVariantId = settings.magicallyVariant,
    semGuardar = false,
  ) => {
    const target =
      MAGICALLY_VARIANTS.find((v) => v.id === variantId) ?? variant;
    if (variantId !== settings.magicallyVariant) {
      updateSettings({ magicallyVariant: variantId });
    }
    setBusy("download");
    setError(null);
    setSpaceBlocked(false);
    setDownloading({ loaded: 0, total: target.bytes });
    try {
      await loadMagically(
        variantId,
        (loadedBytes, total) => setDownloading({ loaded: loadedBytes, total }),
        { semGuardar },
      );
      setLoaded(true);
      props.note(
        semGuardar
          ? `${MAGICALLY_NAME} carregado na memória (${formatBytes(target.bytes)}), sem ocupar espaço. Ao fechar o app ele sai da memória e baixa de novo na próxima.`
          : `${MAGICALLY_NAME} baixado e carregado neste aparelho (${formatBytes(target.bytes)}). Agora ele responde local, sem chave e sem internet.`,
        "success",
      );
      await refresh();
    } catch (err) {
      if (isMagicallySpaceError(err)) setSpaceBlocked(true);
      setError(
        err instanceof Error
          ? err.message
          : "Não consegui baixar/carregar o modelo. Confere a internet e tenta de novo.",
      );
      await refresh().catch(() => undefined);
    } finally {
      setDownloading(null);
      setBusy(null);
    }
  };

  const removeModel = async () => {
    setBusy("apagar");
    try {
      await deleteMagicallyCache();
      setLoaded(false);
      setSpaceBlocked(false);
      props.note(
        downloaded || otherStoredBytes > 0
          ? `${MAGICALLY_NAME} apagado deste aparelho. O treino dele continua guardado.`
          : "Download incompleto apagado. O espaço que ele ocupava foi liberado.",
        "info",
      );
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const askMagically = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy("chat");
    setError(null);
    setChatLog((prev) => [...prev, { role: "user", content: question }]);
    setStreaming("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const history = [
        ...chatLog.map((m) => ({ role: m.role, content: m.content })),
        { role: "user" as const, content: question },
      ];
      const result = await runMagicallyTurn({
        messages: history,
        examples,
        variantId: settings.magicallyVariant,
        signal: controller.signal,
        onToken: (partial) => setStreaming(partial),
        onProgress: (loadedBytes, total) =>
          setDownloading({ loaded: loadedBytes, total }),
      });
      setChatLog((prev) => [...prev, { role: "assistant", content: result.text }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "O Magically não respondeu agora.");
    } finally {
      setStreaming(null);
      setDownloading(null);
      setBusy(null);
      abortRef.current = null;
    }
  };

  const runEval = async () => {
    if (busy) return;
    setBusy("avaliacao");
    setError(null);
    const lines: string[] = [];
    let passed = 0;
    let total = 0;
    try {
      for (const item of MAGICALLY_EVAL) {
        setStreaming(`Avaliando (${KIND_LABEL[item.kind]}): ${item.prompt}`);
        const result = await runMagicallyTurn({
          messages: [{ role: "user", content: item.prompt }],
          examples,
          variantId: settings.magicallyVariant,
          signal: new AbortController().signal,
          onToken: () => undefined,
        });
        const results = item.checks.map((check) => {
          total += 1;
          const ok = check.test(result.text);
          if (ok) passed += 1;
          return `${ok ? "OK" : "Falhou"}: ${check.label}`;
        });
        lines.push(
          `## [${KIND_LABEL[item.kind]}] ${item.prompt}\n\n${result.text}\n\n${results.join("\n")}`,
        );
      }
      const score = total > 0 ? Math.round((passed / total) * 100) : 0;
      await api.magicallySaveRun({
        kind: "avaliacao",
        title: `Avaliação do ${MAGICALLY_NAME}`,
        summary: `${passed}/${total} checagens passaram (código, diálogo e coragem).`,
        detail: lines.join("\n\n---\n\n"),
        score,
      });
      props.note(
        `Avaliação do ${MAGICALLY_NAME}: ${passed}/${total} checagens passaram (nota ${score}/100). Detalhe no painel Magically.`,
        score >= 60 ? "success" : "warn",
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "A avaliação não rodou.");
    } finally {
      setStreaming(null);
      setBusy(null);
    }
  };

  const readNow = async () => {
    setBusy("leitura");
    setError(null);
    try {
      const result = await api.magicallyAutoRead({
        topic: readTopic.trim(),
        maxArticles: 3,
      });
      if (result.added > 0) {
        props.note(
          `${MAGICALLY_NAME} leu ${result.added} artigo(s) sobre ${result.topic}.`,
          "success",
        );
        setReadTopic("");
      } else {
        setError(result.message ?? "Nenhum artigo novo agora.");
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "A leitura falhou agora.");
    } finally {
      setBusy(null);
    }
  };

  const saveExample = async () => {
    if (!newPrompt.trim() || !newResponse.trim()) {
      setError("Preenche a pergunta e a resposta ideal do exemplo.");
      return;
    }
    setBusy("exemplo");
    try {
      await api.magicallySaveExample({
        id: null,
        kind: newKind,
        prompt: newPrompt.trim(),
        response: newResponse.trim(),
        source: "ensinado no painel",
        approved: true,
      });
      setNewPrompt("");
      setNewResponse("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui salvar o exemplo.");
    } finally {
      setBusy(null);
    }
  };

  const exportDataset = () => {
    const jsonl = magicallyDatasetJsonl(examples);
    const blob = new Blob([jsonl], { type: "application/jsonl" });
    const url = URL.createObjectURL(blob);
    downloadUrl(url, "kaname-magically-mini-1-treino.jsonl");
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  const byKind = (kind: ExampleKind) => examples.filter((e) => e.kind === kind).length;
  const lastEval = runs.find((r) => r.kind === "avaliacao");

  const tabButton = (id: typeof tab, label: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`min-h-0 flex-1 rounded-full px-2 py-2 text-[12px] font-bold ${
        tab === id
          ? "bg-[rgb(var(--accent-rgb)/0.18)] text-[var(--accent-soft)]"
          : "text-[var(--dim)] active:bg-[var(--surface-2)]"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="mb-3 flex items-start gap-3">
        <Marshmallow size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-[var(--text)]">{MAGICALLY_NAME}</p>
          <p className="text-[12px] leading-relaxed text-[var(--dim)]">
            Modelo próprio e local: ~{formatBytes(variant.bytes)} no aparelho, sem chave e
            sem internet depois de baixar.{" "}
            {variant.id === "mini"
              ? "Variante Mini na base aberta SmolLM2-360M quantizada"
              : "Base aberta Qwen2.5-Coder-0.5B (Apache-2.0) quantizada"}
            , adaptada pelo ambiente de treino dele.
          </p>
          <p className="mt-1 text-[12px] font-bold text-[var(--accent-soft)]">
            {loaded
              ? "Carregado e pronto neste aparelho"
              : downloaded
                ? "Baixado neste aparelho"
                : partialBytes > 0
                  ? `Download incompleto guardado (${formatBytes(partialBytes)})`
                  : otherStoredBytes > 0
                    ? `Outra variante guardada (${formatBytes(otherStoredBytes)}); baixar esta apaga a outra`
                    : "Ainda não baixado neste aparelho"}
            {lastEval?.score !== null && lastEval?.score !== undefined
              ? ` · Última avaliação: ${lastEval.score}/100`
              : ""}
          </p>
        </div>
      </div>

      <div
        className="mb-3 flex gap-1 rounded-full bg-[var(--surface)] p-1"
        role="tablist"
        aria-label="Ambiente do Magically Mini 1"
      >
        {tabButton("modelo", "Modelo")}
        {tabButton("treino", "Treino")}
        {tabButton("leitura", "Leitura")}
        {tabButton("coragem", "Coragem")}
      </div>

      {error && (
        <p className="mb-3 rounded-2xl border border-[var(--red)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--red)]">
          {error}
        </p>
      )}
      {loading && (
        <p className="flex items-center gap-2 py-4 text-[13px] text-[var(--dim)]">
          <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> Abrindo o
          ambiente dele…
        </p>
      )}

      {tab === "modelo" && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {MAGICALLY_VARIANTS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => updateSettings({ magicallyVariant: option.id })}
                aria-pressed={settings.magicallyVariant === option.id}
                className={`rounded-2xl border p-2.5 text-left ${
                  settings.magicallyVariant === option.id
                    ? "border-[var(--accent)] bg-[rgb(var(--accent-rgb)/0.1)]"
                    : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              >
                <span className="block text-[12.5px] font-bold leading-tight text-[var(--text)]">
                  {option.label}
                </span>
                <span className="block text-[12px] font-bold text-[var(--accent-soft)]">
                  {formatBytes(option.bytes)}
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-[var(--dim)]">
                  {option.note}
                </span>
              </button>
            ))}
          </div>

          {storage && storage.quota > 0 && (
            <p className="text-[12px] leading-relaxed text-[var(--dim)]">
              Espaço livre estimado para o app neste aparelho:{" "}
              <span className="font-bold text-[var(--text)]">
                {formatBytes(storage.free)}
              </span>{" "}
              (limite de {formatBytes(storage.quota)}
              {partialBytes + otherStoredBytes > 0
                ? `; a limpeza antes de baixar libera mais ${formatBytes(partialBytes + otherStoredBytes)}`
                : ""}
              ).
              {noRoomForVariant
                ? ` Não cabe a variante ${variant.label} (${formatBytes(variant.bytes)}) guardada — usa a Mini ou carrega sem guardar.`
                : ""}
            </p>
          )}

          {downloading ? (
            <div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((downloading.loaded / Math.max(1, downloading.total)) * 100))}%`,
                  }}
                />
              </div>
              <p className="mt-1.5 text-[12px] text-[var(--dim)]">
                Baixando o modelo: {formatBytes(downloading.loaded)} de{" "}
                {formatBytes(downloading.total)} (
                {Math.min(100, Math.round((downloading.loaded / Math.max(1, downloading.total)) * 100))}
                %). Fica guardado no aparelho; baixar é uma vez só.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void download()}
                  disabled={busy !== null}
                  className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-4 py-3 text-[13.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
                >
                  {busy === "download" ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Download size={16} />
                  )}
                  {downloaded
                    ? "Carregar o modelo"
                    : `Baixar o modelo (${formatBytes(variant.bytes)})`}
                </button>
                {(cachedBytes > 0 || loaded) && (
                  <button
                    type="button"
                    onClick={() => void removeModel()}
                    disabled={busy !== null}
                    aria-label={
                      downloaded || otherStoredBytes > 0
                        ? "Apagar o modelo guardado deste aparelho"
                        : "Limpar download incompleto e liberar espaço"
                    }
                    className="flex items-center justify-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-3 text-[13px] font-bold text-[var(--red)] disabled:opacity-40"
                  >
                    <Trash2 size={15} />{" "}
                    {downloaded || otherStoredBytes > 0 ? "Apagar" : "Limpar"}
                  </button>
                )}
              </div>
              {(spaceBlocked || noRoomForVariant) &&
                variant.id !== "mini" &&
                miniVariant && (
                  <button
                    type="button"
                    onClick={() => void download("mini")}
                    disabled={busy !== null}
                    className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--accent-deep)] px-4 py-3 text-[13.5px] font-bold text-[var(--accent-soft)] disabled:opacity-40"
                  >
                    <Download size={16} /> Baixar a variante Mini (
                    {formatBytes(miniVariant.bytes)}), que cabe em menos espaço
                  </button>
                )}
              {!downloaded && !loaded && (
                <button
                  type="button"
                  onClick={() => void download(settings.magicallyVariant, true)}
                  disabled={busy !== null}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--border)] px-4 py-3 text-[13px] font-bold text-[var(--dim)] disabled:opacity-40"
                >
                  Carregar sem guardar (não ocupa espaço; baixa de novo ao reabrir)
                </button>
              )}
            </div>
          )}

          <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-[var(--text)]">
              <Sparkles size={15} className="text-[var(--accent)]" /> Conversar com ele
              (resposta local, dele mesmo)
            </p>
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {chatLog.length === 0 && streaming === null && (
                <p className="text-[12.5px] leading-relaxed text-[var(--faint)]">
                  Pergunta qualquer coisa: código, dúvida ou conversa. Ele é pequeno
                  (0.5B), então responde melhor pedidos curtos e diretos — e melhora com
                  o treino.
                </p>
              )}
              {chatLog.map((message, index) => (
                <div
                  key={index}
                  className={`rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${
                    message.role === "user"
                      ? "ml-8 bg-[rgb(var(--accent-rgb)/0.14)] text-[var(--text)]"
                      : "mr-4 bg-[var(--surface-2)] text-[var(--text)]"
                  }`}
                >
                  <span className="mb-0.5 block text-[10.5px] font-bold text-[var(--faint)]">
                    {message.role === "user" ? "Você" : MAGICALLY_NAME}
                  </span>
                  <span className="whitespace-pre-wrap break-words">{message.content}</span>
                </div>
              ))}
              {streaming !== null && (
                <div className="mr-4 rounded-2xl bg-[var(--surface-2)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text)]">
                  <span className="mb-0.5 block text-[10.5px] font-bold text-[var(--faint)]">
                    {MAGICALLY_NAME} · gerando no aparelho
                  </span>
                  <span className="whitespace-pre-wrap break-words">
                    {streaming || "Pensando…"}
                  </span>
                </div>
              )}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void askMagically(chatInput);
                    setChatInput("");
                  }
                }}
                placeholder="Pergunta para o Magically…"
                aria-label="Pergunta para o Kaname Magically Mini 1"
                className="h-11 min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => {
                  void askMagically(chatInput);
                  setChatInput("");
                }}
                disabled={busy !== null || !chatInput.trim()}
                aria-label="Enviar pergunta ao Magically Mini 1"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] disabled:opacity-40"
              >
                {busy === "chat" ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void runEval()}
            disabled={busy !== null}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--accent-deep)] px-4 py-3 text-[13.5px] font-bold text-[var(--accent-soft)] disabled:opacity-40"
          >
            {busy === "avaliacao" ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Play size={16} />
            )}
            Avaliar ele agora (código, diálogo e coragem)
          </button>
          <p className="text-[11.5px] leading-relaxed text-[var(--faint)]">
            Ele também entra na cadeia de modelos em /modelos (extras) e pode ser o
            principal. Se não estiver baixado, a troca avisa e passa para o próximo —
            ninguém responde no lugar dele.
          </p>
        </div>
      )}

      {tab === "treino" && (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center">
            {(["codigo", "dialogo", "coragem", "correcao"] as ExampleKind[]).map((kind) => (
              <div key={kind} className="rounded-2xl bg-[var(--surface)] px-2 py-3">
                <span className="block text-[18px] font-bold text-[var(--text)]">
                  {byKind(kind)}
                </span>
                <span className="text-[11px] font-bold text-[var(--dim)]">
                  {KIND_LABEL[kind]}
                </span>
              </div>
            ))}
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--dim)]">
            Exemplos aprovados entram na memória dele quando ele responde e formam o
            dataset para fine-tune das próximas versões. Exemplo guardado não muda o
            peso sozinho — o dataset exportado é o caminho do treino de verdade.
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() =>
                props.onSendToAgent(
                  "Treina o Kaname Magically Mini 1 por conta própria: primeiro usa estado_magically para ver o acervo, depois guarda 6 exemplos novos e variados com treinar_magically (3 de código com código completo e correto, 2 de diálogo natural em português e 1 de coragem honesta), sem repetir os que já existem. Você está treinando outro modelo: não responda como se fosse ele. No fim, resume o que ensinou.",
                )
              }
              className="flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-4 py-3 text-[13.5px] font-bold text-[var(--on-accent)]"
            >
              <GraduationCap size={16} /> Mandar o agente treinar ele
            </button>
            <button
              type="button"
              onClick={exportDataset}
              disabled={examples.length === 0}
              className="flex items-center justify-center gap-2 rounded-full border border-[var(--border)] px-4 py-3 text-[13px] font-bold text-[var(--dim)] disabled:opacity-40"
            >
              <Download size={15} /> Exportar dataset de treino (.jsonl)
            </button>
          </div>

          <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-[var(--text)]">
              <Brain size={15} className="text-[var(--accent)]" /> Ensinar um exemplo
            </p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {(Object.keys(KIND_LABEL) as ExampleKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setNewKind(kind)}
                  aria-pressed={newKind === kind}
                  className={`min-h-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${
                    newKind === kind
                      ? "bg-[rgb(var(--accent-rgb)/0.18)] text-[var(--accent-soft)]"
                      : "bg-[var(--surface-2)] text-[var(--dim)]"
                  }`}
                >
                  {KIND_LABEL[kind]}
                </button>
              ))}
            </div>
            <input
              {...FIELDS.magicallySaveExample.prompt}
              value={newPrompt}
              onChange={(event) => setNewPrompt(event.target.value)}
              placeholder="Pergunta como o usuário faria"
              aria-label="Pergunta do exemplo de treino"
              className="mb-2 h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <textarea
              {...FIELDS.magicallySaveExample.response}
              value={newResponse}
              onChange={(event) => setNewResponse(event.target.value)}
              placeholder="Resposta ideal completa que ele deve aprender"
              aria-label="Resposta ideal do exemplo de treino"
              rows={4}
              className="mb-2 w-full resize-none rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => void saveExample()}
              disabled={busy !== null}
              className="w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              Guardar no treino dele
            </button>
          </div>

          <div className="space-y-1.5">
            {examples.slice(0, 30).map((example) => (
              <div
                key={example.id}
                className="flex items-start gap-2 rounded-2xl bg-[var(--surface)] px-3 py-2.5"
              >
                <span className="mt-0.5 shrink-0 rounded-full bg-[rgb(var(--accent-rgb)/0.16)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--accent-soft)]">
                  {KIND_LABEL[example.kind]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-bold text-[var(--text)]">
                    {example.prompt}
                  </span>
                  <span className="block truncate text-[11.5px] text-[var(--faint)]">
                    {example.source || "sem fonte"}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Apagar exemplo ${example.prompt}`}
                  onClick={() =>
                    void api
                      .magicallyDeleteExample({ id: example.id })
                      .then(refresh)
                      .catch(() => undefined)
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--faint)] active:text-[var(--red)]"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {examples.length > 30 && (
              <p className="px-1 text-[11.5px] text-[var(--faint)]">
                E mais {examples.length - 30} exemplos no acervo.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "leitura" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-[20px] bg-[var(--surface)] px-3.5 py-3">
            <span className="min-w-0">
              <span className="block text-[13px] font-bold text-[var(--text)]">
                Leitura automática
              </span>
              <span className="block text-[11.5px] leading-relaxed text-[var(--dim)]">
                Ele lê artigos da web sozinho ao abrir o app e em horário agendado
                (programação, Android, Roblox, IA, coragem…).
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.magicallyAutoRead}
              aria-label="Leitura automática do Magically Mini 1"
              onClick={() =>
                updateSettings({ magicallyAutoRead: !settings.magicallyAutoRead })
              }
              className={`h-8 w-14 shrink-0 rounded-full p-1 transition-colors ${
                settings.magicallyAutoRead ? "bg-[var(--accent)]" : "bg-[var(--surface-2)]"
              }`}
            >
              <span
                className={`block h-6 w-6 rounded-full bg-white transition-transform ${
                  settings.magicallyAutoRead ? "translate-x-6" : ""
                }`}
              />
            </button>
          </div>
          <div className="flex gap-2">
            <input
              {...FIELDS.magicallyAutoRead.topic}
              value={readTopic}
              onChange={(event) => setReadTopic(event.target.value)}
              placeholder="Tema para ele ler agora (vazio = fila dele)"
              aria-label="Tema de leitura do Magically Mini 1"
              className="h-11 min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => void readNow()}
              disabled={busy !== null}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              {busy === "leitura" ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <BookOpen size={15} />
              )}
              Ler agora
            </button>
          </div>
          <p className="text-[12px] text-[var(--dim)]">
            {readings.length} artigo(s) lidos e guardados no ambiente dele.
          </p>
          <div className="space-y-1.5">
            {readings.slice(0, 30).map((reading) => (
              <a
                key={reading.id}
                href={reading.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-2xl bg-[var(--surface)] px-3.5 py-2.5 active:bg-[var(--surface-2)]"
              >
                <span className="block truncate text-[13px] font-bold text-[var(--text)]">
                  {reading.title}
                </span>
                <span className="block truncate text-[11.5px] text-[var(--faint)]">
                  {reading.topic} · {new Date(reading.createdAt).toLocaleDateString("pt-BR")}
                </span>
              </a>
            ))}
            {readings.length === 0 && !loading && (
              <p className="py-3 text-[12.5px] leading-relaxed text-[var(--faint)]">
                Nenhuma leitura ainda. Toca em Ler agora que ele busca e lê os primeiros
                artigos.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "coragem" && (
        <div className="space-y-3">
          <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-[var(--dim)]">
            <Heart size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" />
            Ambiente de treino de coragem e diálogo: ele aprende a incentivar sem
            bajular, a conversar com clareza e a não desistir do usuário nem de si
            mesmo. São {byKind("coragem")} exemplos de coragem e {byKind("dialogo")} de
            diálogo no acervo.
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setTab("modelo");
                void askMagically(
                  "Estou com medo de mostrar meu projeto porque acho que está ruim. Me ajuda?",
                );
              }}
              disabled={busy !== null}
              className="rounded-full bg-[var(--accent)] px-4 py-3 text-[13.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              Testar a coragem dele agora
            </button>
            <button
              type="button"
              onClick={() =>
                props.onSendToAgent(
                  "Treina a coragem e os diálogos do Kaname Magically Mini 1: guarda 5 exemplos novos com treinar_magically (3 de coragem: medo de errar em público, vergonha de publicar, comparação com os outros; 2 de diálogo: explicar algo difícil de forma simples e conversar quando o usuário está cansado). Incentivo honesto, sem bajulação e sem emoji. Não responda como se fosse ele.",
                )
              }
              className="rounded-full border border-[var(--accent-deep)] px-4 py-3 text-[13.5px] font-bold text-[var(--accent-soft)]"
            >
              Mandar o agente treinar coragem e diálogo
            </button>
          </div>
          <div className="space-y-1.5">
            {examples
              .filter((e) => e.kind === "coragem" || e.kind === "dialogo")
              .slice(0, 20)
              .map((example) => (
                <div key={example.id} className="rounded-2xl bg-[var(--surface)] px-3.5 py-2.5">
                  <span className="mb-1 inline-block rounded-full bg-[rgb(var(--accent-rgb)/0.16)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--accent-soft)]">
                    {KIND_LABEL[example.kind]}
                  </span>
                  <p className="text-[12.5px] font-bold leading-relaxed text-[var(--text)]">
                    {example.prompt}
                  </p>
                  <p className="mt-0.5 line-clamp-3 text-[12px] leading-relaxed text-[var(--dim)]">
                    {example.response}
                  </p>
                </div>
              ))}
          </div>
          {runs.length > 0 && (
            <div>
              <p className="mb-1.5 text-[13px] font-bold text-[var(--text)]">
                Sessões recentes
              </p>
              <div className="space-y-1.5">
                {runs.slice(0, 8).map((run) => (
                  <div key={run.id} className="rounded-2xl bg-[var(--surface)] px-3.5 py-2.5">
                    <p className="truncate text-[12.5px] font-bold text-[var(--text)]">
                      {run.title}
                      {run.score !== null ? ` · ${run.score}/100` : ""}
                    </p>
                    <p className="truncate text-[11.5px] text-[var(--faint)]">
                      {run.summary} · {new Date(run.createdAt).toLocaleString("pt-BR")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
