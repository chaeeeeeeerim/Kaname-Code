// Escritor de ZIP mínimo, 100% no aparelho — usado para exportar o
// código-fonte do Kaname Code (open source) sem depender de biblioteca.
// Cada arquivo entra comprimido com deflate-raw (CompressionStream)
// quando o navegador suporta; senão, entra guardado sem compressão
// (método "store"), que qualquer descompactador abre igual.

// CRC32 de cada arquivo (megabytes no ZIP do código-fonte) roda no
// núcleo Rust (slicing-by-8); sem WebAssembly, o fallback JS de
// rustCore.ts calcula o mesmo valor.
import { crc32 } from "./rustCore";

export interface ZipFile {
  /** Caminho dentro do zip, com "/" (ex.: "kaname-code/client/src/App.tsx"). */
  path: string;
  /** Texto ou bytes (imagem/asset binário entra do jeitinho que é). */
  content: string | Uint8Array;
}


async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([bytes as BlobPart])
      .stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function dosDateTime(date: Date): { time: number; day: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time:
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      Math.floor(date.getSeconds() / 2),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

interface CentralEntry {
  nameBytes: Uint8Array;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
  time: number;
  day: number;
}

/** Monta o .zip (Blob) com os arquivos de texto dados. */
export async function createZip(files: ZipFile[], date = new Date()): Promise<Blob> {
  const encoder = new TextEncoder();
  const { time, day } = dosDateTime(date);
  const chunks: BlobPart[] = [];
  const central: CentralEntry[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const data =
      typeof file.content === "string" ? encoder.encode(file.content) : file.content;
    const crc = crc32(data);
    const deflated = data.length > 0 ? await deflateRaw(data) : null;
    const compressed =
      deflated && deflated.length < data.length ? deflated : data;
    const method = compressed === data ? 0 : 8;

    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true); // assinatura do arquivo local
    header.setUint16(4, method === 8 ? 20 : 10, true); // versão mínima
    header.setUint16(6, 0x0800, true); // nomes em UTF-8
    header.setUint16(8, method, true);
    header.setUint16(10, time, true);
    header.setUint16(12, day, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, compressed.length, true);
    header.setUint32(22, data.length, true);
    header.setUint16(26, nameBytes.length, true);
    header.setUint16(28, 0, true); // sem campo extra

    chunks.push(header.buffer, nameBytes as BlobPart, compressed as BlobPart);
    central.push({
      nameBytes,
      method,
      crc,
      compressedSize: compressed.length,
      size: data.length,
      offset,
      time,
      day,
    });
    offset += 30 + nameBytes.length + compressed.length;
  }

  const centralStart = offset;
  for (const entry of central) {
    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true); // assinatura do diretório central
    header.setUint16(4, 20, true); // versão que criou
    header.setUint16(6, entry.method === 8 ? 20 : 10, true);
    header.setUint16(8, 0x0800, true); // nomes em UTF-8
    header.setUint16(10, entry.method, true);
    header.setUint16(12, entry.time, true);
    header.setUint16(14, entry.day, true);
    header.setUint32(16, entry.crc, true);
    header.setUint32(20, entry.compressedSize, true);
    header.setUint32(24, entry.size, true);
    header.setUint16(28, entry.nameBytes.length, true);
    // extra, comentário, disco e atributos internos: zero
    header.setUint32(38, (0o100644 << 16) >>> 0, true); // arquivo comum 644
    header.setUint32(42, entry.offset, true);
    chunks.push(header.buffer, entry.nameBytes as BlobPart);
    offset += 46 + entry.nameBytes.length;
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // fim do diretório central
  end.setUint16(8, central.length, true);
  end.setUint16(10, central.length, true);
  end.setUint32(12, offset - centralStart, true);
  end.setUint32(16, centralStart, true);
  chunks.push(end.buffer);

  return new Blob(chunks, { type: "application/zip" });
}
