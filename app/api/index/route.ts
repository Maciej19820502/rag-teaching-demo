import { NextRequest, NextResponse } from "next/server";
import { reindexAll, store } from "@/lib/rag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const settings = { ...store.settings, ...body };
  const result = await reindexAll(settings);
  return NextResponse.json(result);
}

export async function GET() {
  return NextResponse.json({
    documents: Object.values(store.documents),
    totalChunks: store.chunks.length,
    settings: store.settings,
  });
}
