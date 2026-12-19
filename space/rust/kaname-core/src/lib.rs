//! Núcleo pesado do Kaname Code, em Rust, compilado para WebAssembly.
//!
//! O Kaname Code roda no navegador (é um Space), então a casca visual
//! continua web — mas as rotinas que travavam a interface num celular
//! fraco (Galaxy A06) vivem aqui, compiladas:
//!
//! - busca de termo em TODOS os arquivos de um plugin/skill pesado
//!   (`buscar_no_plugin`), sem alocar uma cópia em minúsculas de cada
//!   arquivo como o JavaScript fazia;
//! - relevância dos arquivos do pacote para o pedido do usuário
//!   (contagem de ocorrências de vários termos numa passada só);
//! - CRC32 de cada arquivo do ZIP de código-fonte (megabytes);
//! - base64 de ler/commitar arquivo no GitHub (sem laço char a char);
//! - pontuação fuzzy para buscar modelos/extensões digitando.
//!
//! A interface com o JavaScript é uma ABI C mínima sobre a memória do
//! módulo: o JS aloca com `kc_alloc`, escreve os bytes, chama a função
//! e libera com `kc_dealloc`. Sem wasm-bindgen, sem imports — o módulo
//! não pede nada ao navegador e instancia em qualquer lugar. Se o
//! WebAssembly falhar no aparelho, o app usa o caminho JavaScript
//! equivalente (mesma semântica), então nenhuma função some.
//!
//! Semântica de busca: insensível a maiúsculas só no ASCII (A-Z/a-z).
//! Os termos de relevância já chegam normalizados (sem acento, em
//! minúsculas) e o termo de `buscar_no_plugin` chega em minúsculas;
//! caractere acentuado no conteúdo não casa com termo sem acento —
//! exatamente como acontecia com `toLowerCase().indexOf()` antes.
//! Ocorrências não se sobrepõem: depois de um acerto, a busca continua
//! depois dele, igual ao laço `indexOf(termo, at + termo.length)`.

// ---------------------------------------------------------------------
// Memória: o JS aloca/escreve/libera buffers aqui dentro.
// ---------------------------------------------------------------------

/// Aloca `len` bytes e devolve o ponteiro (0 se `len` for 0).
#[no_mangle]
pub extern "C" fn kc_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return core::ptr::null_mut();
    }
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    core::mem::forget(buf);
    ptr
}

/// Libera um buffer alocado com `kc_alloc` (mesmo `len`).
///
/// # Safety
/// `ptr`/`len` têm que ser exatamente os de um `kc_alloc` anterior.
#[no_mangle]
pub unsafe extern "C" fn kc_dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    drop(Vec::from_raw_parts(ptr, 0, len));
}

/// Versão da ABI (o JS confere antes de usar as funções).
#[no_mangle]
pub extern "C" fn kc_version() -> u32 {
    1
}

#[inline]
fn fold(byte: u8) -> u8 {
    if byte.is_ascii_uppercase() {
        byte + 32
    } else {
        byte
    }
}

/// Confere se `needle` (já em minúsculas) casa em `haystack` na
/// posição `at`, insensível a maiúsculas ASCII e Latin-1 em UTF-8
/// (Á/á, Ç/ç…: sequências 0xC3 0x80–0x9E viram 0xC3 0xA0–0xBE, como o
/// `toLowerCase()` do JavaScript fazia). Termo sem acento continua
/// não casando com conteúdo acentuado, igual a antes.
fn matches_at(haystack: &[u8], needle: &[u8], at: usize) -> bool {
    let mut j = 0usize;
    while j < needle.len() {
        let n = needle[j];
        let h = haystack[at + j];
        if n == 0xC3 && h == 0xC3 && j + 1 < needle.len() {
            let n2 = needle[j + 1];
            let mut h2 = haystack[at + j + 1];
            if (0x80..=0x9E).contains(&h2) && h2 != 0x97 {
                h2 += 0x20;
            }
            if h2 != n2 {
                return false;
            }
            j += 2;
            continue;
        }
        if fold(h) != fold(n) {
            return false;
        }
        j += 1;
    }
    true
}

