import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useCreateTransportMutation, useTransportListQuery, useUpdateTransportMutation } from '@/api/erpApi';
import { formatINR, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, FormField, Spinner } from '@/components/ui/form';
import { Badge, PageHeader } from '@/components/ui/misc';

function useAct() {
  const [error, setError] = useState(null);
  const run = async (promise, after) => {
    setError(null);
    try {
      const r = await promise.unwrap();
      after?.(r);
    } catch (err) {
      setError(err.details?.[0]?.message ?? err.message);
    }
  };
  return { error, run, setError };
}

function Section({ title, description, children }) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" aria-label={title}>
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function ToggleButton({ kind, item, label }) {
  const [update] = useUpdateTransportMutation();
  return (
    <Button variant="outline" size="sm" onClick={() => update({ kind, id: item.id, isActive: !item.isActive })} aria-label={`${item.isActive ? 'Deactivate' : 'Activate'} ${label}`}>
      {item.isActive ? 'Deactivate' : 'Activate'}
    </Button>
  );
}

function Buses() {
  const { data: buses = [], isLoading } = useTransportListQuery({ kind: 'buses', includeInactive: true });
  const [create] = useCreateTransportMutation();
  const { error, run } = useAct();
  const empty = { busNumber: '', registrationNo: '', driverName: '', driverPhone: '', capacity: '' };
  const [form, setForm] = useState(empty);
  const field = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  return (
    <Section title="Buses">
      {error && <Alert>{error}</Alert>}
      {isLoading ? (
        <Spinner />
      ) : (
        buses.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="py-2">Bus</th>
                <th className="py-2">Registration</th>
                <th className="py-2">Driver</th>
                <th className="py-2">Seats</th>
                <th className="py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {buses.map((b) => (
                <tr key={b.id}>
                  <td className="py-2 font-medium">
                    {b.busNumber} {!b.isActive && <Badge>Inactive</Badge>}
                  </td>
                  <td className="py-2">{b.registrationNo ?? '—'}</td>
                  <td className="py-2">{[b.driverName, b.driverPhone].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="py-2">{b.capacity ?? '—'}</td>
                  <td className="py-2 text-right">
                    <ToggleButton kind="buses" item={b} label={b.busNumber} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      <form
        className="grid items-end gap-3 sm:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          run(create({ kind: 'buses', ...form, capacity: form.capacity || null }), () => setForm(empty));
        }}
      >
        <FormField label="Bus number" required>
          <Input {...field('busNumber')} />
        </FormField>
        <FormField label="Registration no.">
          <Input {...field('registrationNo')} />
        </FormField>
        <FormField label="Driver name">
          <Input {...field('driverName')} />
        </FormField>
        <FormField label="Driver mobile">
          <Input type="tel" {...field('driverPhone')} />
        </FormField>
        <FormField label="Seats">
          <Input type="number" min={1} {...field('capacity')} />
        </FormField>
        <Button type="submit" disabled={!form.busNumber.trim()}>
          <Plus /> Add bus
        </Button>
      </form>
    </Section>
  );
}

function Stoppages() {
  const { data: stoppages = [], isLoading } = useTransportListQuery({ kind: 'stoppages', includeInactive: true });
  const { data: buses = [] } = useTransportListQuery({ kind: 'buses' });
  const [create] = useCreateTransportMutation();
  const { error, run, setError } = useAct();
  const [form, setForm] = useState({ name: '', busId: '', fee: '' });
  const busName = (id) => buses.find((b) => b.id === id)?.busNumber ?? '—';

  const submit = (e) => {
    e.preventDefault();
    const fee = rupeesToPaise(form.fee);
    if (Number.isNaN(fee)) {
      setError('Enter the fee like 800 or 800.50');
      return;
    }
    run(create({ kind: 'stoppages', name: form.name, busId: form.busId || null, defaultMonthlyFeePaise: fee ?? null }), () => setForm({ name: '', busId: '', fee: '' }));
  };

  return (
    <Section title="Stoppages" description="The monthly fee is a suggestion used when assigning transport to students.">
      {error && <Alert>{error}</Alert>}
      {isLoading ? (
        <Spinner />
      ) : (
        stoppages.length > 0 && (
          <ul className="divide-y rounded-lg border text-sm">
            {stoppages.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <span className="font-medium">{s.name}</span>
                {!s.isActive && <Badge>Inactive</Badge>}
                <span className="text-muted-foreground">Bus: {busName(s.busId)}</span>
                <span className="text-muted-foreground tabular-amount">{s.defaultMonthlyFeePaise !== null ? `${formatINR(s.defaultMonthlyFeePaise)} / month` : 'No default fee'}</span>
                <span className="ml-auto">
                  <ToggleButton kind="stoppages" item={s} label={s.name} />
                </span>
              </li>
            ))}
          </ul>
        )
      )}
      <form className="grid items-end gap-3 sm:grid-cols-4" onSubmit={submit}>
        <FormField label="Stoppage name" required>
          <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </FormField>
        <FormField label="Bus">
          <Select value={form.busId} onChange={(e) => setForm((f) => ({ ...f, busId: e.target.value }))}>
            <option value="">No bus</option>
            {buses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.busNumber}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Monthly fee (₹)">
          <Input inputMode="decimal" value={form.fee} onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))} />
        </FormField>
        <Button type="submit" disabled={!form.name.trim()}>
          <Plus /> Add stoppage
        </Button>
      </form>
    </Section>
  );
}

function Modes() {
  const { data: modes = [] } = useTransportListQuery({ kind: 'modes', includeInactive: true });
  const [create] = useCreateTransportMutation();
  const { error, run } = useAct();
  const [name, setName] = useState('');
  return (
    <Section title="Modes of transport" description="For example Bus, Van, Walk, Self.">
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {modes.map((m) => (
          <span key={m.id} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${m.isActive ? '' : 'text-muted-foreground line-through'}`}>
            {m.name}
            <ToggleButton kind="modes" item={m} label={m.name} />
          </span>
        ))}
      </div>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(create({ kind: 'modes', name }), () => setName(''));
        }}
      >
        <FormField label="Mode name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <Button type="submit" disabled={!name.trim()}>
          <Plus /> Add mode
        </Button>
      </form>
    </Section>
  );
}

/** Transport master (FR-031): buses, stoppages and modes. */
export function TransportPage() {
  return (
    <section aria-labelledby="page-title" className="space-y-6">
      <PageHeader title="Transport" description="Buses, stoppages and modes of transport used on student records." />
      <Buses />
      <Stoppages />
      <Modes />
    </section>
  );
}
