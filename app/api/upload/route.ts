import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { getPdfRoot, indexFile, store } from "@/lib/rag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const files = formData.getAll("files") as File[];
  const saved: string[] = [];
  for (const file of files) {
    if (!file || typeof (file as any).arrayBuffer !== "function") continue;
    if (!file.name.toLowerCase().endsWith(".pdf")) continue;
    const buffer = Buffer.from(await file.arrayBuffer());
    const filePath = path.join(getPdfRoot(), file.name);
    fs.writeFileSync(filePath, buffer);
    saved.push(file.name);
    await indexFile(filePath, store.settings);
  }
  return NextResponse.json({
    saved,
    documents: Object.values(store.documents),
    totalChunks: store.chunks.length,
  });
}
