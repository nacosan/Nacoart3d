-- Fase 3g: suscripciones de pago único.
--
-- billing_period admite 'once': se paga una sola vez, en renewal_anchor, y no
-- se renueva. Solo en suscripciones personales: un grupo reparte renovaciones,
-- así que no se puede compartir (ni al crearla ni después con share_subscription).
-- No cambia ninguna política RLS.

alter table public.subscriptions
  drop constraint subscriptions_billing_period_check;

alter table public.subscriptions
  add constraint subscriptions_billing_period_check
  check (billing_period in ('monthly', 'yearly', 'once'));

alter table public.subscriptions
  add constraint subscriptions_once_not_shared
  check (billing_period <> 'once' or mode = 'personal');
