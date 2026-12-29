BEGIN;
-- Resolved attempts are historical identities. A later webhook may discover one
-- after an explicit replacement; permit its normal bank cancellation as well.
DROP INDEX finance_active_charge;
CREATE UNIQUE INDEX finance_active_charge ON finance_charges(sale_id,installment)
 WHERE status<>'cancelled' AND manual_resolution IS NULL;
COMMIT;
