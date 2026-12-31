import { Plus, Trash2 } from 'lucide-react';
import { formatINR, paiseToRupeesInput, rupeesToPaise } from '@/lib/format';
import { splitAnnual } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { FormField } from '@/components/ui/form';

let counter = 0;
export const newRow = (head, item = {}) => ({
  key: `row-${(counter += 1)}`,
  feeHeadId: head?.id ?? '',
  amount: item.amountPaise ? paiseToRupeesInput(item.amountPaise) : '',
  spread: item.spread ?? head?.spreadAnnually ?? false,
  concession: item.newAdmissionConcessionOnly ?? head?.newAdmissionConcessionOnly ?? false,
  mode: item.percentBp ? 'PERCENT' : 'AMOUNT',
  percent: item.percentBp ? String(item.percentBp / 100) : '',
});

export const rowsFromItems = (items, heads) => items.map((i) => newRow(heads.find((h) => h.id === i.feeHeadId) ?? { id: i.feeHeadId }, i));

/** Converts editor rows into the API payload; returns `{ error }` for the first row that is not valid. */
export function itemsPayload(rows, heads) {
  const items = [];
  for (const [index, row] of rows.entries()) {
    const head = heads.find((h) => h.id === row.feeHeadId);
    if (!head) return { error: `Row ${index + 1}: choose a fee head` };
    if (!head.isTransport && row.concession && row.mode === 'PERCENT') {
      const percent = Number(row.percent);
      if (!(percent > 0 && percent <= 100)) return { error: `Row ${index + 1}: enter a percentage between 0 and 100` };
      items.push({ feeHeadId: head.id, amountPaise: 0, newAdmissionConcessionOnly: true, percentBp: Math.round(percent * 100) });
      continue;
    }
    const amountPaise = rupeesToPaise(row.amount);
    if (Number.isNaN(amountPaise) || (amountPaise === undefined && !head.isTransport)) return { error: `Row ${index + 1}: enter the amount like 1200 or 1200.50` };
    items.push(
      head.isTransport
        ? { feeHeadId: head.id, amountPaise: amountPaise ?? 0 }
        : { feeHeadId: head.id, amountPaise, spread: row.spread, newAdmissionConcessionOnly: row.concession }
    );
  }
  return { items };
}

/** Monthly figures for a row, as the server will compute them (first month carries the extra rupees). */
function monthlyHint(row, head) {
  const paise = rupeesToPaise(row.amount);
  if (!paise || Number.isNaN(paise) || head?.isTransport || (row.concession && row.mode === 'PERCENT')) return null;
  return row.spread ? `≈ ${formatINR(splitAnnual(paise)[0])}/mo` : `${formatINR(paise)}/mo`;
}

/** Fee items of a structure: head, amount, spread over 12 months, concession for new admissions only. */
export function ItemsEditor({ rows, onChange, heads }) {
  const update = (key, patch) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const used = new Set(rows.map((r) => r.feeHeadId));
  const total = rows.reduce((sum, row) => {
    const head = heads.find((h) => h.id === row.feeHeadId);
    const paise = rupeesToPaise(row.amount);
    if (!head || head.isTransport || row.concession || !paise || Number.isNaN(paise)) return sum;
    return sum + (row.spread ? splitAnnual(paise)[0] : paise);
  }, 0);

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Fee items</legend>
      {rows.map((row, index) => {
        const head = heads.find((h) => h.id === row.feeHeadId);
        const hint = monthlyHint(row, head);
        return (
          <div key={row.key} className="space-y-2 rounded-lg border bg-background p-3">
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_9rem_auto]">
              <FormField label={`Fee head ${index + 1}`}>
                <Select
                  value={row.feeHeadId}
                  onChange={(e) => {
                    const next = heads.find((h) => h.id === e.target.value);
                    update(row.key, { feeHeadId: e.target.value, spread: next?.spreadAnnually ?? false, concession: next?.newAdmissionConcessionOnly ?? false });
                  }}
                >
                  <option value="">Choose head</option>
                  {heads.map((h) => (
                    <option key={h.id} value={h.id} disabled={used.has(h.id) && h.id !== row.feeHeadId}>
                      {h.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              {head?.isTransport || !(row.concession && row.mode === 'PERCENT') ? (
                <FormField label={head?.isTransport ? 'Fallback ₹/month' : `Amount ₹ ${row.spread ? '(per year)' : '(per month)'}`}>
                  <Input inputMode="decimal" value={row.amount} onChange={(e) => update(row.key, { amount: e.target.value })} aria-label={`Amount for item ${index + 1}`} />
                </FormField>
              ) : (
                <FormField label="Percentage of charges">
                  <Input inputMode="decimal" value={row.percent} onChange={(e) => update(row.key, { percent: e.target.value })} aria-label={`Percent for item ${index + 1}`} />
                </FormField>
              )}
              <Button type="button" variant="ghost" size="icon" onClick={() => onChange(rows.filter((r) => r.key !== row.key))} aria-label={`Remove item ${index + 1}`}>
                <Trash2 />
              </Button>
            </div>
            {head?.isTransport ? (
              <p className="text-xs text-muted-foreground">Optional service. Each student pays their own transport fee; this amount is used only when a student has none.</p>
            ) : (
              head && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={row.spread} disabled={row.concession && row.mode === 'PERCENT'} onChange={(e) => update(row.key, { spread: e.target.checked })} /> Spread /12
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={row.concession} onChange={(e) => update(row.key, { concession: e.target.checked })} /> Concession only (new admissions)
                  </label>
                  {row.concession && (
                    <Select aria-label={`Concession type for item ${index + 1}`} value={row.mode} onChange={(e) => update(row.key, { mode: e.target.value })} className="h-8 w-40">
                      <option value="AMOUNT">Fixed amount</option>
                      <option value="PERCENT">% of charges</option>
                    </Select>
                  )}
                  {hint && <span className="font-medium text-primary tabular-amount">{hint}</span>}
                </div>
              )
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, newRow(null)])}>
          <Plus /> Add item
        </Button>
        <p className="text-sm font-medium tabular-amount" aria-live="polite">
          Monthly total: {formatINR(total)}
        </p>
      </div>
    </fieldset>
  );
}
