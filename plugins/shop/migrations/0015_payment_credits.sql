-- Payment credits (Cleishop 1.30): codes of an add-on (e.g. gift cards) that pay
-- part or all of an order. They are not discounts: the order's taxes and total
-- stay as they are, the credits pay part of it and the gateway takes the rest.
ALTER TABLE carts ADD COLUMN credit_codes jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN credits jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN credits_total numeric(14,2) NOT NULL DEFAULT 0;
