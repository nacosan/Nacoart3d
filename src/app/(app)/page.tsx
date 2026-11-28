import type { Metadata } from "next";
import Link from "next/link";
import { CategoryBars } from "@/components/molecules/CategoryBars";
import { ColumnChart } from "@/components/organisms/charts/ColumnChart";
import { Meter } from "@/components/atoms/Meter";
import { SpendDonut } from "@/components/organisms/charts/SpendDonut";
import { LoadProblem } from "@/components/molecules/LoadProblem";
import { Logo } from "@/components/atoms/Logo";
import { PendingConfirmations } from "@/components/organisms/groups/PendingConfirmations";
import { ReceivedInvitations } from "@/components/organisms/groups/ReceivedInvitations";
import { ReceivedReminders } from "@/components/organisms/groups/ReceivedReminders";
import { QuickPay } from "@/components/organisms/subscriptions/QuickPay";
import { ButtonLink } from "@/components/atoms/Button";
import { PendingToggle } from "@/components/organisms/app/PendingToggle";
import { ActionPillLink } from "@/components/molecules/FloatingAction";
import { SegmentedLinks } from "@/components/molecules/SegmentedLinks";
import { Icon } from "@/components/atoms/Icon";
import { Money } from "@/components/atoms/Money";
import { Panel } from "@/components/molecules/Panel";
import { Pill } from "@/components/atoms/Pill";
import { ServiceMark } from "@/components/atoms/ServiceMark";
import { CATEGORIES } from "@/lib/catalog";
import {
  getGroupMembers,
  getMemberPayments,
  getMemberships,
  getPendingConfirmations,
  getReceivedInvitations,
  getReceivedReminders,
  type PendingConfirmation,
  type ReceivedInvitation,
  type ReceivedReminder,
} from "@/lib/data/groups";
import { firstName, getProfile } from "@/lib/data/profile";
import { requireSession } from "@/lib/data/session";
import { listSubscriptions } from "@/lib/data/subscriptions";
import { addDays, daysBetween, formatDay, formatMonthLong, formatMonthShort, parseISODate, type ISODate } from "@/lib/finance/dates";
import { formatMoney, formatPercent, monthlyEquivalent, percentOf, type Currency } from "@/lib/finance/money";
import {
  categoryTotals,
  effectivePayments,
  forecasts,
  isOneTime,
  isRunning,
  missingRenewals,
  priceOn,
  monthlyCost,
  titleOf,
  paidByMonth,
  totalsByCurrency,
  type Forecast,
  type PersonalSubscription,
} from "@/lib/subscriptions/personal";
import { installmentsFor, type MemberPaymentRow, type MembershipRow } from "@/lib/subscriptions/collections";
import { relativeDays, todayIn } from "@/lib/time";

export const metadata: Metadata = { title: "Resumen · ManagSub" };

const UPCOMING_DAYS = 30;

