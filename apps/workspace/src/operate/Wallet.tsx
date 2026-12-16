/**
 * The wallet is an editorial statement of what a person holds, not a fintech
 * dashboard. One number, set in the serif face; under it, in plain words, what
 * that number is and is not. Then two hairline lists: how the count is earned,
 * and every entry the kernel has actually written. Then the soulbound tokens,
 * including the revoked ones — a record that was taken back is still a record.
 *
 * PROTOTYPE: the pilot ledger is real; the numbers are records of completed
 * work and carry no monetary value. Nothing here can be withdrawn, transferred,
 * bought or converted, and there is no control on this page that pretends
 * otherwise — no balance to settle, no payout, no exchange.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import { api, type WalletPayload } from '../api';
import { Empty, ErrorNote, Loading, Section, Surface, shortDate } from './ui';

export default function WalletSurface({ data }: { data: BootstrapPayload }) {
  const [wallet, setWallet] = useState<WalletPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Only the newest read may settle the page; an older answer is dropped.
  const request = useRef(0);

  const load = useCallback(async () => {
    const seq = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const payload = await api.wallet();
      if (seq !== request.current) return;
      setWallet(payload);
    } catch (err) {
      if (seq !== request.current) return;
      setError(err instanceof Error ? err.message : 'The wallet could not be read.');
    } finally {
      if (seq === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Liveness: re-read on return and every 30s; the last read stays visible.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      request.current += 1;
    };
  }, [load]);

  const tokens = wallet ? wallet.pilotTokens.toLocaleString('en-GB') : '0';
  const counted = wallet ? wallet.ledger.length : 0;
  const minedKinds = wallet ? wallet.mining.filter((rule) => rule.count > 0).length : 0;
  const revoked = wallet ? wallet.sbts.filter((token) => token.status === 'revoked').length : 0;

  return (
    <Surface
      eyebrow={<span>{data.currentInstitution.name}</span>}
      title="Wallet"
      lead="Pilot tokens counted for finished work, the rules that count them, and soulbound tokens minted to you. None of it is money."
      aside={
        <>
          <span className="op-aside-line">{data.currentActor.name}</span>
          <span className="op-aside-line">Non-withdrawable · no cash value</span>
        </>
      }
    >
      {loading && !wallet ? <Loading rows={4} /> : null}
      {error ? <ErrorNote message={error} onRetry={() => void load()} /> : null}

      {wallet ? (
        <>
          <div className="wl-holdings">
            <p className="wl-holdings-kicker">Pilot tokens held</p>
            <p className="wl-holdings-value">{tokens}</p>
            <p className="wl-holdings-note">{wallet.notice}</p>
            <p className="wl-holdings-meta">
              {counted === 0
                ? 'Nothing on record yet.'
                : counted + (counted === 1 ? ' entry on record.' : ' entries on record.')}
            </p>
          </div>

          <Section title="How you mine" meta={minedKinds + ' of ' + wallet.mining.length + ' kinds done'}>
            {wallet.mining.length === 0 ? (
              <Empty
                title="The pilot rules are not published yet."
                hint="When the server states what counts, it will be listed here rather than invented by this page."
              />
            ) : (
              <ol className="wl-list">
                {wallet.mining.map((rule) => (
                  <li className="wl-line" key={rule.sourceKind}>
                    <span className="wl-line-main">
                      <span className="wl-line-title">{rule.label}</span>
                      <span className="wl-line-sub">
                        {rule.count === 0 ? 'Nothing counted yet' : rule.count + ' recorded'}
                      </span>
                    </span>
                    <span className="wl-line-rate">{rule.award} each</span>
                    <span className="wl-line-total">{rule.total}</span>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section title="Recent ledger" meta={counted === 0 ? 'Empty' : counted + (counted === 1 ? ' entry' : ' entries')}>
            {wallet.ledger.length === 0 ? (
              // The holdings block above already says nothing is on record and
              // this section's meta says Empty. A third boxed repetition of the
              // same sentence is clutter, not an empty state.
              <p className="wl-quiet">Accepted work lands here on the day the kernel records it.</p>
            ) : (
              <ol className="wl-list">
                {wallet.ledger.map((entry) => (
                  <li className="wl-line" key={entry.id}>
                    <span className="wl-line-main">
                      <span className="wl-line-title">{entry.reason}</span>
                      <span className="wl-line-sub">
                        {entry.sourceKind.replace(/_/g, ' ')} · {shortDate(entry.createdAt)}
                      </span>
                    </span>
                    <span className="wl-line-amount">{entry.amount}</span>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section
            title="Soulbound tokens"
            meta={
              wallet.sbts.length === 0
                ? 'None held'
                : wallet.sbts.length + ' held' + (revoked > 0 ? ' · ' + revoked + ' revoked' : '')
            }
          >
            {wallet.sbts.length === 0 ? (
              <Empty
                title="You hold no soulbound tokens yet."
                hint="Minted by an issuer for verified work. Bound to you; revoked tokens stay here, struck through."
              />
            ) : (
              <ol className="wl-list">
                {wallet.sbts.map((token) => (
                  <li
                    className="wl-sbt"
                    data-revoked={token.status === 'revoked' ? 'true' : 'false'}
                    key={token.id}
                  >
                    <span className="wl-sbt-kind">{token.kind}</span>
                    <span className="wl-sbt-main">
                      <span className="wl-sbt-title">{token.title}</span>
                      <span className="wl-sbt-sub">
                        {token.issuerName} · minted {shortDate(token.mintedAt)}
                      </span>
                    </span>
                    {token.status === 'revoked' ? (
                      <span className="wl-sbt-flag">revoked</span>
                    ) : (
                      <span className="wl-sbt-code">{token.tokenCode}</span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Section>

        </>
      ) : null}
    </Surface>
  );
}
