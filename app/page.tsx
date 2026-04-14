"use client";

import { useEffect, useRef, useState } from "react";

type Source = {
  id: string;
  source: string;
  page: number;
  chunkIndex: number;
  score: number;
  text: string;
};

type Message = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  allTop?: { id: string; source: string; page: number; score: number }[];
};

type DocStatus = {
  filename: string;
  status: "indexed" | "processing" | "error";
  chunks: number;
  ms: number;
  error?: string;
};

type ChunkInfo = {
  id: string;
  source: string;
  page: number;
  chunkIndex: number;
  charCount: number;
  preview: string;
  text: string;
};

const DEFAULT_SYSTEM =
  "Jesteś pomocnym asystentem eksperckim ds. finansów i funduszy UE. Odpowiadaj wyłącznie na podstawie dostarczonego kontekstu. Jeśli w kontekście nie ma odpowiedzi, powiedz to wprost. Odpowiadaj w języku polskim.";

function scoreColor(s: number) {
  if (s > 0.8) return "text-green-400 bg-green-950/50 border-green-700";
  if (s >= 0.6) return "text-yellow-300 bg-yellow-950/50 border-yellow-700";
  return "text-red-400 bg-red-950/50 border-red-700";
}

export default function Page() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [chunkSize, setChunkSize] = useState(500);
  const [chunkOverlap, setChunkOverlap] = useState(50);
  const [topK, setTopK] = useState(3);
  const [threshold, setThreshold] = useState(0.7);
  const [temperature, setTemperature] = useState(0.3);
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_SYSTEM);

  const [chunkingDirty, setChunkingDirty] = useState(false);
  const [documents, setDocuments] = useState<DocStatus[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [reindexing, setReindexing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [tab, setTab] = useState<"chat" | "inspector">("chat");
  const [chunks, setChunks] = useState<ChunkInfo[]>([]);
  const [expandedChunk, setExpandedChunk] = useState<string | null>(null);

  const chatBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    refreshStatus();
  }, []);
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function refreshStatus() {
    try {
      const r = await fetch("/api/index");
      const j = await r.json();
      setDocuments(j.documents || []);
      setTotalChunks(j.totalChunks || 0);
    } catch {}
  }
  async function loadChunks() {
    const r = await fetch("/api/chunks");
    const j = await r.json();
    setChunks(j.chunks || []);
    setDocuments(j.documents || []);
    setTotalChunks(j.totalChunks || 0);
  }

  async function reindex() {
    setReindexing(true);
    try {
      const r = await fetch("/api/index", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chunkSize,
          chunkOverlap,
          topK,
          threshold,
          temperature,
          systemPrompt,
        }),
      });
      const j = await r.json();
      setDocuments(j.documents || []);
      setTotalChunks(j.totalChunks || 0);
      setChunkingDirty(false);
      if (tab === "inspector") loadChunks();
    } finally {
      setReindexing(false);
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    setUploading(true);
    try {
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const j = await r.json();
      setDocuments(j.documents || []);
      setTotalChunks(j.totalChunks || 0);
    } finally {
      setUploading(false);
    }
  }

  async function send() {
    if (!input.trim() || sending) return;
    const userMsg: Message = { role: "user", content: input.trim() };
    const history = [...messages, userMsg];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setSending(true);

    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: history,
          topK,
          threshold,
          temperature,
          systemPrompt,
        }),
      });
      if (!r.body) throw new Error("no stream");
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let sources: Source[] | undefined;
      let allTop: any = undefined;
      let metaParsed = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        if (!metaParsed) {
          const m = buf.match(/^__META__(.*?)__END_META__/s);
          if (m) {
            try {
              const meta = JSON.parse(m[1]);
              sources = meta.sources;
              allTop = meta.allTop;
            } catch {}
            buf = buf.slice(m[0].length);
            metaParsed = true;
          }
        }
        setMessages((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = {
            role: "assistant",
            content: buf,
            sources,
            allTop,
          };
          return copy;
        });
      }
    } catch (err: any) {
      setMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = {
          role: "assistant",
          content: `❌ Błąd: ${err?.message || err}`,
        };
        return copy;
      });
    } finally {
      setSending(false);
    }
  }

  const onParamChange = (setter: (v: any) => void, markDirty = false) => (v: any) => {
    setter(v);
    if (markDirty) setChunkingDirty(true);
  };

  return (
    <main className="flex h-screen w-full">
      {/* LEFT */}
      <section className="flex-1 flex flex-col border-r border-slate-800">
        <header className="px-6 py-4 border-b border-slate-800 flex items-center gap-4">
          <h1 className="text-xl font-semibold">🎓 RAG Teaching Demo</h1>
          <nav className="flex gap-2 ml-6">
            <button
              onClick={() => setTab("chat")}
              className={`px-3 py-1.5 rounded text-sm ${
                tab === "chat" ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300"
              }`}
            >
              💬 Czat z dokumentami
            </button>
            <button
              onClick={() => {
                setTab("inspector");
                loadChunks();
              }}
              className={`px-3 py-1.5 rounded text-sm ${
                tab === "inspector" ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300"
              }`}
            >
              🔍 Inspektor chunków
            </button>
          </nav>
          <div className="ml-auto text-sm text-slate-400">
            Chunków w bazie: <span className="text-slate-200 font-semibold">{totalChunks}</span>
          </div>
        </header>

        {tab === "chat" ? (
          <>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {messages.length === 0 && (
                <div className="text-slate-500 text-center mt-20">
                  Zadaj pytanie dotyczące zaindeksowanych dokumentów.
                </div>
              )}
              {messages.map((m, i) => (
                <MessageBubble key={i} message={m} />
              ))}
              <div ref={chatBottomRef} />
            </div>
            <div className="p-4 border-t border-slate-800 flex gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Napisz pytanie..."
                rows={2}
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-2 text-base resize-none"
              />
              <div className="flex flex-col gap-2">
                <button
                  onClick={send}
                  disabled={sending || !input.trim()}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 rounded font-medium"
                >
                  {sending ? "..." : "Wyślij"}
                </button>
                <button
                  onClick={() => setMessages([])}
                  className="px-5 py-2 bg-slate-800 hover:bg-slate-700 rounded text-sm"
                >
                  Wyczyść rozmowę
                </button>
              </div>
            </div>
          </>
        ) : (
          <ChunkInspector chunks={chunks} expanded={expandedChunk} setExpanded={setExpandedChunk} />
        )}
      </section>

      {/* RIGHT */}
      <aside className="w-[460px] overflow-y-auto bg-slate-950">
        <div className="p-5 border-b border-slate-800">
          <h2 className="text-lg font-semibold mb-3">⚙️ Parametry RAG</h2>

          {chunkingDirty && (
            <div className="mb-3 p-3 bg-yellow-900/40 border border-yellow-700 text-yellow-200 rounded text-sm">
              ⚠️ Parametry zmienione — kliknij &quot;Reindeksuj&quot;, aby zastosować zmiany podziału na chunki
            </div>
          )}

          <Slider
            label="Chunk size (tokeny)"
            min={100}
            max={2000}
            step={50}
            value={chunkSize}
            onChange={onParamChange(setChunkSize, true)}
            help="Rozmiar fragmentu tekstu, na który dzielony jest dokument."
          />
          <Slider
            label="Chunk overlap"
            min={0}
            max={500}
            step={10}
            value={chunkOverlap}
            onChange={onParamChange(setChunkOverlap, true)}
            help="Liczba znaków współdzielonych między sąsiednimi chunkami."
          />
          <Slider
            label="Top-K (liczba chunków)"
            min={1}
            max={10}
            step={1}
            value={topK}
            onChange={onParamChange(setTopK)}
            help="Ile najlepiej pasujących fragmentów przekazać do modelu."
          />
          <Slider
            label="Próg podobieństwa"
            min={0}
            max={1}
            step={0.01}
            value={threshold}
            onChange={onParamChange(setThreshold)}
            help="Minimalne podobieństwo wymagane od chunka (0–1)."
          />
          <Slider
            label="Temperature"
            min={0}
            max={1}
            step={0.05}
            value={temperature}
            onChange={onParamChange(setTemperature)}
            help="Kreatywność modelu. Niższa = bardziej deterministyczne odpowiedzi."
          />

          <label className="block mt-4 text-sm font-medium text-slate-300">System prompt</label>
          <textarea
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            rows={5}
            className="w-full mt-1 bg-slate-900 border border-slate-700 rounded p-2 text-sm"
          />
        </div>

        <div className="p-5">
          <h2 className="text-lg font-semibold mb-3">📄 Dokumenty</h2>
          <div className="space-y-2 mb-3">
            {documents.length === 0 && <div className="text-slate-500 text-sm">Brak dokumentów.</div>}
            {documents.map((d) => (
              <div
                key={d.filename}
                className="flex items-center gap-2 text-sm bg-slate-900 border border-slate-800 rounded px-3 py-2"
              >
                <span>
                  {d.status === "indexed" ? "✅" : d.status === "processing" ? "⏳" : "❌"}
                </span>
                <span className="flex-1 truncate" title={d.filename}>
                  {d.filename}
                </span>
                <span className="text-slate-400 text-xs">
                  {d.chunks} chunków · {d.ms}ms
                </span>
              </div>
            ))}
          </div>

          <label className="block mb-2">
            <span className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer inline-block text-sm">
              {uploading ? "Ładowanie..." : "Dodaj plik PDF"}
            </span>
            <input
              type="file"
              accept="application/pdf"
              multiple
              className="hidden"
              onChange={(e) => uploadFiles(e.target.files)}
            />
          </label>
          <button
            onClick={reindex}
            disabled={reindexing}
            className="w-full px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-700 rounded text-sm font-medium"
          >
            {reindexing ? "Reindeksuję..." : "🔄 Reindeksuj wszystkie dokumenty"}
          </button>
        </div>
      </aside>
    </main>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  onChange,
  help,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  help?: string;
}) {
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between text-sm mb-1">
        <span className="text-slate-300">{label}</span>
        <span className="text-slate-100 font-mono">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-blue-500"
      />
      {help && <div className="text-xs text-slate-500 mt-0.5">{help}</div>}
    </div>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const [showCtx, setShowCtx] = useState(false);
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-2xl bg-blue-600 text-white rounded-lg px-4 py-2 whitespace-pre-wrap">
          {message.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex">
      <div className="max-w-3xl bg-slate-800/80 text-slate-100 rounded-lg px-4 py-3 w-full">
        <div className="whitespace-pre-wrap">{message.content || "…"}</div>
        {message.sources && message.sources.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-700">
            <div className="text-xs uppercase text-slate-400 mb-2">Użyte fragmenty</div>
            <div className="space-y-1">
              {message.sources.map((s, i) => (
                <div
                  key={s.id}
                  className={`flex items-center gap-2 text-xs border rounded px-2 py-1 ${scoreColor(s.score)}`}
                >
                  <span className="font-mono">#{i + 1}</span>
                  <span className="truncate flex-1" title={s.source}>
                    {s.source}
                  </span>
                  <span>str. {s.page}</span>
                  <span>chunk {s.chunkIndex}</span>
                  <span className="font-mono">{s.score.toFixed(3)}</span>
                </div>
              ))}
            </div>
            <button
              onClick={() => setShowCtx((v) => !v)}
              className="mt-2 text-xs text-blue-300 hover:underline"
            >
              {showCtx ? "Ukryj" : "Pokaż"} pełen retrieved context
            </button>
            {showCtx && (
              <div className="mt-2 space-y-2">
                {message.sources.map((s, i) => (
                  <pre
                    key={s.id}
                    className="text-xs bg-slate-950 border border-slate-700 rounded p-2 whitespace-pre-wrap"
                  >
                    [#{i + 1}] {s.source} · str. {s.page} · chunk {s.chunkIndex} · score{" "}
                    {s.score.toFixed(3)}
                    {"\n\n"}
                    {s.text}
                  </pre>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ChunkInspector({
  chunks,
  expanded,
  setExpanded,
}: {
  chunks: ChunkInfo[];
  expanded: string | null;
  setExpanded: (id: string | null) => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mb-3 text-sm text-slate-400">
        Łącznie {chunks.length} chunków. Klik w chunk = podgląd pełnej treści.
      </div>
      <div className="space-y-2">
        {chunks.map((c) => (
          <div key={c.id} className="bg-slate-900 border border-slate-800 rounded">
            <button
              className="w-full text-left px-3 py-2 flex items-center gap-3 text-sm hover:bg-slate-800/60"
              onClick={() => setExpanded(expanded === c.id ? null : c.id)}
            >
              <span className="font-mono text-blue-300">#{c.chunkIndex}</span>
              <span className="truncate flex-1" title={c.source}>
                {c.source}
              </span>
              <span className="text-slate-400">str. {c.page}</span>
              <span className="text-slate-500">{c.charCount} zn.</span>
            </button>
            <div className="px-3 pb-2 text-xs text-slate-400">{c.preview}…</div>
            {expanded === c.id && (
              <pre className="px-3 pb-3 text-xs whitespace-pre-wrap text-slate-200">{c.text}</pre>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
