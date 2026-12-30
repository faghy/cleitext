-- Payment transactions (Cleishop 1.32, like WooPayments' list): one row per
-- payment, refund or dispute, with the provider's fee, the net and the payout
-- that took the money to the bank. Rows of payments and refunds follow the
-- orders and the refunds tables; fees, nets and payouts are read from Stripe
-- and PayPal afterwards (`checked_at`), and stay NULL when they are not known
-- (orders imported from another shop, a provider that does not say): never 0.
CREATE TABLE transactions (
  site_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  -- charge | refund | dispute
  kind text NOT NULL,
  -- What it comes from: the order's id (charge), the refund's id, the provider's dispute id.
  source_ref text NOT NULL,
  order_id uuid,
  method text NOT NULL DEFAULT '',
  -- The provider's id: PaymentIntent or capture, refund, dispute.
  provider_ref text NOT NULL DEFAULT '',
  -- Stripe's balance transaction, to find its payout.
  balance_ref text,
  occurred_at timestamptz NOT NULL,
  -- Signed: what came in (charge) or went out (refund, dispute).
  amount numeric(14, 2) NOT NULL,
  currency text NOT NULL,
  fee numeric(14, 2),
  net numeric(14, 2),
  -- The currency of fee and net: the provider's balance may differ from the order's.
  settle_currency text,
  payout_ref text,
  payout_at timestamptz,
  -- A dispute's state as the provider says (needs_response, won, lost…).
  status text NOT NULL DEFAULT '',
  -- From another shop: no provider data, shown as unknown.
  imported boolean NOT NULL DEFAULT false,
  checked_at timestamptz,
  tries integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, id),
  UNIQUE (site_id, kind, source_ref)
);
SELECT cleitext_enable_tenant_rls('transactions');
CREATE INDEX transactions_occurred ON transactions (site_id, occurred_at DESC);
CREATE INDEX transactions_order ON transactions (site_id, order_id);
CREATE INDEX transactions_unchecked ON transactions (site_id, checked_at) WHERE checked_at IS NULL;
