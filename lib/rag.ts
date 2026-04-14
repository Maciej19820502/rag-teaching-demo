import fs from "fs";
import path from "path";
import pdfParse from "pdf-parse";
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter";

// Local hashing-based embedder (Anthropic has no embeddings endpoint).
// Deterministic, offline, good enough for pedagogical cosine-similarity demos.
const EMBED_DIM = 512;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

function hash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function embed(text: string): Float32Array {
  const v = new Float32Array(EMBED_DIM);
  const tokens = tokenize(text);
  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) bigrams.push(tokens[i] + "_" + tokens[i + 1]);
  const all = [...tokens, ...bigrams];
  for (const tok of all) {
    const h = hash(tok);
    const idx = h % EMBED_DIM;
    const sign = (h >> 16) & 1 ? 1 : -1;
    v[idx] += sign;
  }
  let norm = 0;
  for (let i = 0; i < EMBED_DIM; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < EMBED_DIM; i++) v[i] /= norm;
  return v;
}

function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  // since vectors are normalized, map [-1,1] -> [0,1] for clearer thresholds
  return (s + 1) / 2;
}

export type Chunk = {
  id: string;
  source: string;
  page: number;
  chunkIndex: number;
  text: string;
  charCount: number;
  embedding: Float32Array;
};

export type DocumentStatus = {
  filename: string;
  status: "indexed" | "processing" | "error";
  chunks: number;
  ms: number;
  error?: string;
};

type Store = {
  chunks: Chunk[];
  documents: Record<string, DocumentStatus>;
  settings: {
    chunkSize: number;
    chunkOverlap: number;
    topK: number;
    threshold: number;
    temperature: number;
    systemPrompt: string;
  };
  initialized: boolean;
};

const DEFAULT_SYSTEM_PROMPT =
  "Jesteś pomocnym asystentem eksperckim ds. finansów i funduszy UE. Odpowiadaj wyłącznie na podstawie dostarczonego kontekstu. Jeśli w kontekście nie ma odpowiedzi, powiedz to wprost. Odpowiadaj w języku polskim.";

const g = globalThis as any;
if (!g.__ragStore) {
  g.__ragStore = {
    chunks: [],
    documents: {},
    settings: {
      chunkSize: 500,
      chunkOverlap: 50,
      topK: 3,
      threshold: 0.7,
      temperature: 0.3,
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
    },
    initialized: false,
  } as Store;
}
export const store: Store = g.__ragStore;

export function getPdfRoot() {
  return process.cwd();
}

export async function extractPdfPages(filePath: string): Promise<{ page: number; text: string }[]> {
  const buffer = fs.readFileSync(filePath);
  const data = await pdfParse(buffer);
  // pdf-parse returns whole text. Split by form-feed \f which it inserts between pages.
  const parts = data.text.split(/\f/g);
  return parts.map((text, i) => ({ page: i + 1, text }));
}

export async function indexFile(filePath: string, settings: Store["settings"]) {
  const filename = path.basename(filePath);
  const t0 = Date.now();
  console.log(`[RAG] Indexing ${filename} — chunkSize=${settings.chunkSize}, overlap=${settings.chunkOverlap}`);
  store.documents[filename] = { filename, status: "processing", chunks: 0, ms: 0 };

  try {
    const pages = await extractPdfPages(filePath);
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: settings.chunkSize,
      chunkOverlap: settings.chunkOverlap,
    });

    // Remove old chunks from this file
    store.chunks = store.chunks.filter((c) => c.source !== filename);

    let chunkIndex = 0;
    for (const { page, text } of pages) {
      if (!text.trim()) continue;
      const parts = await splitter.splitText(text);
      for (const part of parts) {
        const id = `${filename}::p${page}::c${chunkIndex}`;
        store.chunks.push({
          id,
          source: filename,
          page,
          chunkIndex,
          text: part,
          charCount: part.length,
          embedding: embed(part),
        });
        chunkIndex++;
      }
    }

    const ms = Date.now() - t0;
    store.documents[filename] = { filename, status: "indexed", chunks: chunkIndex, ms };
    console.log(`[RAG] ✅ ${filename}: ${chunkIndex} chunks in ${ms}ms`);
  } catch (err: any) {
    console.error(`[RAG] ❌ ${filename}:`, err?.message);
    store.documents[filename] = {
      filename,
      status: "error",
      chunks: 0,
      ms: Date.now() - t0,
      error: String(err?.message || err),
    };
  }
}

export async function reindexAll(settings: Store["settings"]) {
  store.settings = { ...store.settings, ...settings };
  store.chunks = [];
  const root = getPdfRoot();
  const files = fs.readdirSync(root).filter((f) => f.toLowerCase().endsWith(".pdf"));
  console.log(`[RAG] Reindex: found ${files.length} PDF(s) in ${root}`);
  for (const f of files) {
    await indexFile(path.join(root, f), store.settings);
  }
  return { documents: Object.values(store.documents), totalChunks: store.chunks.length };
}

export async function ensureInitialized() {
  if (store.initialized) return;
  store.initialized = true;
  try {
    await reindexAll(store.settings);
  } catch (e) {
    console.error("[RAG] initial index failed:", e);
  }
}

export function retrieve(query: string, topK: number, threshold: number) {
  const qv = embed(query);
  const scored = store.chunks.map((c) => ({ chunk: c, score: cosine(qv, c.embedding) }));
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, topK);
  const filtered = top.filter((s) => s.score >= threshold);
  // Always return at least 1 top hit even below threshold, so demo shows what happens
  return { used: filtered.length ? filtered : top.slice(0, Math.min(1, top.length)), allTop: top };
}
