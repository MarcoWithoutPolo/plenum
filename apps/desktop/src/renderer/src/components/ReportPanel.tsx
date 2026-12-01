import { useEffect, useState } from 'react';
import type { ProjectReport } from '@plenum/core';
import { api } from '@/lib/api';
import { errorText, providerName } from '@/lib/store';
import { ProviderDot } from './bits';

const KIND_WORDS: Record<string, string> = {
  tests: 'tests failed',
  review: 'review asked for changes',
  visual: 'visual problems',
  no_changes: 'no changes made',
  conflict: 'merge conflicts',
  combined_tests: 'tests failed once combined',
  crash: 'a CLI or step crashed',
  stall: 'a CLI went quiet',
  limit: 'usage limits',
  question: 'questions',
};

/** "45 s", "12 min", "2 h 5 min". */
export function durationText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

const tokens = (n: number) =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(1)}M`
    : n >= 1000
      ? `${Math.round(n / 1000)}k`
      : String(n);

/**
 * The run report (1.4): what the project produced, what each AI did and cost, what was decided
 * for you, and what got in the way. From the project's own log; nothing is estimated.
 */
export function ReportPanel({ projectId, version }: { projectId: string; version: string }) {
  const [report, setReport] = useState<ProjectReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api()
      .projects.report(projectId)
      .then((r) => live && setReport(r))
      .catch((err: unknown) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [projectId, version]);

  if (error) return <p className="mt-4 text-[13px] text-danger">{error}</p>;
  if (!report) return null;
  const took =
    report.startedAt && report.endedAt ? durationText(report.endedAt - report.startedAt) : null;
  return (
    <section
      aria-label="Report"
      className="mt-5 rounded-2xl border border-line bg-panel px-5 py-4 shadow-card"
    >
      <h2 className="text-[14.5px] font-semibold">Report</h2>
      <p className="mt-1 text-[13px] text-muted">
        {report.tasks.merged} merged, {report.tasks.failed} failed, {report.tasks.skipped} skipped
        {report.tasks.open ? `, ${report.tasks.open} still open` : ''}
        {took ? ` · ${took} from start to finish` : report.startedAt ? ' · still going' : ''} ·{' '}
        {report.lines} lines changed
      </p>

      {report.ais.length > 0 && (
        <table className="mt-3 w-full text-left text-[12.5px]">
          <caption className="sr-only">Per AI</caption>
          <thead className="text-faint">
            <tr>
              <th className="py-1 font-medium">AI</th>
              <th className="py-1 font-medium">Requests</th>
              <th className="py-1 font-medium">Time</th>
              <th className="py-1 text-right font-medium">Tokens in / out</th>
            </tr>
          </thead>
          <tbody>
            {report.ais.map((a) => (
              <tr key={a.provider} className="border-t border-line">
                <td className="py-1.5">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <ProviderDot provider={a.provider} />
                    {providerName(a.provider)}
                  </span>
                </td>
                <td className="py-1.5">
                  {a.runs}{' '}
                  <span className="text-faint">
                    (
                    {Object.entries(a.roles)
                      .map(
                        ([role, n]) =>
                          `${n} ${role === 'planner' ? 'planning' : role === 'builder' ? 'building' : role === 'reviewer' ? 'reviewing' : role}`,
                      )
                      .join(', ')}
                    )
                  </span>
                </td>
                <td className="py-1.5">{durationText(a.durationMs)}</td>
                <td className="py-1.5 text-right tabular-nums">
                  {tokens(a.inputTokens)} / {tokens(a.outputTokens)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(report.retries.length > 0 || report.questions > 0) && (
        <p className="mt-3 text-[12.5px] text-muted">
          <span className="font-medium text-ink">Along the way: </span>
          {[
            ...report.retries.map(
              (r) => `${r.count} sent back for ${KIND_WORDS[r.kind] ?? r.kind}`,
            ),
            ...(report.questions
              ? [`${report.questions} question${report.questions === 1 ? '' : 's'} for you`]
              : []),
          ].join(' · ')}
        </p>
      )}

      {report.decisions.length > 0 && (
        <div className="mt-3">
          <h3 className="text-[12.5px] font-semibold text-muted">Decided for this project</h3>
          <ul className="mt-1 flex flex-col gap-1 text-[12.5px]">
            {report.decisions.map((d) => (
              <li key={`${d.question}-${d.answer}`}>
                <span className="text-muted">{d.question}</span> {d.answer}
                {d.assumed && (
                  <span className="text-faint"> · assumed{d.task ? ` in ${d.task}` : ''}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