/// Próximo byte igual a `a` ou `b` a partir de `from` (memchr SWAR:
/// 8 bytes por vez, sem SIMD — o wasm32 básico não garante SIMD em
/// aparelho fraco, e SWAR já corta a maior parte do laço).
fn memchr2(haystack: &[u8], a: u8, b: u8, from: usize) -> Option<usize> {
    #[inline]
    fn has_byte(word: u64, byte: u8) -> u64 {
        let x = word ^ u64::from_ne_bytes([byte; 8]);
        x.wrapping_sub(0x0101_0101_0101_0101) & !x & 0x8080_8080_8080_8080
    }
    let mut i = from;
    while i + 8 <= haystack.len() {
        let word = u64::from_le_bytes(haystack[i..i + 8].try_into().unwrap());
        let found = has_byte(word, a) | has_byte(word, b);
        if found != 0 {
            return Some(i + (found.trailing_zeros() / 8) as usize);
        }
        i += 8;
    }
    while i < haystack.len() {
        if haystack[i] == a || haystack[i] == b {
            return Some(i);
        }
        i += 1;
    }
    None
}

/// Primeira posição de `needle` em `haystack` a partir de `from`.
/// Algoritmo: âncora no primeiro byte (memchr SWAR, nos dois casos) e
/// confere o resto — para os tamanhos daqui (arquivos de plugin,
/// termos curtos) é mais rápido que montar autômato.
fn find_from(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() || from > haystack.len() - needle.len() {
        return None;
    }
    let first = fold(needle[0]);
    let first_upper = if first.is_ascii_lowercase() { first - 32 } else { first };
    let last_start = haystack.len() - needle.len();
    let mut i = from;
    while i <= last_start {
        i = memchr2(haystack, first, first_upper, i)?;
        if i > last_start {
            return None;
        }
        if matches_at(haystack, needle, i) {
            return Some(i);
        }
        i += 1;
    }
    None
}

/// Conta ocorrências (sem sobrepor) de `needle` em `haystack`, parando
/// em `cap` (0 = sem teto). É a contagem que a relevância de arquivo
/// fazia com `indexOf` em laço sobre uma cópia em minúsculas.
pub fn count_occurrences(haystack: &[u8], needle: &[u8], cap: u32) -> u32 {
    if needle.is_empty() {
        return 0;
    }
    let mut hits = 0u32;
    let mut from = 0usize;
    while let Some(at) = find_from(haystack, needle, from) {
        hits += 1;
        if cap > 0 && hits >= cap {
            return hits;
        }
        from = at + needle.len();
    }
    hits
}

/// Escreve em `out` as posições (em bytes) das primeiras ocorrências,
/// no máximo `max_out`. Devolve quantas escreveu.
pub fn search_positions(haystack: &[u8], needle: &[u8], out: &mut [u32]) -> u32 {
    if needle.is_empty() || out.is_empty() {
        return 0;
    }
    let mut written = 0usize;
    let mut from = 0usize;
    while written < out.len() {
        match find_from(haystack, needle, from) {
            Some(at) => {
                out[written] = at as u32;
                written += 1;
                from = at + needle.len();
            }
            None => break,
        }
    }
    written as u32
}

/// Relevância textual: soma, para cada termo (separados por `\n`), as
/// ocorrências no conteúdo com teto `cap_per_term` por termo. Uma
/// passada por termo sobre os mesmos bytes — o conteúdo atravessa a
/// fronteira JS→WASM uma vez só, não uma vez por termo.
pub fn relevance_hits(haystack: &[u8], terms_joined: &[u8], cap_per_term: u32) -> u32 {
    let mut total = 0u32;
    for term in terms_joined.split(|b| *b == b'\n') {
        if term.is_empty() {
            continue;
        }
        total += count_occurrences(haystack, term, cap_per_term);
    }
    total
}

