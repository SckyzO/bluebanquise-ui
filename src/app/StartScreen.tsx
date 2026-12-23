/** What the page shows when BBUI cannot start: the shell needs the login, or a file, to be there. */
export function StartScreen({
  title = 'BBUI does not answer',
  hint,
}: {
  title?: string;
  hint: string;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-(--color-bg-base) p-6 text-center">
      <div role="alert">
        <h1 className="text-xl font-semibold text-(--color-text-primary)">{title}</h1>
        <p className="mt-2 text-sm text-(--color-text-secondary)">{hint}</p>
      </div>
    </main>
  );
}
