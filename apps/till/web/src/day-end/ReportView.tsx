// U-D12 — the X/Z report screen: number, period, tenders, VAT rates, seller totals, the per-session
// float deviation (SPEC 5.1 z.floatDeviation, D-720) and the provisional banner (SPEC 5.1 z.provisional)
// while `payload.provisional` is true. Danish only. The payload is the stored report of THIS register read
// back over `GET /api/reports/:eventId` (7-A condition 3 allows a stored report's figures).
import type { StoredReportDto } from '../../../shared/api';
import { COPY } from '../copy';
import { formatKr } from '../ui/parts';

/** The wire payload subset the screen reads (ZReportV1/XReportV1 on the wire; money is text). */
interface ReportPayload {
  readonly provisional?: boolean;
  readonly xNumber?: number;
  readonly zNumber?: number;
  readonly transDates?: readonly string[];
  readonly firstNr?: string | null;
  readonly lastNr?: string | null;
  readonly tenders?: readonly { readonly paymentType: string; readonly net?: { readonly count: number; readonly amountMinor: string } }[];
  readonly vatRates?: readonly { readonly rateBasisPoints: string; readonly net?: { readonly exclMinor: string; readonly vatMinor: string } }[];
  readonly sellers?: readonly { readonly empId: string; readonly count: number; readonly netInclMinor: string }[];
  readonly openOrders?: { readonly count: number; readonly openValueMinor: string; readonly takenLegsMinor: string };
  readonly drawerSessions?: readonly { readonly sessionSeq?: number; readonly standardFloatMinor?: string | null; readonly floatDeviationMinor?: string | null }[];
}

const asPayload = (v: unknown): ReportPayload => (typeof v === 'object' && v !== null ? (v as ReportPayload) : {});

export function ReportView({ report, onDone }: { report: StoredReportDto; onDone(): void }) {
  const p = asPayload(report.payload);
  const isZ = report.eventType === 'report.z_generated';
  const nr = isZ ? p.zNumber : p.xNumber;
  const period = `${p.firstNr ?? '–'}–${p.lastNr ?? '–'}`;
  const dates = (p.transDates ?? []).join(', ');
  return (
    <section className="dayend-panel" data-testid={isZ ? 'de-z' : 'de-x-report'} aria-label={isZ ? COPY.deZTitle : COPY.deXTitle}>
      <h3>{isZ ? COPY.deZTitle : COPY.deXTitle}</h3>
      <p className="report-nr num" data-testid="de-report-nr">
        {isZ ? COPY.deZNumber(nr ?? '?') : COPY.deXNumber(nr ?? '?')}
      </p>
      {p.provisional === true ? (
        <p className="provisional" data-testid="de-provisional">{COPY.deProvisional}</p>
      ) : null}
      <dl className="amount-rows">
        <div className="amount-row"><dt>{COPY.dePeriod}</dt><dd className="num" data-testid="de-period">{period}{dates ? ` (${dates})` : ''}</dd></div>
      </dl>

      {p.tenders && p.tenders.length > 0 ? (
        <div data-testid="de-tenders">
          <h4>{COPY.deTenders}</h4>
          <dl className="amount-rows">
            {p.tenders.map((t, i) => (
              <div className="amount-row" key={`${t.paymentType}-${i}`}>
                <dt>{COPY.deTenderName(t.paymentType)}{t.net ? ` (${t.net.count})` : ''}</dt>
                <dd className="num">{formatKr(t.net?.amountMinor ?? '0')}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {p.vatRates && p.vatRates.length > 0 ? (
        <div data-testid="de-vat">
          <h4>{COPY.deVat}</h4>
          <dl className="amount-rows">
            {p.vatRates.map((v, i) => (
              <div className="amount-row" key={`${v.rateBasisPoints}-${i}`}>
                <dt>{COPY.deVatLabel(v.rateBasisPoints)}</dt>
                <dd className="num">{formatKr(v.net?.vatMinor ?? '0')}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {p.sellers && p.sellers.length > 0 ? (
        <div data-testid="de-sellers">
          <h4>{COPY.deSellers}</h4>
          <dl className="amount-rows">
            {p.sellers.map((s, i) => (
              <div className="amount-row" key={`${s.empId}-${i}`}>
                <dt>{COPY.deSeller(s.empId)} ({s.count})</dt>
                <dd className="num">{formatKr(s.netInclMinor)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {p.openOrders && p.openOrders.count > 0 ? (
        <div data-testid="de-open-orders">
          <h4>{COPY.deOpenOrders}</h4>
          <dl className="amount-rows">
            <div className="amount-row"><dt>{COPY.deOpenOrders} ({p.openOrders.count})</dt><dd className="num">{formatKr(p.openOrders.openValueMinor)}</dd></div>
            {p.openOrders.takenLegsMinor !== '0' ? (
              <div className="amount-row"><dt>{COPY.deOpenOrdersTaken}</dt><dd className="num">{formatKr(p.openOrders.takenLegsMinor)}</dd></div>
            ) : null}
          </dl>
        </div>
      ) : null}

      {(p.drawerSessions ?? [])
        .filter((s) => s.floatDeviationMinor !== null && s.floatDeviationMinor !== undefined && s.floatDeviationMinor !== '0')
        .map((s, i) => (
          <p className="dayend-note" data-testid="de-float-deviation" key={i}>
            {COPY.deFloatDeviation(formatKr(s.standardFloatMinor ?? '0'), formatKr(s.floatDeviationMinor ?? '0'))}
          </p>
        ))}

      <div className="foot-row">
        <button type="button" className="btn primary" data-testid="de-report-done" onClick={onDone}>
          {COPY.deBack}
        </button>
      </div>
    </section>
  );
}
