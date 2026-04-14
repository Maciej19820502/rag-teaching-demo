import { NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { ensureInitialized, retrieve, store } from "@/lib/rag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL = "claude-sonnet-4-20250514";

export async function POST(req: NextRequest) {
  await ensureInitialized();
  const {
    messages,
    topK = store.settings.topK,
    threshold = store.settings.threshold,
    temperature = store.settings.temperature,
    systemPrompt = store.settings.systemPrompt,
  } = await req.json();

  const lastUser = [...messages].reverse().find((m: any) => m.role === "user");
  const query = lastUser?.content ?? "";
  const { used, allTop } = retrieve(query, topK, threshold);

  const sources = used.map((u) => ({
    id: u.chunk.id,
    source: u.chunk.source,
    page: u.chunk.page,
    chunkIndex: u.chunk.chunkIndex,
    score: Number(u.score.toFixed(4)),
    text: u.chunk.text,
  }));
  const debugAllTop = allTop.map((u) => ({
    id: u.chunk.id,
    source: u.chunk.source,
    page: u.chunk.page,
    score: Number(u.score.toFixed(4)),
  }));

  console.log(
    `[RAG] Query="${query.slice(0, 80)}" — retrieved ${sources.length}/${topK} (threshold=${threshold})`,
  );

  const context = sources
    .map(
      (s, i) =>
        `[Fragment ${i + 1}] (źródło: ${s.source}, strona ${s.page}, chunk #${s.chunkIndex}, podobieństwo ${s.score})\n${s.text}`,
    )
    .join("\n\n---\n\n");

  const apiKey = process.env.ANTHROPIC_API_KEY;
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      // emit sources first
      controller.enqueue(
        enc.encode(
          `__META__${JSON.stringify({ sources, allTop: debugAllTop })}__END_META__`,
        ),
      );

      if (!apiKey) {
        controller.enqueue(
          enc.encode(
            "⚠️ Brak ANTHROPIC_API_KEY w .env.local. Nie mogę wywołać modelu, ale retrieval zadziałał — zobacz źródła powyżej.",
          ),
        );
        controller.close();
        return;
      }

      try {
        const client = new Anthropic({ apiKey });
        const userContent = sources.length
          ? `Kontekst z dokumentów:\n\n${context}\n\n---\n\nPytanie użytkownika: ${query}\n\nOdpowiedz wyłącznie na podstawie powyższego kontekstu.`
          : `Nie znaleziono pasującego kontekstu (próg podobieństwa: ${threshold}).\n\nPytanie użytkownika: ${query}\n\nPoinformuj użytkownika, że brak danych w bazie wektorowej.`;

        const history = messages
          .filter((m: any) => m.role === "user" || m.role === "assistant")
          .slice(0, -1)
          .map((m: any) => ({ role: m.role, content: m.content }));

        const resp = await client.messages.stream({
          model: MODEL,
          max_tokens: 1500,
          temperature,
          system: systemPrompt,
          messages: [...history, { role: "user", content: userContent }],
        });

        for await (const event of resp) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(enc.encode(event.delta.text));
          }
        }
      } catch (err: any) {
        console.error("[RAG] chat error:", err);
        controller.enqueue(enc.encode(`\n\n❌ Błąd: ${err?.message || String(err)}`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
