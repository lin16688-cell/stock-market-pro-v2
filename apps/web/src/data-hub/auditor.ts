import {
  AuditRejection,
  CanonicalBar,
  CanonicalBarSchema,
  CanonicalEnvelope,
  CanonicalEnvelopeSchema,
  CanonicalQuote,
  CanonicalQuoteSchema,
} from './schemas';

export interface AuditOutcome<T = CanonicalEnvelope> {
  accepted: boolean;
  envelope?: T;
  seqGap?: { expected: number; received: number };
  rejection?: AuditRejection;
}

interface SymbolTrackState {
  lastExchangeTs: number;
  lastPriority: number;
  lastPrice?: number;
}

const MAX_QUARANTINE = 200;

/**
 * Frontend Gate 2 Auditor (Anti-Corruption Layer):
 * Every inbound packet MUST pass schema, geometry, spike, monotonic timestamp,
 * and source priority checks before entering the single CanonicalDataBus.
 */
export class FrontendIngressAuditor {
  private lastSeq: number | null = null;
  private symbolState = new Map<string, SymbolTrackState>();
  private quarantine: AuditRejection[] = [];

  auditEnvelope(raw: unknown): AuditOutcome {
    const parsedEnv = CanonicalEnvelopeSchema.safeParse(raw);
    if (!parsedEnv.success) {
      return this.reject('unknown', 'unknown', 'SCHEMA_INVALID', parsedEnv.error.issues[0]?.message ?? 'Invalid envelope');
    }

    const env = parsedEnv.data;

    // 1. Channel payload strict validation
    if (env.channel === 'quote') {
      const parsedQuote = CanonicalQuoteSchema.safeParse(env.payload);
      if (!parsedQuote.success) {
        return this.reject(
          env.source,
          env.symbol,
          'PAYLOAD_INVALID',
          parsedQuote.error.issues[0]?.message ?? 'Invalid quote payload',
        );
      }
      const sanity = this.checkQuoteSanity(env, parsedQuote.data);
      if (sanity) return sanity;
    } else if (env.channel === 'bar') {
      const parsedBar = CanonicalBarSchema.safeParse(env.payload);
      if (!parsedBar.success) {
        return this.reject(
          env.source,
          env.symbol,
          'PAYLOAD_INVALID',
          parsedBar.error.issues[0]?.message ?? 'Invalid bar payload',
        );
      }
      const sanity = this.checkBarSanity(env, parsedBar.data);
      if (sanity) return sanity;
    }

    // 2. Sequence gap detection
    let seqGap: { expected: number; received: number } | undefined;
    if (this.lastSeq !== null && env.seq > this.lastSeq + 1) {
      seqGap = { expected: this.lastSeq + 1, received: env.seq };
    }
    if (this.lastSeq === null || env.seq > this.lastSeq) {
      this.lastSeq = env.seq;
    }

    return { accepted: true, envelope: env, seqGap };
  }

  private checkQuoteSanity(env: CanonicalEnvelope, quote: CanonicalQuote): AuditOutcome | null {
    const key = `${env.channel}:${env.market}:${env.symbol}`;
    const prev = this.symbolState.get(key);

    // Reject timestamp regression
    if (prev && env.exchangeTs < prev.lastExchangeTs) {
      return this.reject(
        env.source,
        env.symbol,
        'TIMESTAMP_REGRESSION',
        `exchangeTs ${env.exchangeTs} < previous ${prev.lastExchangeTs}`,
      );
    }

    // Reject lower-priority source overwriting fresh higher-priority quote within 5s window
    if (prev && env.priority > prev.lastPriority && env.exchangeTs - prev.lastExchangeTs < 5000) {
      return this.reject(
        env.source,
        env.symbol,
        'LOWER_PRIORITY_STALE',
        `priority ${env.priority} cannot override fresher priority ${prev.lastPriority}`,
      );
    }

    // Taiwan TSE/OTC sanity spike check (>15% deviation from prevClose is impossible on regular cash equities)
    if ((env.market === 'tse' || env.market === 'otc') && quote.prevClose && quote.prevClose > 0) {
      const pct = Math.abs(quote.price - quote.prevClose) / quote.prevClose;
      if (pct > 0.15) {
        return this.reject(
          env.source,
          env.symbol,
          'PRICE_SPIKE_ANOMALY',
          `price ${quote.price} deviates ${(pct * 100).toFixed(2)}% from prevClose ${quote.prevClose}`,
        );
      }
    }

    this.symbolState.set(key, {
      lastExchangeTs: env.exchangeTs,
      lastPriority: env.priority,
      lastPrice: quote.price,
    });
    return null;
  }

  private checkBarSanity(env: CanonicalEnvelope, _bar: CanonicalBar): AuditOutcome | null {
    // Bar OHLC geometry is already enforced by CanonicalBarSchema.
    const key = `${env.channel}:${env.market}:${env.symbol}`;
    const prev = this.symbolState.get(key);
    if (prev && env.exchangeTs < prev.lastExchangeTs) {
      return this.reject(
        env.source,
        env.symbol,
        'TIMESTAMP_REGRESSION',
        `bar exchangeTs ${env.exchangeTs} < previous ${prev.lastExchangeTs}`,
      );
    }
    this.symbolState.set(key, {
      lastExchangeTs: env.exchangeTs,
      lastPriority: env.priority,
    });
    return null;
  }

  private reject(
    source: string,
    symbol: string,
    reasonCode: AuditRejection['reasonCode'],
    detail: string,
  ): AuditOutcome {
    const rejection: AuditRejection = {
      rejectedAt: Date.now(),
      gate: 'frontend_gate_2',
      source,
      symbol,
      reasonCode,
      detail,
    };
    this.quarantine.unshift(rejection);
    if (this.quarantine.length > MAX_QUARANTINE) {
      this.quarantine.length = MAX_QUARANTINE;
    }
    return { accepted: false, rejection };
  }

  getQuarantine(): readonly AuditRejection[] {
    return this.quarantine;
  }

  reset(): void {
    this.lastSeq = null;
    this.symbolState.clear();
    this.quarantine = [];
  }
}
