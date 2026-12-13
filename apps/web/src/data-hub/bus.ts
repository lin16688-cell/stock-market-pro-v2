import { FrontendIngressAuditor } from './auditor';
import { AuditRejection, CanonicalEnvelope, ChannelType } from './schemas';

export type ChannelListener = (envelope: CanonicalEnvelope) => void;
export type GapListener = (gap: { expected: number; received: number }) => void;
export type RejectionListener = (rejection: AuditRejection) => void;

/**
 * The ONLY data channel downstream UI widgets, stores, and chart layers connect to.
 * Guarantees 100% audited, normalized envelopes.
 */
export class CanonicalDataBus {
  private readonly auditor = new FrontendIngressAuditor();
  private readonly channelListeners = new Map<string, Set<ChannelListener>>();
  private readonly gapListeners = new Set<GapListener>();
  private readonly rejectionListeners = new Set<RejectionListener>();

  ingestRaw(raw: unknown): boolean {
    const outcome = this.auditor.auditEnvelope(raw);
    if (!outcome.accepted || !outcome.envelope) {
      if (outcome.rejection) {
        this.rejectionListeners.forEach((fn) => fn(outcome.rejection!));
      }
      return false;
    }

    if (outcome.seqGap) {
      this.gapListeners.forEach((fn) => fn(outcome.seqGap!));
    }

    const env = outcome.envelope;
    this.emit(`${env.channel}:${env.symbol}`, env);
    this.emit(`${env.channel}:*`, env);
    return true;
  }

  subscribe(channel: ChannelType, symbol: string, listener: ChannelListener): () => void {
    const key = `${channel}:${symbol}`;
    let set = this.channelListeners.get(key);
    if (!set) {
      set = new Set();
      this.channelListeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.channelListeners.delete(key);
      }
    };
  }

  onSequenceGap(listener: GapListener): () => void {
    this.gapListeners.add(listener);
    return () => this.gapListeners.delete(listener);
  }

  onRejection(listener: RejectionListener): () => void {
    this.rejectionListeners.add(listener);
    return () => this.rejectionListeners.delete(listener);
  }

  getQuarantine(): readonly AuditRejection[] {
    return this.auditor.getQuarantine();
  }

  clearQuarantine(): void {
    this.auditor.reset();
  }

  private emit(key: string, env: CanonicalEnvelope): void {
    this.channelListeners.get(key)?.forEach((fn) => fn(env));
  }
}

export const canonicalDataBus = new CanonicalDataBus();
