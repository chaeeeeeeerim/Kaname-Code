// Ambiente interno  — a tela do "computador" da conversa: arquivos
// que o agente (e você) criam e editam, execução em teste, testes,
// build que vira artefato e download do projeto inteiro em .zip.
// JavaScript roda de verdade na caixa isolada; Python/shell/CLI de
// computador não rodam no navegador e a tela fala isso sem fingir.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FileCode2,
  FlaskConical,
  Hammer,
  Loader2,
  Play,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import type { Artifact } from "../lib/artifacts";
import { runInSandbox } from "../lib/extRuntime";
import { downloadUrl, extractZip } from "../lib/media";
import {
  buildApkScaffold,
  buildWorkspace,
  detectProject,
  formatWorkspaceSize,
  isRunnableJs,
  isTestFile,
  normalizeWorkspacePath,
  type WorkspaceFile,
} from "../lib/workspace";
import { buildIpaScaffold } from "../lib/xclaude";
import { createZip } from "../lib/zip";

export function WorkspacePanel(props: {
  sessionId: number | null;
  ensureSession: () => Promise<number>;
  onClose: () => void;
  onOpenArtifact: (artifact: Artifact) => void;
  onDataChanged: () => void;
}) {
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newPath, setNewPath] = useState("");
  const [output, setOutput] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const sessionRef = useRef<number | null>(props.sessionId);
  sessionRef.current = props.sessionId;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sessionId = sessionRef.current ?? (await props.ensureSession());
      sessionRef.current = sessionId;
      const { files: rows } = await api.listWorkspaceFiles({ sessionId });
      setFiles(rows);
      setSelected((prev) => {
        const keep = prev && rows.some((f) => f.path === prev) ? prev : rows[0]?.path ?? null;
        const file = rows.find((f) => f.path === keep);
        setDraft(file?.content ?? "");
        return keep;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui abrir o ambiente.");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedFile = files.find((f) => f.path === selected) ?? null;
  const dirty = selectedFile !== null && draft !== selectedFile.content;

  const select = (path: string) => {
    setSelected(path);
    setDraft(files.find((f) => f.path === path)?.content ?? "");
    setConfirmDelete(null);
  };

  const saveDraft = async (): Promise<WorkspaceFile[]> => {
    if (!selectedFile || !dirty) return files;
    const sessionId = sessionRef.current ?? (await props.ensureSession());
    const { file } = await api.saveWorkspaceFile({
      sessionId,
      path: selectedFile.path,
      content: draft,
    });
    const next = files.map((f) => (f.path === file.path ? file : f));
    setFiles(next);
    props.onDataChanged();
    return next;
  };

  const createFile = async () => {
    const path = normalizeWorkspacePath(newPath);
    if (!path) {
      setError("Caminho inválido: usa letras, números, ponto, hífen e / (ex.: index.html, src/app.js).");
      return;
    }
    setError(null);
    setBusy("criar");
    try {
      const sessionId = sessionRef.current ?? (await props.ensureSession());
      const existing = files.find((f) => f.path === path);
      const starter =
        existing?.content ??
        (path.endsWith(".html")
          ? `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Meu site</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<h1>Olá</h1>\n<script src="app.js"></script>\n</body>\n</html>\n`
          : isRunnableJs(path)
            ? `console.log("Olá do ambiente");\n`
            : "");
      const { file } = await api.saveWorkspaceFile({ sessionId, path, content: starter });
      const next = existing
        ? files.map((f) => (f.path === path ? file : f))
        : [...files, file].sort((a, b) => a.path.localeCompare(b.path));
      setFiles(next);
      setSelected(path);
      setDraft(file.content);
      setNewPath("");
      props.onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui criar o arquivo.");
    } finally {
      setBusy(null);
    }
  };

  const deleteFile = async (path: string) => {
    const sessionId = sessionRef.current ?? (await props.ensureSession());
    await api.deleteWorkspaceFile({ sessionId, path }).catch(() => undefined);
    const next = files.filter((f) => f.path !== path);
    setFiles(next);
    setConfirmDelete(null);
    if (selected === path) {
      setSelected(next[0]?.path ?? null);
      setDraft(next[0]?.content ?? "");
    }
    props.onDataChanged();
  };

  const virtualFs = (list: WorkspaceFile[]) =>
    Object.fromEntries(list.map((f) => [`/ambiente/${f.path}`, f.content]));

  const persistWritten = async (
    written: { path: string; content: string }[],
    current: WorkspaceFile[],
  ): Promise<WorkspaceFile[]> => {
    let next = current;
    const sessionId = sessionRef.current ?? (await props.ensureSession());
    for (const w of written) {
      const path = normalizeWorkspacePath(w.path.replace(/^\/(ambiente|projeto)\//, ""));
      if (!path) continue;
      const { file } = await api.saveWorkspaceFile({ sessionId, path, content: w.content });
      next = next.some((f) => f.path === path)
        ? next.map((f) => (f.path === path ? file : f))
        : [...next, file].sort((a, b) => a.path.localeCompare(b.path));
    }
    if (written.length > 0) {
      setFiles(next);
      props.onDataChanged();
    }
    return next;
  };

  const runFile = async () => {
    if (!selectedFile) return;
    if (!isRunnableJs(selectedFile.path)) {
      setOutput(
        selectedFile.path.endsWith(".html")
          ? "HTML não se executa assim: toca em construir build, que gera o site e abre como artefato aqui dentro."
          : selectedFile.path.endsWith(".py")
            ? `Python não roda no navegador. Baixa o ambiente em .zip e roda no computador/Termux: python3 ${selectedFile.path}`
            : `Só JavaScript (.js/.mjs) executa dentro do app. ${selectedFile.path} pode ser editado, baixado em .zip e rodado no computador.`,
      );
      return;
    }
    setBusy("executar");
    setOutput(`executando ${selectedFile.path}…`);
    try {
      const current = await saveDraft();
      const result = await runInSandbox({
        mode: "script",
        scriptPath: `/ambiente/${selectedFile.path}`,
        files: virtualFs(current),
        cwd: "/ambiente",
      });
      await persistWritten(result.writtenFiles, current);
      setOutput(
        [
          result.ok ? `OK: ${selectedFile.path} rodou (exit ${result.exitCode})` : `Erro: ${selectedFile.path} falhou`,
         ...result.logs,
          result.resultText ? `retorno: ${result.resultText}` : "",
          result.error ? `erro: ${result.error}` : "",
          result.writtenFiles.length > 0
            ? `Arquivos gerados: ${result.writtenFiles.map((f) => f.path).join(", ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } finally {
      setBusy(null);
    }
  };

  const runTests = async () => {
    const current = await saveDraft();
    const tests = current.filter((f) => isTestFile(f.path) && isRunnableJs(f.path));
    if (tests.length === 0) {
      setOutput(
        "Nenhum teste no ambiente. Cria um arquivo como testes/app.test.js (console.assert ou throw para falhar) — ou pede na conversa: “cria testes e roda”.",
      );
      return;
    }
    setBusy("testes");
    setOutput(`rodando ${tests.length} teste(s)…`);
    try {
      const lines: string[] = [];
      let passed = 0;
      let list = current;
      for (const test of tests.slice(0, 20)) {
        const result = await runInSandbox({
          mode: "script",
          scriptPath: `/ambiente/${test.path}`,
          files: virtualFs(list),
          cwd: "/ambiente",
          timeoutMs: 15_000,
        });
        list = await persistWritten(result.writtenFiles, list);
        const failed =
          !result.ok || result.logs.some((l) => /assertion failed|\[error\]/i.test(l));
        if (!failed) passed += 1;
        lines.push(
          `${failed ? "Erro" : "OK"} ${test.path}`,
         ...result.logs,
         ...(result.error ? [`erro: ${result.error}`] : []),
        );
      }
      setOutput(`testes: ${passed}/${Math.min(tests.length, 20)} passaram\n\n${lines.join("\n")}`);
    } finally {
      setBusy(null);
    }
  };

  const build = async () => {
    setBusy("build");
    setOutput("Construindo build…");
    try {
      const current = await saveDraft();
      const report = buildWorkspace(current);
      const text = [
       ...report.lines,
       ...report.errors.map((e) => `Erro: ${e}`),
       ...report.warnings.map((w) => `Aviso: ${w}`),
      ].join("\n");
      setOutput(text);
      if (report.html && report.ok) {
        const sessionId = sessionRef.current ?? (await props.ensureSession());
        const { artifact } = await api.saveArtifact({
          id: null,
          sessionId,
          title: report.title.slice(0, 160),
          kind: "html",
          language: "html",
          code: report.html,
        });
        props.onDataChanged();
        props.onOpenArtifact(artifact);
      }
    } finally {
      setBusy(null);
    }
  };

  const buildApk = async () => {
    setBusy("apk");
    try {
      const current = await saveDraft();
      const scaffold = buildApkScaffold(current);
      const sessionId = sessionRef.current ?? (await props.ensureSession());
      let next = current;
      for (const file of scaffold.files) {
        const path = normalizeWorkspacePath(file.path);
        if (!path) continue;
        const { file: saved } = await api.saveWorkspaceFile({
          sessionId,
          path,
          content: file.content,
        });
        next = next.some((f) => f.path === path)
          ? next.map((f) => (f.path === path ? saved : f))
          : [...next, saved].sort((a, b) => a.path.localeCompare(b.path));
      }
      setFiles(next);
      props.onDataChanged();
      setOutput(
        [
          ...scaffold.instructions,
          "",
          "Na conversa, pede: \u201ccommita no repo e gera o APK\u201d que o agente commita projeto + workflow e o Actions compila. Sem repo, baixa o .zip daqui e segue o COMO-GERAR-O-APK.md.",
        ].join("\n"),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui preparar o APK.");
    } finally {
      setBusy(null);
    }
  };

  const buildIpa = async () => {
    setBusy("ipa");
    try {
      const current = await saveDraft();
      const scaffold = buildIpaScaffold(current);
      const sessionId = sessionRef.current ?? (await props.ensureSession());
      let next = current;
      for (const file of scaffold.files) {
        const path = normalizeWorkspacePath(file.path);
        if (!path) continue;
        const { file: saved } = await api.saveWorkspaceFile({
          sessionId,
          path,
          content: file.content,
        });
        next = next.some((f) => f.path === path)
          ? next.map((f) => (f.path === path ? saved : f))
          : [...next, saved].sort((a, b) => a.path.localeCompare(b.path));
      }
      setFiles(next);
      props.onDataChanged();
      setOutput(
        [
          ...scaffold.instructions,
          "",
          "Na conversa, pede: \u201ccommita no repo e gera o IPA\u201d que o agente commita projeto + workflow e o Actions (macOS) compila com o xclaude. Sem repo, baixa o .zip daqui e segue o COMO-GERAR-O-IPA.md.",
        ].join("\n"),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui preparar o IPA.");
    } finally {
      setBusy(null);
    }
  };

  const downloadZip = async () => {
    const current = await saveDraft();
    if (current.length === 0) {
      setOutput("Ambiente vazio: cria arquivos primeiro para baixar o .zip.");
      return;
    }
    const blob = await createZip(
      current.map((f) => ({ path: `ambiente/${f.path}`, content: f.content })),
    );
    const url = URL.createObjectURL(blob);
    downloadUrl(url, "ambiente-kaname.zip");
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setOutput(`.zip baixado com ${current.length} arquivo(s) do ambiente.`);
  };

  const importFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy("importar");
    try {
      const sessionId = sessionRef.current ?? (await props.ensureSession());
      let next = files;
      let imported = 0;
      const saveOne = async (path: string, content: string) => {
        const { file: saved } = await api.saveWorkspaceFile({ sessionId, path, content });
        next = next.some((f) => f.path === path)
          ? next.map((f) => (f.path === path ? saved : f))
          : [...next, saved].sort((a, b) => a.path.localeCompare(b.path));
        imported += 1;
      };
      for (const file of Array.from(list).slice(0, 20)) {
        if (/\.zip$/i.test(file.name)) {
          const { files: zipFiles, skipped } = await extractZip(
            await file.arrayBuffer(),
          );
          const folder = file.name.replace(/\.zip$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-");
          for (const zipFile of zipFiles) {
            const path = normalizeWorkspacePath(`anexos/${folder}/${zipFile.path}`);
            if (path) await saveOne(path, zipFile.content.slice(0, 1_000_000));
          }
          if (skipped.length > 0) {
            setOutput(
              `ZIP extraído: ${zipFiles.length} arquivo(s) em anexos/${folder}/. Pulados: ${skipped.slice(0, 6).join(", ")}${skipped.length > 6 ? "…" : ""}`,
            );
          }
          continue;
        }
        const path = normalizeWorkspacePath(file.name);
        if (!path) continue;
        await saveOne(path, (await file.text()).slice(0, 1_000_000));
      }
      setFiles(next);
      props.onDataChanged();
      setOutput((prev) =>
        prev.startsWith("ZIP extraído")
          ? prev
          : `${imported} arquivo(s) importados para o ambiente.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui importar.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)] text-[var(--text)]"
      role="dialog"
      aria-label="Ambiente interno da conversa"
    >
      <header className="flex items-center gap-2 px-3 pb-2 pt-safe sm:px-4">
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Fechar o ambiente e voltar para a conversa"
          className="mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] active:bg-[var(--surface-2)]"
        >
          <X size={18} />
        </button>
        <span className="mt-2 min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-bold">Ambiente interno</span>
        </span>
        <button
          type="button"
          onClick={() => void downloadZip()}
          aria-label="Baixar o ambiente inteiro em ZIP"
          className="mt-2 flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 text-[12.5px] font-bold text-[var(--dim)] active:bg-[var(--surface-2)]"
        >
          <Download size={15} />.zip
        </button>
      </header>

      <div className="flex flex-wrap gap-1.5 px-3 pb-2 sm:px-4">
        <button
          type="button"
          onClick={() => void runFile()}
          disabled={!selectedFile || busy !== null}
          aria-label="Executar o arquivo selecionado em teste"
          className="flex min-h-0 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--on-accent)] disabled:opacity-40"
        >
          {busy === "executar" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
          Executar
        </button>
        <button
          type="button"
          onClick={() => void runTests()}
          disabled={busy !== null}
          aria-label="Rodar os testes do ambiente"
          className="flex min-h-0 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--dim)] disabled:opacity-40"
        >
          {busy === "testes" ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />}
          Rodar testes
        </button>
        <button
          type="button"
          onClick={() => void build()}
          disabled={busy !== null}
          aria-label="Construir o build do ambiente e abrir como artefato"
          className="flex min-h-0 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--dim)] disabled:opacity-40"
        >
          {busy === "build" ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />}
          Construir build
        </button>
        <button
          type="button"
          onClick={() => void buildApk()}
          disabled={busy !== null}
          aria-label="Preparar o build do APK com workflow do GitHub Actions"
          className="flex min-h-0 shrink-0 items-center gap-1.5 rounded-full bg-[rgb(var(--accent-rgb)/0.16)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--accent-soft)] disabled:opacity-40"
        >
          {busy === "apk" ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />}
          Gerar APK
        </button>
        <button
          type="button"
          onClick={() => void buildIpa()}
          disabled={busy !== null}
          aria-label="Preparar o build do IPA com o xclaude no GitHub Actions (macOS)"
          className="flex min-h-0 shrink-0 items-center gap-1.5 rounded-full bg-[rgb(var(--accent-rgb)/0.16)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--accent-soft)] disabled:opacity-40"
        >
          {busy === "ipa" ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />}
          Gerar IPA
        </button>
        <button
          type="button"
          onClick={() => importRef.current?.click()}
          aria-label="Importar arquivo do aparelho para o ambiente"
          className="flex min-h-0 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--dim)]"
        >
          <Upload size={14} /> Importar
        </button>
        <input
          ref={importRef}
          type="file"
          multiple
          aria-label="Escolher arquivos para importar para o ambiente"
          className="hidden"
          onChange={(e) => {
            void importFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 && detectProject(files).kind !== "desconhecido" && (
        <p className="px-4 pb-2 text-[12px] text-[var(--dim)]">
          Projeto detectado:{" "}
          <span className="font-bold text-[var(--accent-soft)]">
            {detectProject(files).label}
          </span>
          {detectProject(files).root ? ` em ${detectProject(files).root}/` : ""} — Gerar
          APK prepara o workflow que compila de verdade no GitHub Actions.
        </p>
      )}
      {error && <p className="px-4 pb-2 text-[12.5px] text-[var(--red)]">{error}</p>}

      <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-safe sm:flex-row sm:px-4">
        <div className="flex max-h-[32%] shrink-0 flex-col overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)] sm:max-h-none sm:w-64">
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {loading ? (
              <p className="flex items-center gap-2 px-2 py-3 text-[12.5px] text-[var(--dim)]">
                <Loader2 size={14} className="animate-spin text-[var(--accent)]" /> Abrindo o ambiente…
              </p>
            ) : files.length === 0 ? (
              <p className="px-2 py-3 text-[12.5px] leading-relaxed text-[var(--faint)]">
                Ambiente vazio. Crie um arquivo aqui embaixo ou peça na conversa.
              </p>
            ) : (
              files.map((file) => (
                <div key={file.path} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => select(file.path)}
                    aria-label={`Abrir arquivo ${file.path}`}
                    aria-current={selected === file.path ? "true" : undefined}
                    className={`flex min-h-0 min-w-0 flex-1 items-center gap-2 rounded-2xl px-2.5 py-2 text-left text-[12.5px] ${
                      selected === file.path
                        ? "bg-[rgb(var(--accent-rgb)/0.14)] font-bold text-[var(--text)]"
                        : "text-[var(--dim)] active:bg-[var(--surface-2)]"
                    }`}
                  >
                    <FileCode2 size={14} className="shrink-0 text-[var(--accent)]" />
                    <span className="min-w-0 flex-1 truncate">{file.path}</span>
                    <span className="shrink-0 text-[10.5px] text-[var(--faint)]">
                      {formatWorkspaceSize(file.content.length)}
                    </span>
                  </button>
                  {confirmDelete === file.path ? (
                    <button
                      type="button"
                      onClick={() => void deleteFile(file.path)}
                      aria-label={`Confirmar apagar ${file.path}`}
                      className="min-h-0 shrink-0 rounded-full bg-[var(--red)] px-2.5 py-1 text-[11px] font-bold text-[#2a0e0e]"
                    >
                      Apagar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(file.path)}
                      aria-label={`Apagar arquivo ${file.path}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--faint)] active:text-[var(--red)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="flex shrink-0 gap-1.5 border-t border-[var(--border)] p-2">
            <input
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void createFile();
              }}
              placeholder="Novo arquivo: index.html"
              aria-label="Caminho do novo arquivo do ambiente"
              autoCapitalize="off"
              autoCorrect="off"
              className="h-10 min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => void createFile()}
              disabled={!newPath.trim() || busy !== null}
              aria-label="Criar arquivo no ambiente"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] disabled:opacity-40"
            >
              <Plus size={17} />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 pb-3">
          {selectedFile ? (
            <>
              <p className="flex shrink-0 items-center gap-2 px-1 text-[12px] text-[var(--faint)]">
                <span className="truncate font-bold text-[var(--dim)]">{selectedFile.path}</span>
                {dirty && <span className="text-[var(--amber)]">● Não salvo</span>}
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => void saveDraft().then(() => setOutput(`${selectedFile.path} salvo.`))}
                  disabled={!dirty}
                  className="min-h-0 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--on-accent)] disabled:opacity-40"
                >
                  Salvar
                </button>
              </p>
              <textarea
                {...FIELDS.saveWorkspaceFile.content}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label={`Conteúdo de ${selectedFile.path}`}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                className="min-h-[180px] flex-1 resize-none rounded-[20px] border border-[var(--border)] bg-[var(--code-bg)] px-4 py-3 font-mono text-[12.5px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center rounded-[20px] border border-dashed border-[var(--border)] p-6 text-center text-[13px] leading-relaxed text-[var(--faint)]">
              Nenhum arquivo selecionado. O agente escreve aqui com as ferramentas do
              ambiente — ou cria o primeiro arquivo na lista.
            </div>
          )}
          {output && (
            <pre
              aria-label="Saída da execução, testes ou build"
              className="max-h-[36%] shrink-0 overflow-y-auto whitespace-pre-wrap break-words rounded-[20px] border border-[var(--border)] bg-[var(--code-bg)] p-4 font-mono text-[12px] leading-relaxed text-[var(--dim)]"
            >
              {output}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
