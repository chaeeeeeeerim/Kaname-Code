// Arquivos do servidor embutidos no cliente, para a exportação do
// código-fonte em .zip (open source, app inteiro, nada escondido).
// O resto do código vai embutido no servidor (server/src/sourceCode.ts);
// estes ficam aqui porque o Bun não importa como texto um módulo que
// já faz parte do bundle do servidor — no cliente eles não são código
// executável, só texto. Na exportação, as duas partes se juntam no zip.

// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import actionsTs from "../../../server/src/actions.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import schemaTs from "../../../server/src/schema.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import sourceCodeTs from "../../../server/src/sourceCode.ts" with { type: "text" };
// @ts-ignore import de texto (Bun) — o TS não conhece type: "text"
import webTs from "../../../server/src/web.ts" with { type: "text" };

export const SERVER_SOURCE_FILES: { path: string; content: string }[] = [
  { path: "server/src/actions.ts", content: actionsTs },
  { path: "server/src/schema.ts", content: schemaTs },
  { path: "server/src/sourceCode.ts", content: sourceCodeTs },
  { path: "server/src/web.ts", content: webTs },
];
