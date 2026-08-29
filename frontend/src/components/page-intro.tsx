type PageIntroProps = {
  eyebrow: string;
  title: string;
  summary: string;
};

export function PageIntro({ eyebrow, title, summary }: PageIntroProps) {
  return (
    <header className="page-intro">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p>{summary}</p>
    </header>
  );
}