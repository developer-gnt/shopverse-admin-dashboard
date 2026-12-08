import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useMemo } from 'react';

export type CsvCellValidator = (column: string, value: string) => string | null;

export interface CsvParseResult {
  headers: string[];
  missingHeaders: string[];
  rows: {
    rowIndex: number;
    values: string[];
    errors: Record<number, string>;
  }[];
  errorCount: number;
}

export function parseAndValidateCsv(
  csvText: string,
  requiredColumns: string[],
  validateCell?: CsvCellValidator
): CsvParseResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      headers: [],
      missingHeaders: requiredColumns,
      rows: [],
      errorCount: requiredColumns.length,
    };
  }

  const headers = lines[0].split(',').map((h) => h.trim());
  const headerLower = new Set(headers.map((h) => h.toLowerCase()));
  const missingHeaders = requiredColumns.filter((c) => !headerLower.has(c.toLowerCase()));

  let errorCount = missingHeaders.length;
  const rows = lines.slice(1).map((line, idx) => {
    const values = line.split(',').map((v) => v.trim());
    const errors: Record<number, string> = {};

    headers.forEach((col, colIdx) => {
      const val = values[colIdx] ?? '';
      const isReq = requiredColumns.some((r) => r.toLowerCase() === col.toLowerCase());
      if (isReq && !val) {
        errors[colIdx] = `${col} is required`;
        errorCount += 1;
        return;
      }
      if (validateCell) {
        const msg = validateCell(col, val);
        if (msg) {
          errors[colIdx] = msg;
          errorCount += 1;
        }
      }
    });

    if (values.length < headers.length) {
      for (let i = values.length; i < headers.length; i++) {
        if (!errors[i]) {
          errors[i] = `Missing column ${headers[i]}`;
          errorCount += 1;
        }
      }
    }

    return { rowIndex: idx + 1, values, errors };
  });

  return { headers, missingHeaders, rows, errorCount };
}

interface CsvPreviewTableProps {
  csvText: string;
  requiredColumns: string[];
  validateCell?: CsvCellValidator;
}

export function CsvPreviewTable({
  csvText,
  requiredColumns,
  validateCell,
}: CsvPreviewTableProps) {
  const parsed = useMemo(
    () => parseAndValidateCsv(csvText, requiredColumns, validateCell),
    [csvText, requiredColumns, validateCell]
  );

  if (parsed.headers.length === 0) {
    return (
      <div className="mt-3 rounded-xl border border-border-subtle bg-bg-main p-3 text-xs text-text-muted">
        Paste CSV rows above to preview and validate columns.
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-text-secondary">
          Live Preview ({parsed.rows.length} data {parsed.rows.length === 1 ? 'row' : 'rows'})
        </span>
        {parsed.errorCount > 0 || parsed.rows.length === 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-status-error/15 px-2.5 py-0.5 text-[11px] font-semibold text-status-error">
            <AlertCircle className="h-3 w-3" />
            {parsed.rows.length === 0
              ? 'Add at least 1 data row'
              : `${parsed.errorCount} validation issue${parsed.errorCount > 1 ? 's' : ''}`}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-status-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-status-success">
            <CheckCircle2 className="h-3 w-3" />
            All rows valid
          </span>
        )}
      </div>

      {parsed.missingHeaders.length > 0 && (
        <div className="rounded-lg border border-status-error/40 bg-status-error/10 px-3 py-2 text-[11px] text-status-error">
          Missing required header(s):{' '}
          <span className="font-mono font-semibold">{parsed.missingHeaders.join(', ')}</span>
        </div>
      )}

      <div className="max-h-44 overflow-auto rounded-xl border border-border-subtle bg-bg-main">
        <table className="w-full border-collapse text-left text-[11px]">
          <thead>
            <tr className="border-b border-border-subtle bg-bg-card-secondary/60 text-text-secondary whitespace-nowrap">
              <th className="px-2.5 py-2">#</th>
              {parsed.headers.map((h, i) => (
                <th key={i} className="px-2.5 py-2 font-mono">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle/60">
            {parsed.rows.slice(0, 8).map((row) => (
              <tr key={row.rowIndex}>
                <td className="px-2.5 py-1.5 text-text-muted">{row.rowIndex}</td>
                {parsed.headers.map((_h, colIdx) => {
                  const err = row.errors[colIdx];
                  const val = row.values[colIdx] ?? '';
                  return (
                    <td
                      key={colIdx}
                      title={err || val}
                      className={`max-w-[140px] truncate px-2.5 py-1.5 ${
                        err
                          ? 'bg-status-error/15 font-medium text-status-error'
                          : 'text-text-primary'
                      }`}
                    >
                      {val || <span className="italic text-status-error">empty</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
