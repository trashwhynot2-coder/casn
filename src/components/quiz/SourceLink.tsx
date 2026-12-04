/**
 * The provenance line under a question: "TWK {…}/TWK+PEMBAHASAN.pdf · p.19".
 *
 * In dev the PDFs are served straight from attached_assets/data/, so the line is a
 * link that opens the file in a new tab at the question's page. A production build
 * only copies public/, and the bank is ~200 MB of PDFs, so they are deliberately not
 * bundled — there the line stays plain text rather than becoming a broken link.
 */

import { ExternalLink, FileText } from 'lucide-react';
import { cpnsPageNumber, cpnsPdfUrl } from '@/lib/cpnsSource';

type Props = {
  sourceFile: string;
  page: string | number;
  /** Pre-rendered label, e.g. "TWK {…}/TWK+PEMBAHASAN.pdf · p.19". */
  label: string;
  /** Show the leading document icon. */
  icon?: boolean;
  className?: string;
};

export function SourceLink({ sourceFile, page, label, icon = true, className = '' }: Props) {
  const url = import.meta.env.DEV ? cpnsPdfUrl(sourceFile, page) : null;
  const number = cpnsPageNumber(page);

  if (!url) {
    return (
      <span className={`inline-flex items-center gap-1.5 ${className}`}>
        {icon && <FileText size={13} className="shrink-0" />}
        <span>{label}</span>
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={number > 0 ? `Open ${sourceFile} at page ${number} in a new tab` : `Open ${sourceFile} in a new tab`}
      className={`inline-flex items-center gap-1.5 underline-offset-2 hover:text-foreground hover:underline ${className}`}
      data-testid="quiz-source-link"
    >
      {icon && <FileText size={13} className="shrink-0" />}
      <span>{label}</span>
      <ExternalLink size={11} className="shrink-0 opacity-60" />
    </a>
  );
}
