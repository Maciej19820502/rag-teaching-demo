# 🎓 RAG Teaching Demo

Pedagogiczna aplikacja demonstrująca działanie **Retrieval-Augmented Generation (RAG)** na potrzeby warsztatów uniwersyteckich z AI w finansach. Wszystkie parametry pipeline'u RAG są wystawione w interfejsie — można je zmieniać na żywo i obserwować wpływ na odpowiedzi modelu.

## 🚀 Instalacja

```bash
npm install
```

## 🔑 Konfiguracja klucza API

Utwórz plik `.env.local` w katalogu głównym projektu:

```
ANTHROPIC_API_KEY=sk-ant-twoj-klucz
```

(wzór: `.env.local.example`)

## ▶️ Uruchomienie

```bash
npm run dev
```

Aplikacja dostępna pod: <http://localhost:3000>

## 📄 Dodawanie dokumentów PDF

Dwa sposoby:

1. **Przeciągnij pliki PDF do katalogu głównego projektu** — przy starcie aplikacja automatycznie je zindeksuje.
2. **Użyj przycisku „Dodaj plik PDF"** w panelu bocznym aplikacji.

Po każdej zmianie parametrów chunkowania kliknij **🔄 Reindeksuj wszystkie dokumenty**, aby zastosować nowy podział na fragmenty.

## 🎚️ Parametry RAG — wyjaśnienie dla studentów

| Parametr | Co robi | Wpływ |
|---|---|---|
| **Chunk size** | Rozmiar pojedynczego fragmentu, na który dzielony jest dokument (w tokenach/znakach). | Większe chunki = więcej kontekstu w jednym fragmencie, ale mniej precyzyjny retrieval. Mniejsze chunki = precyzyjniejsze dopasowanie, ale rozproszony kontekst. |
| **Chunk overlap** | Liczba znaków współdzielonych między kolejnymi chunkami. | Zapobiega „przecięciu" ważnej informacji na granicy chunka. Typowo 10–20% rozmiaru chunka. |
| **Top-K** | Ile najbardziej podobnych fragmentów zostanie przekazanych modelowi jako kontekst. | Zbyt mało = brak potrzebnej informacji. Zbyt dużo = szum, rozmycie uwagi modelu, wyższy koszt. |
| **Próg podobieństwa** | Minimalne cosine-similarity chunka, aby został użyty. | Wyższy próg = tylko bardzo pasujące fragmenty; poniżej progu model zgłasza brak informacji. |
| **Temperature** | Kreatywność modelu. | 0 = deterministyczne, „suche" odpowiedzi (dobre dla faktów). >0.7 = kreatywne, mniej wierne źródłom. |
| **System prompt** | Instrukcja persony i stylu dla modelu. | Pozwala zmienić zachowanie bez zmiany kodu — np. tryb eksperta, tryb egzaminatora, tryb prostego języka. |

## 🔍 Panel funkcji

- **💬 Czat z dokumentami** — zadawanie pytań; każda odpowiedź pokazuje użyte fragmenty, strony, indeksy chunków i score podobieństwa (kolorowany: zielony >0.8, żółty 0.6–0.8, czerwony <0.6).
- **🔍 Inspektor chunków** — pełna lista chunków w bazie wektorowej z podglądem treści. Pozwala studentom zobaczyć, jak naprawdę dokument został podzielony.
- **⚙️ Parametry RAG** — suwaki na żywo.
- **📄 Dokumenty** — status indeksowania, upload, reindeksowanie.

## 🧱 Stack

- Next.js 14 (App Router) + TypeScript
- Tailwind CSS
- LangChain (`RecursiveCharacterTextSplitter`)
- `@anthropic-ai/sdk` — model `claude-sonnet-4-20250514` (streaming)
- `pdf-parse` — ekstrakcja tekstu z PDF
- Wektorowy in-memory store + lokalny embedder (feature hashing + token/bigram) — w pełni offline, deterministyczny, odpowiedni dla pokazu w sali.

## 📝 Uwagi dydaktyczne

- W konsoli serwera (terminal) zobaczysz logi każdego kroku: indeksowanie pliku, liczbę chunków, wyszukiwanie, score'y — przydatne do pokazu „pod maską".
- Historia rozmowy jest trzymana tylko w pamięci przeglądarki — odświeżenie strony ją czyści.
- Upload PDF zapisuje plik bezpośrednio do katalogu projektu (obok pozostałych PDF-ów).