/// Busca num pacote indexado: todos os arquivos concatenados num
/// blob só (que fica residente na memória do módulo entre chamadas —
/// subir o pacote uma vez e buscar várias, sem recodificar megabytes
/// a cada mensagem) + tabela de (início, tamanho) por arquivo.
/// Escreve pares (índice do arquivo, posição em bytes dentro dele)
/// em `out`, no máximo `max_per_file` por arquivo. Devolve quantos
/// pares escreveu.
pub fn search_files(
    blob: &[u8],
    offsets: &[(u32, u32)],
    needle: &[u8],
    max_per_file: u32,
    out: &mut [u32],
) -> u32 {
    if needle.is_empty() || out.len() < 2 {
        return 0;
    }
    let mut written = 0usize;
    for (file_idx, &(start, len)) in offsets.iter().enumerate() {
        let start = start as usize;
        let end = (start + len as usize).min(blob.len());
        if start >= end {
            continue;
        }
        let content = &blob[start..end];
        let mut from = 0usize;
        let mut per_file = 0u32;
        while per_file < max_per_file && written + 2 <= out.len() {
            match find_from(content, needle, from) {
                Some(at) => {
                    out[written] = file_idx as u32;
                    out[written + 1] = at as u32;
                    written += 2;
                    per_file += 1;
                    from = at + needle.len();
                }
                None => break,
            }
        }
        if written + 2 > out.len() {
            break;
        }
    }
    (written / 2) as u32
}

/// Relevância de todos os arquivos do pacote indexado de uma vez:
/// para cada arquivo, soma das ocorrências dos termos nos primeiros
/// `head_limit` bytes (a relevância sempre olhou só o começo do
/// arquivo), com teto por termo. Escreve um placar por arquivo.
pub fn relevance_files(
    blob: &[u8],
    offsets: &[(u32, u32)],
    terms_joined: &[u8],
    cap_per_term: u32,
    head_limit: u32,
    out_scores: &mut [u32],
) {
    for (file_idx, &(start, len)) in offsets.iter().enumerate() {
        if file_idx >= out_scores.len() {
            break;
        }
        let start = start as usize;
        let end = (start + (len.min(head_limit)) as usize).min(blob.len());
        out_scores[file_idx] = if start < end {
            relevance_hits(&blob[start..end], terms_joined, cap_per_term)
        } else {
            0
        };
    }
}

// ---------------------------------------------------------------------
// CRC32 (o mesmo polinômio do ZIP: 0xEDB88320), slicing-by-8.
// ---------------------------------------------------------------------

const fn make_crc_table() -> [[u32; 256]; 8] {
    let mut table = [[0u32; 256]; 8];
    let mut n = 0usize;
    while n < 256 {
        let mut c = n as u32;
        let mut k = 0;
        while k < 8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
            k += 1;
        }
        table[0][n] = c;
        n += 1;
    }
    let mut n = 0usize;
    while n < 256 {
        let mut c = table[0][n];
        let mut s = 1usize;
        while s < 8 {
            c = table[0][(c & 0xff) as usize] ^ (c >> 8);
            table[s][n] = c;
            s += 1;
        }
        n += 1;
    }
    table
}

static CRC_TABLE: [[u32; 256]; 8] = make_crc_table();

pub fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    let mut chunks = bytes.chunks_exact(8);
    for chunk in &mut chunks {
        let lo = crc ^ u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        let hi = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        crc = CRC_TABLE[7][(lo & 0xff) as usize]
            ^ CRC_TABLE[6][((lo >> 8) & 0xff) as usize]
            ^ CRC_TABLE[5][((lo >> 16) & 0xff) as usize]
            ^ CRC_TABLE[4][((lo >> 24) & 0xff) as usize]
            ^ CRC_TABLE[3][(hi & 0xff) as usize]
            ^ CRC_TABLE[2][((hi >> 8) & 0xff) as usize]
            ^ CRC_TABLE[1][((hi >> 16) & 0xff) as usize]
            ^ CRC_TABLE[0][((hi >> 24) & 0xff) as usize];
    }
    for byte in chunks.remainder() {
        crc = CRC_TABLE[0][((crc ^ *byte as u32) & 0xff) as usize] ^ (crc >> 8);
    }
    crc ^ 0xFFFF_FFFF
}

// ---------------------------------------------------------------------
// Base64 padrão (com padding), ignorando whitespace na decodificação —
// é o formato da Contents API do GitHub (quebra de linha a cada 60).
// ---------------------------------------------------------------------

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64_encode(input: &[u8], out: &mut [u8]) -> usize {
    let mut written = 0usize;
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        let chars = [
            B64[(n >> 18) as usize & 63],
            B64[(n >> 12) as usize & 63],
            if chunk.len() > 1 { B64[(n >> 6) as usize & 63] } else { b'=' },
            if chunk.len() > 2 { B64[n as usize & 63] } else { b'=' },
        ];
        for c in chars {
            if written < out.len() {
                out[written] = c;
                written += 1;
            }
        }
    }
    written
}

