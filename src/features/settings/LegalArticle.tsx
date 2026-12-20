import type { LegalPage } from "./legal";

// Public legal page (Google OAuth branding links): same content as
// the in-app Settings view, reachable without opening the app.
export default function LegalArticle({ page }: { page: LegalPage }) {
  return (
    <main className="min-h-screen bg-paper px-4 py-8">
      <article className="mx-auto max-w-xl rounded-2xl border border-line bg-cream p-6 shadow-sm">
        <p className="text-xs font-extrabold uppercase tracking-wide text-muted">
          ByShu - JP
        </p>
        <h1 className="mt-1 font-serif text-2xl font-bold leading-8 text-maroon-deep">
          {page.title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink2">{page.intro}</p>
        {page.sections.map((s) => (
          <section key={s.heading} className="mt-5">
            <h2 className="text-sm font-bold text-maroon-deep">{s.heading}</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink2">{s.body}</p>
          </section>
        ))}
      </article>
    </main>
  );
}
