import { z } from 'zod';

export const MarketTypeSchema = z.enum(['tse', 'otc', 'idx', 'fut', 'global']);

export const DataSourceSchema = z.enum([
  'xq_dde',
  'twse_mis',
  'twse_official',
  'tpex_official',
  'taifex_official',
  'cnyes',
  'yahoo',
  'finmind',
  'mops',
  'static_snapshot',
]);

export const ChannelTypeSchema = z.enum([
  'quote',
  'tick',
  'bar',
  'market_status',
  'settings_sync',
]);

const finitePositive = z.number().finite().positive();
const finiteNonNeg = z.number().finite().nonnegative();

export const CanonicalQuoteSchema = z
  .object({
    symbol: z.string().min(1).max(32),
    market: MarketTypeSchema,
    price: finitePositive,
    open: finitePositive.nullable().optional(),
    high: finitePositive.nullable().optional(),
    low: finitePositive.nullable().optional(),
    prevClose: finitePositive.nullable().optional(),
    volume: finiteNonNeg.default(0),
    amount: finiteNonNeg.nullable().optional(),
    bidPrice: finitePositive.nullable().optional(),
    askPrice: finitePositive.nullable().optional(),
    limitState: z.enum(['up', 'down', 'none']).default('none'),
    tradeDate: z.string().nullable().optional(),
  })
  .refine(
    (q) => q.high == null || q.low == null || q.high >= q.low,
    { message: 'Quote high must be >= low' },
  );

export const CanonicalBarSchema = z
  .object({
    symbol: z.string().min(1).max(32),
    market: MarketTypeSchema,
    timeframe: z.string().min(1).max(8),
    ts: z.number().int().positive(),
    tradeDate: z.string().min(8).max(16),
    open: finitePositive,
    high: finitePositive,
    low: finitePositive,
    close: finitePositive,
    volume: finiteNonNeg.default(0),
    amount: finiteNonNeg.nullable().optional(),
    adjOpen: finitePositive.nullable().optional(),
    adjHigh: finitePositive.nullable().optional(),
    adjLow: finitePositive.nullable().optional(),
    adjClose: finitePositive.nullable().optional(),
  })
  .refine((b) => b.high >= Math.max(b.open, b.close), {
    message: 'Bar high must be >= max(open, close)',
  })
  .refine((b) => b.low <= Math.min(b.open, b.close), {
    message: 'Bar low must be <= min(open, close)',
  });

export const CanonicalEnvelopeSchema = z.object({
  seq: z.number().int().nonnegative(),
  channel: ChannelTypeSchema,
  symbol: z.string().min(1).max(32),
  market: MarketTypeSchema,
  source: DataSourceSchema,
  priority: z.number().int().min(1).max(9),
  exchangeTs: z.number().int().positive(),
  ingestTs: z.number().int().positive(),
  payload: z.record(z.unknown()),
});

export type CanonicalQuote = z.infer<typeof CanonicalQuoteSchema>;
export type CanonicalBar = z.infer<typeof CanonicalBarSchema>;
export type CanonicalEnvelope = z.infer<typeof CanonicalEnvelopeSchema>;
export type ChannelType = z.infer<typeof ChannelTypeSchema>;

export interface AuditRejection {
  rejectedAt: number;
  gate: 'frontend_gate_2';
  source: string;
  symbol: string;
  reasonCode:
    | 'SCHEMA_INVALID'
    | 'PAYLOAD_INVALID'
    | 'PRICE_SPIKE_ANOMALY'
    | 'TIMESTAMP_REGRESSION'
    | 'LOWER_PRIORITY_STALE';
  detail: string;
}
