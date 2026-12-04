import type { Metadata } from "next";
import ToolsWorkspace from "@/components/tools-workspace";

export const metadata: Metadata = {
  title: "Бесплатные инструменты для Telegram и маркетинга — AI Seller",
  description:
    "UTM-генератор, калькулятор рекламных метрик (CTR, CPM, CPL, CPA, ROI) и конструктор Telegram-ссылок. Бесплатно, без регистрации — работает в браузере.",
  keywords: [
    "UTM генератор",
    "калькулятор CTR CPM CPL CPA ROI",
    "Telegram ссылки",
    "конструктор t.me ссылок",
    "инструменты для SMM",
    "utm метки",
  ],
  robots: { index: true, follow: true },
  alternates: { canonical: "/tools" },
  openGraph: {
    title: "Бесплатные инструменты для Telegram и маркетинга — AI Seller",
    description:
      "UTM-генератор, калькулятор рекламных метрик и конструктор Telegram-ссылок. Бесплатно, без регистрации.",
    type: "website",
    url: "/tools",
  },
};

export default function PublicToolsPage() {
  return (
    <main className="public-tools">
      <header className="public-tools__header">
        <a className="public-tools__brand" href="/">
          <span className="public-tools__mark">✦</span>
          <span>AI Seller <i>Ecosystem</i></span>
        </a>
        <a className="secondary" href="/login">
          Войти в кабинет
        </a>
      </header>
      <section className="public-tools__intro">
        <p className="eyebrow">БЕСПЛАТНЫЕ ИНСТРУМЕНТЫ</p>
        <h1>Инструменты для Telegram и маркетинга</h1>
        <p className="public-tools__lead">
          UTM-генератор, калькулятор рекламных метрик и конструктор Telegram-ссылок.
          Всё работает прямо в браузере, данные никуда не отправляются.
        </p>
      </section>
      <ToolsWorkspace />
      <footer className="public-tools__footer">
        <span>AI Seller Ecosystem · бесплатные инструменты</span>
        <span>
          <a href="/login">Войти в кабинет</a>
        </span>
      </footer>
    </main>
  );
}
