-- Payouts (Cleishop 1.33, like WooPayments' Deposits): what the provider took to
-- the bank, with its state, the bank account and the reference on the bank
-- statement. Stripe only: PayPal does not tie payments to its transfers.
CREATE TABLE payouts (
  site_id uuid NOT NULL,
  ref text NOT NULL,
  method text NOT NULL,
  arrival_at timestamptz NOT NULL,
  amount numeric(14, 2) NOT NULL,
  currency text NOT NULL,
  -- paid, in_transit, pending, failed, canceled
  status text NOT NULL DEFAULT '',
  -- The account as the provider shows it, e.g. "Bank name •••• 3908".
  bank text NOT NULL DEFAULT '',
  -- What the bank statement shows, when the provider says.
  reference text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, ref)
);
SELECT cleitext_enable_tenant_rls('payouts');
CREATE INDEX payouts_arrival ON payouts (site_id, arrival_at DESC);
