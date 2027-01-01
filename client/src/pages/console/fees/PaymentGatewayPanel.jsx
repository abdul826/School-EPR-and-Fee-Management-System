import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CheckCircle2, Link2Off, RefreshCw, Webhook } from 'lucide-react';
import {
  useConnectGatewayMutation,
  useDisconnectGatewayMutation,
  useGatewayStatusQuery,
  useLazyGatewayOauthUrlQuery,
  useReconcileGatewayMutation,
  useSetOnlinePaymentsMutation,
} from '@/api/erpApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, FormField, PasswordInput, Spinner } from '@/components/ui/form';
import { Badge } from '@/components/ui/misc';

const EMPTY = { keyId: '', keySecret: '', webhookSecret: '', accountId: '' };
const message = (err) => err?.details?.[0]?.message ?? err?.message ?? 'Something went wrong';
const OAUTH_ERRORS = { LIVE_MODE_BLOCKED: 'Live Razorpay is not allowed yet. Use test mode.', OAUTH_STATE_INVALID: 'The connection request expired. Please try again.' };

/** Settings → Payment Gateway: the school's own Razorpay (TEST MODE), the online-payments switch and the webhook details. */
export function PaymentGatewayPanel() {
  const { data, isLoading, isError, error } = useGatewayStatusQuery();
  const [connect, { isLoading: connecting }] = useConnectGatewayMutation();
  const [disconnect] = useDisconnectGatewayMutation();
  const [toggle] = useSetOnlinePaymentsMutation();
  const [reconcile, { isLoading: checking }] = useReconcileGatewayMutation();
  const [fetchOauthUrl] = useLazyGatewayOauthUrlQuery();
  const [params] = useSearchParams();
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState(null);
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    if (params.get('connected')) setStatus({ tone: 'success', text: 'Razorpay is connected.' });
    else if (params.get('error')) setStatus({ tone: 'error', text: OAUTH_ERRORS[params.get('error')] ?? 'Razorpay could not be connected. Please try again.' });
  }, [params]);

  if (isLoading) return <Spinner className="py-12" />;
  if (isError) return <Alert>{error?.message ?? 'Could not load the payment gateway.'}</Alert>;

  const run = async (action, okText) => {
    setStatus(null);
    try {
      await action();
      if (okText) setStatus({ tone: 'success', text: okText });
      return true;
    } catch (err) {
      setStatus({ tone: 'error', text: message(err) });
      return false;
    }
  };
  const set = (patch) => {
    setStatus(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const webhookUrl = `${window.location.origin}${data.webhookPath}`;

  return (
    <div className="space-y-6">
      {status && <Alert tone={status.tone}>{status.text}</Alert>}

      <section aria-label="Razorpay connection" className="space-y-4 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Razorpay</h2>
          <Badge tone="warning">Test mode</Badge>
          {data.connected ? <Badge tone="success">Connected</Badge> : <Badge tone="neutral">Not connected</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">
          Fees paid online go straight to your own Razorpay account. Only test mode is available for now, so no real money moves.
        </p>

        {data.connected ? (
          <>
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              {[
                ['Account', data.accountId],
                ['Key Id', data.keyId],
                ['Connected with', data.strategy === 'OAUTH' ? 'Razorpay login' : 'Test keys'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-medium break-all">{value}</dd>
                </div>
              ))}
            </dl>
            {confirmOff ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 p-3 text-sm">
                <span>Disconnecting turns off online payments and forgets the keys. Continue?</span>
                <Button variant="destructive" size="sm" onClick={() => run(() => disconnect().unwrap(), 'Razorpay is disconnected.').then(() => setConfirmOff(false))}>
                  Yes, disconnect
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmOff(false)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setConfirmOff(true)}>
                <Link2Off /> Disconnect Razorpay
              </Button>
            )}
          </>
        ) : (
          <>
            {data.oauthAvailable && (
              <div>
                <Button
                  onClick={() =>
                    run(async () => {
                      const { url } = await fetchOauthUrl().unwrap();
                      window.location.assign(url);
                    })
                  }
                >
                  Connect with Razorpay
                </Button>
                <p className="mt-2 text-xs text-muted-foreground">Or paste your test keys below.</p>
              </div>
            )}
            <form
              className="grid gap-4 sm:grid-cols-2"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                run(() => connect({ ...form, keyId: form.keyId.trim(), accountId: form.accountId.trim() }).unwrap(), 'Razorpay is connected.').then((done) => done && setForm(EMPTY));
              }}
            >
              <FormField label="Key Id" hint="Starts with rzp_test_">
                <Input value={form.keyId} onChange={(e) => set({ keyId: e.target.value })} autoComplete="off" />
              </FormField>
              <FormField label="Key Secret">
                <PasswordInput value={form.keySecret} onChange={(e) => set({ keySecret: e.target.value })} autoComplete="off" />
              </FormField>
              <FormField label="Account Id" hint="Starts with acc_ (Razorpay → Account & Settings)">
                <Input value={form.accountId} onChange={(e) => set({ accountId: e.target.value })} autoComplete="off" />
              </FormField>
              <FormField label="Webhook secret" hint="The secret you set on the webhook in Razorpay">
                <PasswordInput value={form.webhookSecret} onChange={(e) => set({ webhookSecret: e.target.value })} autoComplete="off" />
              </FormField>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={connecting}>
                  Connect with test keys
                </Button>
              </div>
            </form>
          </>
        )}
      </section>

      <section aria-label="Online payments" className="space-y-3 rounded-xl border bg-card p-6">
        <h2 className="font-semibold">Online payments for parents</h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={data.onlinePaymentsEnabled} disabled={!data.connected} onChange={(e) => run(() => toggle(e.target.checked).unwrap())} />
          <span>
            <span className="font-medium">Let parents pay fees online</span>
            <span className="block text-muted-foreground">{data.connected ? 'Parents see a Pay online button in their portal.' : 'Connect Razorpay first.'}</span>
          </span>
        </label>
      </section>

      <section aria-label="Webhook" className="space-y-3 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Webhook className="size-4" aria-hidden="true" /> Webhook
        </h2>
        <p className="text-sm text-muted-foreground">In Razorpay, add this webhook so payments are confirmed even if a parent closes the page. It must be reachable from the internet.</p>
        <p className="rounded-lg bg-muted p-3 font-mono text-xs break-all">{webhookUrl}</p>
        <p className="text-sm">
          Events: <span className="font-mono text-xs">{data.webhookEvents.join(', ')}</span>
        </p>
        {data.connected && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button variant="outline" size="sm" disabled={checking} onClick={() => run(async () => {
              const r = await reconcile().unwrap();
              setStatus({ tone: 'success', text: `Checked ${r.checked} pending order(s): ${r.settled} payment(s) added, ${r.expired} expired, ${r.refundsBooked} refund(s) booked.` });
            })}>
              <RefreshCw /> Check pending payments now
            </Button>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <CheckCircle2 className="size-3" aria-hidden="true" /> This also runs automatically every few minutes.
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
