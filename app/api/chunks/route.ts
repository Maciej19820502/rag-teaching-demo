import { NextResponse } from "next/server";
import { ensureInitialized, store } from "@/lib/rag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  await ensureInitialized();
  const chunks = store.chunks.map((c) => ({
    id: c.id,
    source: c.source,
    page: c.page,
    chunkIndex: c.chunkIndex,
    charCount: c.charCount,
    preview: c.text.slice(0, 200),
    text: c.text,
  }));
  return NextResponse.json({
    chunks,
    totalChunks: chunks.length,
    documents: Object.values(store.documents),
    settings: store.settings,
  });
}
