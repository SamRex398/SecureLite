export default function RecommendationsList({ recommendations = [] }) {
  if (!recommendations.length) return <p className="py-6 text-center text-muted">Nothing to recommend for this scan.</p>;
  return (
    <ol className="stagger list-decimal pl-6 space-y-3 max-w-prose marker:font-bold marker:text-accent">
      {recommendations.map((text, i) => <li key={`${i}-${text}`} className="pl-1">{text}</li>)}
    </ol>
  );
}
