-- Store 1.10.0: licenses billed outside the store (e.g. by the hosting
-- provider, with the domain and the hosting): nobody pays them here, the
-- reminders tell who has to invoice whom.

-- Who invoices the customer (e.g. «DNS Bazaar»); NULL: sold by the store.
ALTER TABLE licenses ADD COLUMN billed_by text;
-- The customer it is invoiced to (name or site), for the invoice.
ALTER TABLE licenses ADD COLUMN client text;
CREATE INDEX licenses_billed_idx ON licenses (site_id, updates_until) WHERE billed_by IS NOT NULL;
