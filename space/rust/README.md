# Núcleo Rust do Kaname Code

O Kaname Code roda no navegador (é um Space), então a casca visual
continua web (React + TypeScript em `client/`). As rotinas pesadas que
travavam a interface num celular fraco vivem aqui, em Rust compilado
para WebAssembly:

- **Busca em pacotes de extensões** (`buscar_no_plugin`): o pacote
  inteiro de um plugin/skill pesado sobe uma vez para a memória do
  módulo (índice residente) e as buscas seguintes não recodificam nem
  recopiam megabytes — nem alocam a cópia em minúsculas que o
  JavaScript fazia de cada arquivo.
- **Relevância dos arquivos do pacote** para o pedido do usuário
  (o que entra no contexto e o que fica no índice, lido sob demanda).
- **CRC32** de cada arquivo do ZIP de código-fonte (slicing-by-8).
- **Base64** de ler/commitar arquivo no GitHub.
- **Busca fuzzy** de modelos e extensões ("glm53" acha GLM 5.3).

A ponte com o JavaScript é `client/src/lib/rustCore.ts`: carrega o
módulo preguiçosamente depois que a tela abre e, se o WebAssembly
não estiver disponível, cada função cai para o caminho JavaScript
equivalente, com a mesma semântica — nenhuma função some.

## Como recompilar

Pré-requisito: Rust com o alvo `wasm32-unknown-unknown`:

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --target wasm32-unknown-unknown
```

Depois, da raiz do projeto:

```sh
sh rust/build-wasm.sh
```

Isso roda os testes (`cargo test`), compila em release
(`opt-level=3`, LTO, sem panic) e embute o binário em base64 em
`client/src/lib/rustCoreWasm.ts`, que é o arquivo que o app carrega.
Sem wasm-bindgen: a ABI é C mínima sobre a memória do módulo
(`kc_alloc`/`kc_dealloc` + funções `kc_*`), sem imports — o módulo
não pede nada ao navegador.
