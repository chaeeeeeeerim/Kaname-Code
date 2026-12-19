// Visualizador de artefatos  — o site/app/documento que o agente
// criou abre aqui dentro, sem executar por fora: prévia ao vivo
// (iframe isolado), código editável, console com logs/erros, baixar
// e apagar. Também tem a lista de artefatos salvos.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Code2,
  Copy,
  Download,
  LayoutGrid,
  Loader2,
  Monitor,
  Play,
  RotateCw,
  Smartphone,
  TerminalSquare,
  Trash2,
  X,
} from "lucide-react";
import {
  ARTIFACT_KIND_LABEL,
  artifactFileName,
  buildArtifactHtml,
  type Artifact,
} from "../lib/artifacts";
import { downloadUrl } from "../lib/media";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

type ViewerTab = "previa" | "codigo" | "console";

export function ArtifactViewer(props: {
  artifact: Artifact;
  onClose: () => void;
  onSave: (artifact: Artifact) => Promise<Artifact>;
  onDelete: (id: number) => Promise<void>;
  /** Console capturado vai para o app (ferramenta ler_console_artefato). */
  onConsole: (text: string) => void;
}) {
  const [artifact, setArtifact] = useState(props.artifact);
  const [tab, setTab] = useState<ViewerTab>("previa");
  const [draft, setDraft] = useState(props.artifact.code);
  const [titleDraft, setTitleDraft] = useState(props.artifact.title);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [phoneWidth, setPhoneWidth] = useState(false);
  const [consoleLines, setConsoleLines] = useState<{ level: string; text: string }[]>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    setArtifact(props.artifact);
    setDraft(props.artifact.code);
    setTitleDraft(props.artifact.title);
    setConsoleLines([]);
    setTab("previa");
  }, [props.artifact]);

  // console do artefato (postMessage da ponte injetada na prévia)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        __kanameArtifactConsole?: boolean;
        level?: string;
        text?: string;
      } | null;
      if (!data?.__kanameArtifactConsole) return;
      if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
      setConsoleLines((prev) =>
        [...prev.slice(-199), { level: data.level ?? "log", text: data.text ?? "" }],
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    props.onConsole(
      consoleLines.map((l) => `[${l.level}] ${l.text}`).join("\n"),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consoleLines]);

  const previewHtml = useMemo(
    () =>
      buildArtifactHtml({
        title: artifact.title,
        kind: artifact.kind,
        language: artifact.language,
        code: artifact.code,
      }),
    [artifact],
  );

  const dirty = draft !== artifact.code || titleDraft.trim() !== artifact.title;
  const errorCount = consoleLines.filter((l) => l.level === "error").length;

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await props.onSave({
       ...artifact,
        title: titleDraft.trim() || artifact.title,
        code: draft,
      });
      setArtifact(updated);
      setDraft(updated.code);
      setTitleDraft(updated.title);
      setConsoleLines([]);
      setReloadKey((k) => k + 1);
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
      setTab("previa");
    } finally {
      setSaving(false);
    }
  };

  const download = () => {
    const isHtml = artifact.kind === "html";
    const content = isHtml ? previewHtml : artifact.code;
    const blob = new Blob([content], {
      type: isHtml ? "text/html;charset=utf-8" : "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    downloadUrl(url, artifactFileName(artifact));
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const tabs: { id: ViewerTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "previa", label: "Prévia", icon: <Play size={14} /> },
    { id: "codigo", label: "Código", icon: <Code2 size={14} /> },
    {
      id: "console",
      label: "Console",
      icon: <TerminalSquare size={14} />,
      badge: errorCount > 0 ? errorCount : undefined,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)] text-[var(--text)]"
      role="dialog"
      aria-label={`Artefato ${artifact.title}`}
    >
      <header className="flex items-center gap-2 px-3 pb-2 pt-safe sm:px-4">
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Fechar artefato e voltar para a conversa"
          className="mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] active:bg-[var(--surface-2)]"
        >
          <X size={18} />
        </button>
        <span className="mt-2 min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-bold">{artifact.title}</span>
          <span className="block text-[11px] text-[var(--faint)]">
            {ARTIFACT_KIND_LABEL[artifact.kind]}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            setConsoleLines([]);
            setReloadKey((k) => k + 1);
          }}
          aria-label="Recarregar a prévia do artefato"
          className="mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--dim)] active:bg-[var(--surface-2)]"
        >
          <RotateCw size={16} />
        </button>
        <button
          type="button"
          onClick={() => setPhoneWidth((v) => !v)}
          aria-label={phoneWidth ? "Ver prévia em largura total" : "Ver prévia em largura de celular"}
          className={`mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-[var(--surface-2)] ${
            phoneWidth ? "bg-[rgb(var(--accent-rgb)/0.16)] text-[var(--accent-soft)]" : "bg-[var(--surface)] text-[var(--dim)]"
          }`}
        >
          {phoneWidth ? <Monitor size={16} /> : <Smartphone size={16} />}
        </button>
        <button
          type="button"
          onClick={download}
          aria-label="Baixar o artefato como arquivo"
          className="mt-2 flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12.5px] font-bold text-[var(--on-accent)] active:opacity-80"
        >
          <Download size={15} /> Baixar
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2 sm:px-4" role="tablist" aria-label="Abas do artefato">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            aria-label={`Aba ${t.label} do artefato${t.badge ? ` (${t.badge} erro(s))` : ""}`}
            className={`flex min-h-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-bold ${
              tab === t.id
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "bg-[var(--surface)] text-[var(--dim)] active:bg-[var(--surface-2)]"
            }`}
          >
            {t.icon} {t.label}
            {t.badge ? (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--red)] px-1 text-[10.5px] font-bold text-[#2a0e0e]">
                {t.badge}
              </span>
            ) : null}
          </button>
        ))}
        <span className="flex-1" />
        {confirmDelete ? (
          <>
            <button
              type="button"
              onClick={() => void props.onDelete(artifact.id).then(props.onClose)}
              className="min-h-0 rounded-full bg-[var(--red)] px-3 py-2 text-[12px] font-bold text-[#2a0e0e]"
            >
              Apagar mesmo
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="min-h-0 rounded-full bg-[var(--surface)] px-3 py-2 text-[12px] text-[var(--dim)]"
            >
              Voltar
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="Apagar este artefato"
            className="flex min-h-0 items-center gap-1 rounded-full bg-[var(--surface)] px-3 py-2 text-[12px] text-[var(--dim)] active:text-[var(--red)]"
          >
            <Trash2 size={13} /> Apagar
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 px-3 pb-safe sm:px-4">
        {tab === "previa" && (
          <div className="flex h-full justify-center pb-3">
            <iframe
              key={reloadKey}
              ref={iframeRef}
              title={`Prévia do artefato ${artifact.title}`}
              srcDoc={previewHtml}
              sandbox="allow-scripts allow-modals allow-forms allow-popups allow-downloads"
              className="h-full rounded-[20px] border border-[var(--border)] bg-white"
              style={{ width: phoneWidth ? "min(390px, 100%)" : "100%" }}
            />
          </div>
        )}

        {tab === "codigo" && (
          <div className="flex h-full flex-col pb-3">
            <input
              {...FIELDS.saveArtifact.title}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              aria-label="Título do artefato"
              className="mb-2 h-11 shrink-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-[13.5px] font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <textarea
              {...FIELDS.saveArtifact.code}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={`Código do artefato (${artifact.language})`}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className="min-h-0 flex-1 resize-none rounded-[20px] border border-[var(--border)] bg-[var(--code-bg)] px-4 py-3 font-mono text-[12.5px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-2 flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void save()}
                disabled={!dirty || saving}
                className="flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2.5 text-[13px] font-bold text-[var(--on-accent)] disabled:opacity-40"
              >
                {saving && <Loader2 size={15} className="animate-spin" />}
                {saved ? "Salvo" : "Salvar e testar"}
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(draft).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }).catch(() => undefined);
                }}
                className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2.5 text-[13px] text-[var(--dim)]"
              >
                <Copy size={14} /> {copied ? "Copiado" : "Copiar código"}
              </button>
              <span className="flex items-center text-[11.5px] text-[var(--faint)]">
                {draft.split("\n").length} linhas · {draft.length.toLocaleString("pt-BR")} caracteres
              </span>
            </div>
          </div>
        )}

        {tab === "console" && (
          <div className="h-full overflow-y-auto rounded-[20px] border border-[var(--border)] bg-[var(--code-bg)] p-4 pb-6 font-mono text-[12px] leading-relaxed">
            {consoleLines.length === 0 ? (
              <p className="font-sans text-[13px] text-[var(--faint)]">
                Nenhum log ou erro ainda. Abre a prévia e usa o artefato — o que ele imprimir
                no console (e qualquer erro de JavaScript) aparece aqui. Se quebrar, pede na
                conversa: “corrige o erro do artefato” que o agente lê este console.
              </p>
            ) : (
              consoleLines.map((line, i) => (
                <p
                  key={i}
                  className={`whitespace-pre-wrap break-words ${
                    line.level === "error"
                      ? "text-[var(--red)]"
                      : line.level === "warn"
                        ? "text-[var(--amber)]"
                        : "text-[var(--dim)]"
                  }`}
                >
                  <span className="text-[var(--faint)]">[{line.level}]</span> {line.text}
                </p>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Lista de artefatos salvos (painel /artefatos). */
export function ArtifactsPanel(props: {
  artifacts: Artifact[];
  loading: boolean;
  onOpen: (artifact: Artifact) => void;
  onDelete: (id: number) => Promise<void>;
}) {
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  if (props.loading) {
    return (
      <p className="flex items-center gap-2 py-6 text-[13px] text-[var(--dim)]">
        <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> Carregando artefatos…
      </p>
    );
  }
  if (props.artifacts.length === 0) {
    return (
      <div className="py-4 text-[13px] leading-relaxed text-[var(--dim)]">
        <p className="flex items-center gap-2 font-bold text-[var(--text)]">
          <LayoutGrid size={16} className="text-[var(--accent)]" /> Nenhum artefato ainda
        </p>
        <p className="mt-2">Peça na conversa, por exemplo: “cria um site em artefato”.</p>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      {props.artifacts.map((artifact) => (
        <div
          key={artifact.id}
          className="flex items-center gap-2 rounded-[20px] bg-[var(--surface)] p-2.5"
        >
          <button
            type="button"
            onClick={() => props.onOpen(artifact)}
            aria-label={`Abrir artefato ${artifact.title}`}
            className="min-w-0 flex-1 px-1.5 text-left"
          >
            <span className="block truncate text-[13.5px] font-bold text-[var(--text)]">
              {artifact.title}
            </span>
            <span className="block text-[11.5px] text-[var(--faint)]">
              {ARTIFACT_KIND_LABEL[artifact.kind]} ·{" "}
              {new Date(artifact.updatedAt).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "short",
              })}{" "}
              {new Date(artifact.updatedAt).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </button>
          {confirmDelete === artifact.id ? (
            <>
              <button
                type="button"
                onClick={() => {
                  void props.onDelete(artifact.id);
                  setConfirmDelete(null);
                }}
                className="min-h-0 shrink-0 rounded-full bg-[var(--red)] px-3 py-1.5 text-[11.5px] font-bold text-[#2a0e0e]"
              >
                Apagar
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-0 shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-[11.5px] text-[var(--dim)]"
              >
                Voltar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => props.onOpen(artifact)}
                aria-label={`Testar artefato ${artifact.title}`}
                className="flex min-h-0 shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-bold text-[var(--on-accent)]"
              >
                <Play size={12} /> abrir
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(artifact.id)}
                aria-label={`Apagar artefato ${artifact.title}`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--faint)] active:text-[var(--red)]"
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
