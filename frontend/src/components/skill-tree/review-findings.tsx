import type { TemplateReview } from '@/lib/types';

/**
 * The findings of an AI review, one line each as "[severity] message". Shared by the upload form (result of a
 * review just sent) and "mis retos" (why an earlier one was rejected), so both read the same.
 */
export function ReviewFindings({ findings }: { findings: TemplateReview['findings'] }) {
  if (!findings || findings.length === 0) return null;
  return (
    <div className="max-h-40 space-y-1.5 overflow-y-auto" data-testid="review-findings">
      {findings.map((f, i) => {
        const item = typeof f === 'string' ? { message: f, severity: undefined } : f;
        return (
          <p key={i} className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
            <span style={{ color: 'var(--st-text-primary)' }}>[{item.severity || 'info'}]</span> {item.message || 'hallazgo sin descripción'}
          </p>
        );
      })}
    </div>
  );
}
