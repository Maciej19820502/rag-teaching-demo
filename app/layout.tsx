import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "RAG Teaching Demo",
  description: "Demo RAG dla warsztatów AI w finansach",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