function greeting(timezone: string): string {
  let hour = 12;
  try {
    hour = Number(new Intl.DateTimeFormat("es-ES", { timeZone: timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  } catch {
    // Zona no válida: saludo neutro.
  }
  if (hour >= 6 && hour < 14) return "Buenos días";
  if (hour >= 14 && hour < 21) return "Buenas tardes";
  return "Buenas noches";
}

const INVITATION_NOTICES: Record<string, { tone: "success" | "error"; text: string }> = {
  rechazada: { tone: "success", text: "Invitación rechazada." },
  llena: { tone: "error", text: "Ese grupo ya está completo. Pide a quien te invitó que haga sitio." },
  error: { tone: "error", text: "No hemos podido responder a la invitación. Puede que haya caducado o la hayan anulado." },
  // Pagos confirmados o rechazados desde el Resumen (?pago=...).
  confirmado: { tone: "success", text: "Pago confirmado." },
  rechazado: { tone: "success", text: "Pago rechazado. Sigue pendiente." },
};

function Notices({
  invitations,
  notice,
  confirmations,
  reminders,
}: {
  invitations: ReceivedInvitation[];
  notice: string | undefined;
  confirmations: PendingConfirmation[];
  reminders: ReceivedReminder[];
}) {
  const message = notice ? INVITATION_NOTICES[notice] : undefined;
  return (
    <>
      {message ? (
        <p
          role="status"
          className={`mt-6 flex items-center gap-2 rounded-inner px-4 py-3 text-small ${
            message.tone === "success" ? "bg-positive-soft text-positive-ink" : "bg-negative-soft text-negative-ink"
          }`}
        >
          <Icon name={message.tone === "success" ? "check" : "alert"} /> {message.text}
        </p>
      ) : null}
      {reminders.length > 0 ? (
        <div className="mt-6">
          <ReceivedReminders items={reminders} />
        </div>
      ) : null}
      {confirmations.length > 0 ? (
        <div className="mt-6">
          <PendingConfirmations items={confirmations} from="resumen" showSubscription />
        </div>
      ) : null}
      {invitations.length > 0 ? (
        <div className="mt-6">
          <ReceivedInvitations invitations={invitations} />
        </div>
      ) : null}
    </>
  );
}

export default async function SummaryPage(props: PageProps<"/">) {
  const params = await props.searchParams;
  const notice =
    typeof params.invitacion === "string" ? params.invitacion : typeof params.pago === "string" ? params.pago : undefined;
  const session = await requireSession();
  const profile = await getProfile(session);
  const today = todayIn(profile.timezone);
  const [result, invitations, confirmations, reminders] = await Promise.all([
    listSubscriptions(session),
    getReceivedInvitations(session),
    getPendingConfirmations(session),
    getReceivedReminders(session),
  ]);
  const hello = `${greeting(profile.timezone)}, ${firstName(profile.displayName)}`;

  if (result.status !== "ok") {
    return (
      <>
        <div className="mb-5">
          <Logo size={28} />
        </div>
        <h1 className="text-title font-semibold">{hello}</h1>
        <Notices invitations={invitations} notice={notice} confirmations={confirmations} reminders={reminders} />
        <div className="mt-8">
          <LoadProblem status={result.status} retryHref="/" />
        </div>
      </>
    );
  }

  const subs = result.data;
  if (subs.length === 0) {
    return (
      <>
        <Welcome hello={hello} />
        <Notices invitations={invitations} notice={notice} confirmations={confirmations} reminders={reminders} />
      </>
    );
  }

  const upcoming = subs
    .flatMap((sub) => forecasts(sub, today, addDays(today, UPCOMING_DAYS)))
    .filter((row) => !row.paid)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name, "es")));
  const missing = subs.flatMap((sub) => missingRenewals(sub, today)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const groups = await sharedGroups(session, subs);
  const statsView = params.vista === "estadisticas";
  const pending = [
    ...missing.map((row) => ({ ...row, person: null as string | null, href: `/suscripciones/${row.subscriptionId}?renovacion=${row.date}&abrir=pago` })),
    ...peoplePending(groups, today),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const headerActions = (
    <>
      <ActionPillLink href="/suscripciones/nueva" label="Suscripción" ariaLabel="Añadir suscripción" icon="plus" primary className="shrink-0 whitespace-nowrap" />
      <ActionPillLink href="/suscripciones" label="Mis suscripciones" icon="list" className="shrink-0 whitespace-nowrap" />
    </>
  );

  return (
    <>
      <header>
        <div className="mb-5">
          <Logo size={28} />
        </div>
        <h1 className="text-title font-semibold">{hello}</h1>
        <p className="mt-1 max-w-[60ch] text-body text-muted">{headline(upcoming, today)}</p>
        {pending.length > 0 ? (
          <PendingToggle
            actions={headerActions}
            label={pending.length === 1 ? "1 pago por anotar" : `${pending.length} pagos por anotar`}
            list={
              <ul className="flex flex-col gap-1 rounded-card bg-surface p-3">
                {pending.map((row) => (
                  <li key={row.href}>
                    <Link
                      href={row.href}
                      className="flex items-center gap-3 rounded-inner px-2 py-2 hover:bg-raised"
                    >
                      <ServiceMark name={row.serviceName} category={row.categoryId} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-small font-semibold">{row.name}</span>
                        <span className="block text-[0.8125rem] text-muted">
                          {row.person ? `${row.person} · ` : ""}
                          {formatDay(row.date, true)}
                        </span>
                      </span>
                      <Money cents={row.amount} currency={row.currency} className="text-small font-semibold" />
                      <Icon name="chevron" className="text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            }
          />
        ) : (
          <nav aria-label="Acciones" className="mt-5 flex gap-2 overflow-x-auto">
            {headerActions}
          </nav>
        )}
        <div className="mt-5">
          <SegmentedLinks
            label="Vista"
            options={[
              { href: "/", label: "Resumen", current: !statsView },
              { href: "/?vista=estadisticas", label: "Estadísticas", current: statsView },
            ]}
          />
        </div>
      </header>
      <Notices invitations={invitations} notice={notice} confirmations={confirmations} reminders={reminders} />

      <QuickPay
        options={subs
          .filter((sub) => isRunning(sub))
          .map((sub) => ({
            id: sub.id,
            title: titleOf(sub),
            serviceName: sub.name,
            categoryId: sub.categoryId,
            // Miembro de un grupo: declara su pago; el resto, anota el suyo.
            href: `/suscripciones/${sub.id}?abrir=${sub.role === "member" ? "cobros" : "pago"}`,
          }))}
      />

      <div className="mt-8 flex flex-col gap-6">
        {statsView ? (
          <Stats subs={subs} groups={groups} today={today} currency={profile.currency} />
        ) : (
          <>
            <HeroCard subs={subs} today={today} currency={profile.currency} budget={profile.monthlyBudgetCents} />
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <UpcomingCard rows={upcoming} today={today} />
              <MissingCard rows={missing} />
            </div>
          </>
        )}
      </div>
    </>
  );
}

interface SharedGroup {
  sub: PersonalSubscription;
  names: Map<string, string>;
  memberships: MembershipRow[];
  /** Si eres propietario, los de todos; si eres miembro, solo los tuyos (RLS). */
  payments: MemberPaymentRow[];
}

/** Grupos de tus planes compartidos (propietario o miembro): personas, altas y pagos. */
async function sharedGroups(session: Awaited<ReturnType<typeof requireSession>>, subs: PersonalSubscription[]): Promise<SharedGroup[]> {
  const shared = subs.filter((sub) => sub.mode === "shared");
  const rows = await Promise.all(
    shared.map(async (sub) => {
      const [members, memberships, payments] = await Promise.all([
        getGroupMembers(session, sub.id),
        getMemberships(session, sub.id),
        getMemberPayments(session, sub.id),
      ]);
      if (payments.status !== "ok") return null;
      return {
        sub,
        names: new Map(members.map((member) => [member.memberId, member.displayName])),
        memberships,
        payments: payments.data,
      };
    }),
  );
  return rows.filter((row) => row !== null);
}

/** Pagos de personas sin anotar: plazos ya renovados que esa persona no ha pagado del todo. */
function peoplePending(groups: SharedGroup[], today: ISODate) {
  return groups
    .filter(({ sub }) => sub.role === "leader")
    .flatMap(({ sub, names, memberships, payments }) =>
      memberships
        .filter((row) => row.role === "member" && names.has(row.id))
        .flatMap((row) =>
          installmentsFor(sub, memberships, row, payments, today)
            .filter((item) => item.date <= today && ["pending", "overdue", "partial"].includes(item.status))
            .map((item) => ({
              subscriptionId: sub.id,
              name: titleOf(sub),
              serviceName: sub.name,
              categoryId: sub.categoryId,
              currency: sub.currency,
              date: item.date,
              amount: item.due - item.confirmed,
              person: names.get(row.id) ?? null,
              href: `/suscripciones/${sub.id}?renovacion=${item.date}&miembro=${row.id}&tipo=persona&abrir=pago`,
            })),
        ),
    );
}

function headline(upcoming: Forecast[], today: ISODate): string {
  const next = upcoming[0];
  const parts: string[] = [];
  if (next) {
    parts.push(`Tu próxima renovación es ${next.name}, ${relativeDays(daysBetween(today, next.date))}.`);
  } else {
    parts.push(`No tienes renovaciones en los próximos ${UPCOMING_DAYS} días.`);
  }
  return parts.join(" ");
}

function Welcome({ hello }: { hello: string }) {
  return (
    <>
      <div className="mb-5">
          <Logo size={28} />
        </div>
        <h1 className="text-title font-semibold">{hello}</h1>
      <section className="mt-8 flex flex-col items-start gap-5 rounded-card bg-surface p-7 sm:p-10" aria-labelledby="bienvenida">
        <span aria-hidden="true" className="inline-flex size-14 items-center justify-center rounded-[18px] bg-accent-soft text-accent-ink">
          <Icon name="wallet" size="lg" />
        </span>
        <div>
          <h2 id="bienvenida" className="text-section font-semibold">
            Empieza por tu primera suscripción
          </h2>
          <p className="mt-2 max-w-[55ch] text-body text-muted">
            Apunta lo que pagas y cada cuánto. Te diremos cuánto te cuesta al mes, cuándo renueva cada una y qué pagos
            te falta anotar.
          </p>
        </div>
        <ButtonLink href="/suscripciones/nueva" variant="primary" icon="plus">
          Añadir suscripción
        </ButtonLink>
      </section>
    </>
  );
}

function HeroCard({
  subs,
  today,
  currency,
  budget,
}: {
  subs: PersonalSubscription[];
  today: ISODate;
  currency: Currency;
  budget: number | null;
}) {
  const [main, ...others] = totalsByCurrency(subs, today, currency);
  const inactive = subs.length - subs.filter((sub) => sub.status === "active" || sub.status === "trial").length;
  const share = budget ? percentOf(main.monthly, budget) : null;

  return (
    <section aria-labelledby="gasto" className="rounded-card bg-surface p-6 sm:p-9">
      <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h2 id="gasto" className="text-body text-muted">
            Gasto mensual estimado
          </h2>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <Money cents={main.monthly} currency={main.currency} className="text-hero font-bold tracking-tight" />
            <span className="text-body text-muted">al mes</span>
          </p>
          <p className="mt-1 text-small text-muted">
            Unos <Money cents={main.annual} currency={main.currency} className="font-semibold text-ink" /> al año ·{" "}
            {main.count === 1 ? "1 activa" : `${main.count} activas`}
            {inactive > 0 ? ` · ${inactive} pausada${inactive === 1 ? "" : "s"} o cancelada${inactive === 1 ? "" : "s"} no cuentan` : ""}
          </p>
          {others.map((row) => (
            <p key={row.currency} className="mt-1 text-small text-muted">
              Además, <Money cents={row.monthly} currency={row.currency} className="font-semibold text-ink" /> al mes en{" "}
              {row.currency} ({row.count === 1 ? "1 suscripción" : `${row.count} suscripciones`}).
            </p>
          ))}
        </div>
        <div className="w-full md:w-72 md:flex-none">
          <SpendDonut
            currency={main.currency}
            items={subs
              .filter((sub) => isRunning(sub) && sub.currency === main.currency)
              .map((sub) => ({ id: sub.id, name: titleOf(sub), categoryId: sub.categoryId, amount: monthlyCost(sub, today) }))}
          />
        </div>
      </div>

      {budget ? (
        <div className="mt-7 rounded-inner bg-raised p-4 sm:p-5">
          <Meter
            ratio={main.monthly / budget}
            tone={main.monthly > budget ? "negative" : "accent"}
            height={10}
            label={`${formatPercent(share)} de tu presupuesto mensual`}
          />
          <p className="mt-2.5 text-small text-muted">
            {main.monthly <= budget ? (
              <>
                Quedan <Money cents={budget - main.monthly} currency={currency} className="font-semibold text-ink" /> de{" "}
                <Money cents={budget} currency={currency} />
              </>
            ) : (
              <>
                <Money cents={main.monthly - budget} currency={currency} className="font-semibold text-negative-ink" /> por encima de{" "}
                <Money cents={budget} currency={currency} />
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="mt-6">
          <ButtonLink href="/ajustes" icon="wallet">
            Fijar presupuesto
          </ButtonLink>
        </div>
      )}
    </section>
  );
}

function DateBadge({ date }: { date: ISODate }) {
  const { day } = parseISODate(date);
  return (
    <span className="flex w-12 flex-none flex-col items-center rounded-[14px] bg-raised py-1.5 leading-tight">
      <span className="text-body font-semibold tabular-nums">{day}</span>
      <span className="text-[0.75rem] text-muted">{formatMonthShort(date).split(" ")[0]}</span>
    </span>
  );
}

function UpcomingCard({ rows, today }: { rows: Forecast[]; today: ISODate }) {
  const shown = rows.slice(0, 4);
  return (
    <Panel title="Lo próximo" titleId="proximo" aside={`Próximos ${UPCOMING_DAYS} días`}>
      {shown.length === 0 ? (
        <p className="rounded-inner bg-raised p-4 text-small text-muted">Sin renovaciones próximas.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {shown.map((row) => (
            <li key={`${row.subscriptionId}-${row.date}`}>
              <Link
                href={`/suscripciones/${row.subscriptionId}`}
                className="-mx-2 flex items-center gap-3 rounded-inner px-2 py-2 hover:bg-raised"
              >
                <DateBadge date={row.date} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-semibold">{row.name}</span>
                  <span className="block text-[0.8125rem] text-muted">Renueva {relativeDays(daysBetween(today, row.date))}</span>
                </span>
                <Money cents={row.amount} currency={row.currency} className="text-small font-semibold" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows.length > shown.length ? (
        <p className="mt-3 text-small text-muted">
          Y {rows.length - shown.length} más.{" "}
          <Link href="/suscripciones" className="font-medium text-accent-ink hover:underline">
            Ver todas
          </Link>
        </p>
      ) : null}
    </Panel>
  );
}

function MissingCard({ rows }: { rows: Forecast[] }) {
  if (rows.length === 0) {
    return (
      <Panel title="Pagos por anotar" titleId="por-anotar">
        <p className="flex items-center gap-3 rounded-inner bg-positive-soft p-4 text-small text-positive-ink">
          <Icon name="check" size="lg" />
          Todo anotado.
        </p>
      </Panel>
    );
  }
  const shown = rows.slice(0, 3);
  return (
    <Panel title="Pagos por anotar" titleId="por-anotar" aside={<Pill tone="warning" icon="info">{rows.length}</Pill>}>
      <ul className="flex flex-col gap-1">
        {shown.map((row) => (
          <li key={`${row.subscriptionId}-${row.date}`}>
            <Link
              href={`/suscripciones/${row.subscriptionId}?renovacion=${row.date}#registrar-pago`}
              className="-mx-2 flex items-center gap-3 rounded-inner px-2 py-2 hover:bg-raised"
            >
              <ServiceMark name={row.serviceName} category={row.categoryId} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-small font-semibold">{row.name}</span>
                <span className="block text-[0.8125rem] text-muted">Renovó el {formatDay(row.date, true)}</span>
              </span>
              <span className="text-small font-semibold text-accent-ink">Anotar</span>
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? <p className="mt-3 text-small text-muted">Y {rows.length - shown.length} más.</p> : null}
    </Panel>
  );
}

interface Figure {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
}

function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((figure) => (
        <div key={figure.label} className="rounded-inner bg-raised p-4">
          <dt className="text-[0.8125rem] text-muted">{figure.label}</dt>
          <dd className="mt-1 text-section font-semibold tabular-nums">{figure.value}</dd>
          {figure.note ? <dd className="text-[0.8125rem] text-muted">{figure.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** Compartida: plan de un grupo o plan de otra persona del que pagas una parte. */
function isShared(sub: PersonalSubscription): boolean {
  return sub.mode === "shared" || sub.participation === "member";
}

/** Eres quien paga el plan compartido y cobra a los demás. */
function isPlanOwner(sub: PersonalSubscription): boolean {
  return sub.mode === "shared" && sub.role === "leader";
}

/** Lo que los demás te pagan al mes con el reparto de hoy. */
function othersMonthly(sub: PersonalSubscription, today: ISODate): number {
  if (!isPlanOwner(sub) || !isRunning(sub)) return 0;
  return monthlyEquivalent(priceOn(sub.prices, today), sub.billingPeriod) - monthlyCost(sub, today);
}

function Stats({
  subs,
  groups,
  today,
  currency,
}: {
  subs: PersonalSubscription[];
  groups: SharedGroup[];
  today: ISODate;
  currency: Currency;
}) {
  const inCurrency = subs.filter((sub) => sub.currency === currency);
  const totals = totalsByCurrency(subs, today, currency)[0];
  const running = inCurrency.filter((sub) => isRunning(sub) && !isOneTime(sub));
  const shared = running.filter(isShared);
  const owned = shared.filter(isPlanOwner);
  const isOwner = owned.length > 0;
  const expectedMonthly = owned.reduce((sum, sub) => sum + othersMonthly(sub, today), 0);

  const categories = categoryTotals(subs, today, currency);
  const categoryTotal = categories.reduce((sum, row) => sum + row.amount, 0);
  const months = paidByMonth(subs, today, currency);
  const current = months[months.length - 1];
  const firstMonth = months[0].start;
  const counts = (status: MemberPaymentRow["status"]) => status === "confirmed" || status === "declared";

  // Lo que has pagado tú: tus pagos anotados (no anulados) y, en grupos de otros, tu parte.
  const paid = [
    ...inCurrency.flatMap((sub) =>
      effectivePayments(sub.entries)
        .filter((entry) => entry.occurredOn >= firstMonth && entry.occurredOn <= today)
        .map((entry) => ({ id: entry.id, sub, date: entry.occurredOn, amount: entry.amountCents, periods: entry.periods ?? 1, person: null as string | null })),
    ),
    ...groups
      .filter(({ sub }) => sub.currency === currency && sub.role === "member")
      .flatMap(({ sub, payments }) =>
        payments
          .filter((payment) => counts(payment.status) && payment.paidOn >= firstMonth && payment.paidOn <= today)
          .map((payment) => ({ id: payment.id, sub, date: payment.paidOn, amount: payment.amountCents, periods: payment.periods, person: null as string | null })),
      ),
  ];
  // Lo que te han pagado los demás (cobros confirmados), por el mes en que lo pagaron.
  const received = groups
    .filter(({ sub }) => sub.currency === currency && sub.role === "leader")
    .flatMap(({ sub, names, payments }) =>
      payments
        .filter((payment) => payment.status === "confirmed" && payment.paidOn >= firstMonth && payment.paidOn <= today)
        .map((payment) => ({
          id: payment.id,
          sub,
          date: payment.paidOn,
          amount: payment.amountCents,
          periods: payment.periods,
          person: (names.get(payment.memberId) ?? "Participante anterior") as string | null,
        })),
    );
  const sumByMonth = (rows: { date: ISODate; amount: number }[]) =>
    months.map((month) => ({
      ...month,
      amount: rows.filter((row) => row.date.slice(0, 7) === month.month).reduce((sum, row) => sum + row.amount, 0),
    }));
  const paidMonths = sumByMonth(paid);
  const receivedMonths = sumByMonth(received);
  const paidTotal = paid.reduce((sum, row) => sum + row.amount, 0);
  const receivedTotal = received.reduce((sum, row) => sum + row.amount, 0);
  const net = paidTotal - receivedTotal;

  const timeline = [...paid, ...received].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const recent = timeline.slice(0, 6);
  const older = timeline.slice(6, 40);

  const spending: Figure[] = [
    { label: "Al mes", value: <Money cents={totals.monthly} currency={currency} />, note: shared.length > 0 ? "Con tu parte de las compartidas" : undefined },
    { label: "Al año", value: <Money cents={totals.annual} currency={currency} /> },
    { label: "Suscripciones", value: String(running.length) },
    {
      label: "Compartidas",
      value: String(shared.length),
      note: isOwner ? `${owned.length} como propietario` : undefined,
    },
  ];

  const payments: Figure[] = isOwner
    ? [
        { label: "Has pagado", value: <Money cents={paidTotal} currency={currency} /> },
        { label: "Te han pagado", value: <Money cents={receivedTotal} currency={currency} className="text-positive-ink" /> },
        { label: "Gasto real", value: <Money cents={net} currency={currency} />, note: "Pagado − recibido" },
        {
          label: "Te pagan al mes",
          value: <Money cents={expectedMonthly} currency={currency} className="text-positive-ink" />,
          note: "Según el reparto actual",
        },
      ]
    : [
        { label: "Has pagado", value: <Money cents={paidTotal} currency={currency} /> },
        { label: "Media mensual", value: <Money cents={Math.round(paidTotal / months.length)} currency={currency} /> },
        { label: "Pagos", value: String(paid.length) },
      ];

  const columnsOf = (rows: { month: string; start: ISODate; amount: number }[]) =>
    rows.map((month) => ({
      key: month.month,
      label: formatMonthShort(month.start).split(" ")[0],
      longLabel: formatMonthLong(month.start),
      value: month.amount,
      highlight: month.month === current.month,
    }));

  const historyRow = (row: (typeof timeline)[number]) => (
    <li key={row.id}>
      <Link href={`/suscripciones/${row.sub.id}`} className="-mx-2 flex items-center gap-3 rounded-inner px-2 py-2 hover:bg-raised">
        <ServiceMark name={row.sub.name} category={row.sub.categoryId} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-semibold">{titleOf(row.sub)}</span>
          <span className="block text-[0.8125rem] text-muted">
            {row.person ? `${row.person} · ` : ""}
            {formatDay(row.date, true)}
            {row.periods > 1 ? ` · ${row.periods} meses` : ""}
          </span>
        </span>
        {row.person ? (
          <span className="text-small font-semibold text-positive-ink">
            +<Money cents={row.amount} currency={currency} />
          </span>
        ) : (
          <Money cents={row.amount} currency={currency} className="text-small font-semibold" />
        )}
      </Link>
    </li>
  );

  return (
    <section aria-labelledby="estadisticas" className="rounded-card bg-surface p-6 sm:p-9">
      <h2 id="estadisticas" className="flex items-center gap-2 text-section font-semibold">
        <Icon name="chart" className="text-accent-ink" /> Estadísticas
      </h2>

      <section aria-labelledby="tu-gasto" className="mt-5">
        <h3 id="tu-gasto" className="mb-3 text-body font-semibold">
          Tu gasto
        </h3>
        <Figures items={spending} />
      </section>

      <section aria-labelledby="lo-pagado" className="mt-8">
        <h3 id="lo-pagado" className="mb-3 flex items-baseline justify-between gap-3 text-body font-semibold">
          Lo que has pagado
          <span className="text-small font-normal text-muted">Últimos 12 meses</span>
        </h3>
        <Figures items={payments} />
      </section>

      <div className={`mt-8 grid gap-10 ${isOwner ? "lg:grid-cols-2" : ""}`}>
        <section aria-labelledby="pagado-mensual">
          <h3 id="pagado-mensual" className="mb-4 text-body font-semibold">
            Has pagado por mes
          </h3>
          <ColumnChart
            currency={currency}
            caption={`${formatMonthLong(current.start)}: ${formatMoney(paidMonths[paidMonths.length - 1].amount, currency)}`}
            columns={columnsOf(paidMonths)}
          />
        </section>
        {isOwner ? (
          <section aria-labelledby="recibido-mensual">
            <h3 id="recibido-mensual" className="mb-4 text-body font-semibold">
              Te han pagado por mes
            </h3>
            <ColumnChart
              currency={currency}
              tone="positive"
              caption={`${formatMonthLong(current.start)}: ${formatMoney(receivedMonths[receivedMonths.length - 1].amount, currency)}`}
              columns={columnsOf(receivedMonths)}
            />
          </section>
        ) : null}
      </div>

      {shared.length > 0 ? (
        <section aria-labelledby="compartidas" className="mt-8 border-t border-rule pt-8">
          <h3 id="compartidas" className="mb-3 text-body font-semibold">
            Compartidas
          </h3>
          <ul className="flex flex-col gap-1">
            {shared.map((sub) => {
              const owner = isPlanOwner(sub);
              return (
                <li key={sub.id}>
                  <Link href={`/suscripciones/${sub.id}`} className="-mx-2 flex items-center gap-3 rounded-inner px-2 py-2 hover:bg-raised">
                    <ServiceMark name={sub.name} category={sub.categoryId} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-small font-semibold">{titleOf(sub)}</span>
                        {owner ? (
                          <Pill tone="accent" icon="crown">
                            Propietario
                          </Pill>
                        ) : null}
                      </span>
                      <span className="block text-[0.8125rem] text-muted">
                        Tu parte: <Money cents={monthlyCost(sub, today)} currency={currency} /> al mes
                      </span>
                    </span>
                    {owner ? (
                      <span className="text-right text-small">
                        <span className="block font-semibold text-positive-ink">
                          +<Money cents={othersMonthly(sub, today)} currency={currency} />
                        </span>
                        <span className="block text-[0.8125rem] text-muted">te pagan al mes</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className="mt-8 grid gap-10 border-t border-rule pt-8 lg:grid-cols-2">
        <section aria-labelledby="historial-pagos">
          <h3 id="historial-pagos" className="mb-3 text-body font-semibold">
            Historial
          </h3>
          {timeline.length === 0 ? (
            <p className="rounded-inner bg-raised p-4 text-small text-muted">Sin pagos anotados.</p>
          ) : (
            <>
              <ul className="flex flex-col gap-1">{recent.map(historyRow)}</ul>
              {older.length > 0 ? (
                <details className="group mt-2">
                  <summary className="flex cursor-pointer list-none items-center gap-1 rounded-full text-small font-medium text-accent-ink [&::-webkit-details-marker]:hidden">
                    Ver {older.length} más
                    <Icon name="chevronDown" className="transition-transform duration-150 group-open:rotate-180" />
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1">{older.map(historyRow)}</ul>
                </details>
              ) : null}
            </>
          )}
        </section>
        <section aria-labelledby="categorias">
          <h3 id="categorias" className="mb-3 text-body font-semibold">
            Por categoría
          </h3>
          {categories.length === 0 ? (
            <p className="rounded-inner bg-raised p-4 text-small text-muted">Sin suscripciones activas.</p>
          ) : (
            <CategoryBars
              label="Coste mensual por categoría"
              currency={currency}
              rows={categories.map((row) => ({
                category: row.categoryId,
                name: CATEGORIES[row.categoryId].name,
                amount: row.amount,
                share: percentOf(row.amount, categoryTotal),
              }))}
            />
          )}
        </section>
      </div>
    </section>
  );
}
