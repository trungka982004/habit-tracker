export default function Loading() {
  return (
    <main className="auth-shell" aria-live="polite" aria-busy="true">
      <section className="auth-card auth-loading">
        <span className="auth-brand"><span className="auth-brand-mark">h.</span> habitual</span>
        <div className="auth-loading-orb" aria-hidden="true" />
        <p>Getting your space ready…</p>
      </section>
    </main>
  );
}