fn b64_value(byte: u8) -> Option<u32> {
    match byte {
        b'A'..=b'Z' => Some((byte - b'A') as u32),
        b'a'..=b'z' => Some((byte - b'a' + 26) as u32),
        b'0'..=b'9' => Some((byte - b'0' + 52) as u32),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// Decodifica para `out`; devolve os bytes escritos, ou `usize::MAX`
/// se a entrada não for base64 válido (o JS então usa o caminho dele).
pub fn base64_decode(input: &[u8], out: &mut [u8]) -> usize {
    let mut acc = 0u32;
    let mut acc_bits = 0u32;
    let mut written = 0usize;
    for &byte in input {
        if byte == b'=' {
            break;
        }
        if byte.is_ascii_whitespace() {
            continue;
        }
        let value = match b64_value(byte) {
            Some(v) => v,
            None => return usize::MAX,
        };
        acc = (acc << 6) | value;
        acc_bits += 6;
        if acc_bits >= 8 {
            acc_bits -= 8;
            if written >= out.len() {
                return usize::MAX;
            }
            out[written] = (acc >> acc_bits) as u8;
            written += 1;
        }
    }
    written
}

// ---------------------------------------------------------------------
// Busca fuzzy: a consulta precisa ser subsequência do candidato.
// Bônus para acerto no começo, depois de separador e em sequência —
// "glm5" acha "GLM 5.3", "mbapp" acha "mobile-app-skill".
// Devolve -1 quando não casa; maior é melhor.
// ---------------------------------------------------------------------

pub fn fuzzy_score(query: &[u8], candidate: &[u8]) -> i32 {
    if query.is_empty() {
        return 0;
    }
    let mut score = 0i32;
    let mut qi = 0usize;
    let mut prev_matched = false;
    let mut first_match_at = usize::MAX;
    for (ci, &cb) in candidate.iter().enumerate() {
        if qi >= query.len() {
            break;
        }
        if fold(cb) == fold(query[qi]) {
            if first_match_at == usize::MAX {
                first_match_at = ci;
            }
            score += 10;
            if ci == 0 {
                score += 15;
            } else {
                let before = candidate[ci - 1];
                if matches!(before, b'-' | b'_' | b'/' | b' ' | b'.' | b':' | b'@' | b'&' | b'#') {
                    score += 12;
                } else if before.is_ascii_lowercase() && cb.is_ascii_uppercase() {
                    score += 8; // camelCase
                }
            }
            if prev_matched {
                score += 6;
            }
            prev_matched = true;
            qi += 1;
        } else {
            prev_matched = false;
        }
    }
    if qi < query.len() {
        return -1;
    }
    // quem começa a casar tarde e quem é muito longo perde um pouco
    score -= (first_match_at.min(40)) as i32;
    score -= ((candidate.len().saturating_sub(query.len())) / 8).min(20) as i32;
    score
}

// ---------------------------------------------------------------------
// ABI C (o que o JavaScript chama)
// ---------------------------------------------------------------------

#[inline]
unsafe fn slice<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if ptr.is_null() || len == 0 {
        &[]
    } else {
        core::slice::from_raw_parts(ptr, len)
    }
}

/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_crc32(ptr: *const u8, len: usize) -> u32 {
    crc32(slice(ptr, len))
}

/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_count_occurrences(
    hay_ptr: *const u8,
    hay_len: usize,
    needle_ptr: *const u8,
    needle_len: usize,
    cap: u32,
) -> u32 {
    count_occurrences(slice(hay_ptr, hay_len), slice(needle_ptr, needle_len), cap)
}

/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados;
/// `out_ptr` precisa caber `max_out` valores u32.
#[no_mangle]
pub unsafe extern "C" fn kc_search_positions(
    hay_ptr: *const u8,
    hay_len: usize,
    needle_ptr: *const u8,
    needle_len: usize,
    out_ptr: *mut u32,
    max_out: usize,
) -> u32 {
    if out_ptr.is_null() || max_out == 0 {
        return 0;
    }
    let out = core::slice::from_raw_parts_mut(out_ptr, max_out);
    search_positions(slice(hay_ptr, hay_len), slice(needle_ptr, needle_len), out)
}

/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_relevance_hits(
    hay_ptr: *const u8,
    hay_len: usize,
    terms_ptr: *const u8,
    terms_len: usize,
    cap_per_term: u32,
) -> u32 {
    relevance_hits(
        slice(hay_ptr, hay_len),
        slice(terms_ptr, terms_len),
        cap_per_term,
    )
}

/// Busca no pacote indexado residente. `offsets_ptr` aponta para
/// `file_count` pares u32 (início, tamanho); `out_ptr` cabe
/// `max_out` pares u32 (arquivo, posição). Devolve os pares escritos.
///
/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_search_files(
    blob_ptr: *const u8,
    blob_len: usize,
    offsets_ptr: *const u32,
    file_count: usize,
    needle_ptr: *const u8,
    needle_len: usize,
    max_per_file: u32,
    out_ptr: *mut u32,
    max_out: usize,
) -> u32 {
    if offsets_ptr.is_null() || out_ptr.is_null() || max_out == 0 {
        return 0;
    }
    let raw = core::slice::from_raw_parts(offsets_ptr, file_count * 2);
    let offsets: Vec<(u32, u32)> = raw.chunks_exact(2).map(|pair| (pair[0], pair[1])).collect();
    let out = core::slice::from_raw_parts_mut(out_ptr, max_out * 2);
    search_files(
        slice(blob_ptr, blob_len),
        &offsets,
        slice(needle_ptr, needle_len),
        max_per_file,
        out,
    )
}

/// Relevância de todos os arquivos do pacote indexado residente.
/// `out_ptr` cabe `file_count` valores u32 (um placar por arquivo).
///
/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_relevance_files(
    blob_ptr: *const u8,
    blob_len: usize,
    offsets_ptr: *const u32,
    file_count: usize,
    terms_ptr: *const u8,
    terms_len: usize,
    cap_per_term: u32,
    head_limit: u32,
    out_ptr: *mut u32,
) {
    if offsets_ptr.is_null() || out_ptr.is_null() || file_count == 0 {
        return;
    }
    let raw = core::slice::from_raw_parts(offsets_ptr, file_count * 2);
    let offsets: Vec<(u32, u32)> = raw.chunks_exact(2).map(|pair| (pair[0], pair[1])).collect();
    let out = core::slice::from_raw_parts_mut(out_ptr, file_count);
    relevance_files(
        slice(blob_ptr, blob_len),
        &offsets,
        slice(terms_ptr, terms_len),
        cap_per_term,
        head_limit,
        out,
    );
}

/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_fuzzy_score(
    query_ptr: *const u8,
    query_len: usize,
    cand_ptr: *const u8,
    cand_len: usize,
) -> i32 {
    fuzzy_score(slice(query_ptr, query_len), slice(cand_ptr, cand_len))
}

/// Escreve o base64 de `input` em `out` (cabe `ceil(len/3)*4`).
/// Devolve os bytes escritos.
///
/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_base64_encode(
    in_ptr: *const u8,
    in_len: usize,
    out_ptr: *mut u8,
    out_cap: usize,
) -> usize {
    if out_ptr.is_null() || out_cap == 0 {
        return 0;
    }
    let out = core::slice::from_raw_parts_mut(out_ptr, out_cap);
    base64_encode(slice(in_ptr, in_len), out)
}

/// Decodifica base64 de `input` para `out`. Devolve os bytes escritos
/// ou `usize::MAX` (no wasm32, 4294967295) se não for base64 válido.
///
/// # Safety
/// Ponteiros têm que vir de `kc_alloc` com os tamanhos passados.
#[no_mangle]
pub unsafe extern "C" fn kc_base64_decode(
    in_ptr: *const u8,
    in_len: usize,
    out_ptr: *mut u8,
    out_cap: usize,
) -> usize {
    if out_ptr.is_null() || out_cap == 0 {
        return usize::MAX;
    }
    let out = core::slice::from_raw_parts_mut(out_ptr, out_cap);
    base64_decode(slice(in_ptr, in_len), out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc32_conhecido() {
        // vetor clássico: CRC32("123456789") = 0xCBF43926
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert_eq!(crc32(b""), 0);
        assert_eq!(crc32(b"Kaname Code"), crc32(b"Kaname Code"));
        let longo = vec![b'a'; 100_000];
        assert_ne!(crc32(&longo), 0);
    }

    #[test]
    fn busca_sem_sobrepor_e_sem_caixa() {
        assert_eq!(count_occurrences(b"aaaa", b"aa", 0), 2);
        assert_eq!(count_occurrences(b"Plugin PLUGIN plugin", b"plugin", 0), 3);
        assert_eq!(count_occurrences(b"abcabcabc", b"abc", 2), 2);
        assert_eq!(count_occurrences(b"sem nada", b"xyz", 0), 0);
        assert_eq!(count_occurrences(b"", b"a", 0), 0);
        assert_eq!(count_occurrences(b"abc", b"", 0), 0);
    }

    #[test]
    fn busca_casa_acento_maiusculo() {
        assert_eq!(count_occurrences("CÓDIGO e código".as_bytes(), "código".as_bytes(), 0), 2);
        assert_eq!(count_occurrences("AÇÃO".as_bytes(), "ação".as_bytes(), 0), 1);
        // termo sem acento não casa com conteúdo acentuado (como antes)
        assert_eq!(count_occurrences("código".as_bytes(), b"codigo", 0), 0);
    }

    #[test]
    fn posicoes_da_busca() {
        let mut out = [0u32; 4];
        let n = search_positions(b"um dois UM tres um", b"um", &mut out);
        assert_eq!(n, 3);
        assert_eq!(&out[..3], &[0, 8, 16]);
    }

    #[test]
    fn relevancia_soma_termos_com_teto() {
        let hits = relevance_hits(b"build build build test", b"build\ntest\nnada", 2);
        assert_eq!(hits, 3); // build teto 2 + test 1
    }

    #[test]
    fn base64_ida_e_volta() {
        let original = "Olá, Kaname! código com acento e emoji fora do ASCII: çãõ".as_bytes();
        let mut encoded = vec![0u8; original.len().div_ceil(3) * 4];
        let n = base64_encode(original, &mut encoded);
        encoded.truncate(n);
        let mut decoded = vec![0u8; original.len()];
        let m = base64_decode(&encoded, &mut decoded);
        assert_eq!(&decoded[..m], original);
        // com quebras de linha, como a Contents API do GitHub manda
        let com_quebra = b"aGVs\nbG8=";
        let mut out = [0u8; 8];
        let m = base64_decode(com_quebra, &mut out);
        assert_eq!(&out[..m], b"hello");
        assert_eq!(base64_decode(b"!!!", &mut out), usize::MAX);
    }

    #[test]
    fn pacote_indexado_busca_e_relevancia() {
        let files: [&[u8]; 3] = [b"build the app", b"sem nada aqui", b"BUILD build test"];
        let mut blob = Vec::new();
        let mut offsets = Vec::new();
        for f in files {
            offsets.push((blob.len() as u32, f.len() as u32));
            blob.extend_from_slice(f);
        }
        let mut out = [0u32; 16];
        let n = search_files(&blob, &offsets, b"build", 3, &mut out);
        assert_eq!(n, 3);
        assert_eq!(&out[..6], &[0, 0, 2, 0, 2, 6]);
        let mut scores = [0u32; 3];
        relevance_files(&blob, &offsets, b"build\ntest", 6, 20_000, &mut scores);
        assert_eq!(scores, [1, 0, 3]);
        // teto por arquivo
        let n = search_files(&blob, &offsets, b"build", 1, &mut out);
        assert_eq!(n, 2);
    }

    #[test]
    fn fuzzy_casa_subsequencia() {
        assert!(fuzzy_score(b"glm5", b"GLM 5.3 (free)") > 0);
        assert!(fuzzy_score(b"mbapp", b"mobile-app-skill") > 0);
        assert_eq!(fuzzy_score(b"xyz", b"mobile-app-skill"), -1);
        // começo vale mais que meio
        assert!(fuzzy_score(b"app", b"app-store") > fuzzy_score(b"app", b"mobile-app"));
    }
}
