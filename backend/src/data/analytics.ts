import type { Db } from "../db/client";

export type AnalyticsPeriod = "this_month" | "last_30_days" | "all_time" | "custom_month";

export interface DailySeriesPoint {
  date: string;
  salesPaise: string;
  receivedPaise: string;
}

export interface BusinessAnalytics {
  businessId: string;
  period: AnalyticsPeriod;
  month: string | null;
  from: string | null;
  to: string;
  currency: "INR";
  totalOutstandingPaise: string;
  connectedCustomersCount: number;
  salesPaise: string;
  receivedPaise: string;
  dailySeries: DailySeriesPoint[];
}

export interface CustomerBusinessSummary {
  relationshipId: string;
  ledgerId: string;
  businessId: string;
  businessName: string;
  ownerAvatarUrl: string | null;
  status: "active" | "revoked";
  balancePaise: string;
  lastEventAt: string | null;
}

export interface CustomerSummary {
  totalDuePaise: string;
  currency: "INR";
  businesses: CustomerBusinessSummary[];
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function periodStart(period: AnalyticsPeriod, now: Date): Date | null {
  if (period === "all_time") return null;
  if (period === "last_30_days") {
    return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
  // this_month in Asia/Kolkata (+05:30)
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const istMonthStartUtcMs = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1, 0, 0, 0, 0);
  return new Date(istMonthStartUtcMs - IST_OFFSET_MS);
}

function monthRangeIst(monthStr: string): { from: Date; to: Date } {
  const [yStr, mStr] = monthStr.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const startUtcMs = Date.UTC(year, monthIdx, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS - 1;
  return { from: new Date(startUtcMs), to: new Date(endUtcMs) };
}

export async function getBusinessAnalytics(
  db: Db,
  businessId: string,
  period: AnalyticsPeriod,
  now: Date = new Date(),
  customMonth?: string,
): Promise<BusinessAnalytics> {
  let fromDate: Date | null;
  let toDate: Date;
  if (period === "custom_month" && customMonth) {
    const range = monthRangeIst(customMonth);
    fromDate = range.from;
    toDate = range.to;
  } else {
    fromDate = periodStart(period, now);
    toDate = now;
  }

  const summaryRows = await db<{ outstanding_paise: string; customer_count: string }[]>`
    SELECT
      COALESCE(SUM(l.balance_paise), 0)::text AS outstanding_paise,
      COUNT(DISTINCT r.id) FILTER (WHERE r.status = 'active')::text AS customer_count
    FROM relationships r
    JOIN ledgers l ON l.relationship_id = r.id
    WHERE r.business_id = ${businessId}
  `;

  const totalsRow = summaryRows[0] ?? { outstanding_paise: "0", customer_count: "0" };

  // Compute sales (purchase deltas net of reversals of purchases) and
  // received (payment collections net of reversals of payments) within period.
  const eventRows = await db<
    {
      day: string;
      sales_paise: string;
      received_paise: string;
    }[]
  >`
    SELECT
      to_char(e.recorded_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
      COALESCE(SUM(
        CASE
          WHEN e.kind = 'purchase' THEN e.signed_delta_paise
          WHEN e.kind = 'reversal' AND orig.kind = 'purchase' THEN e.signed_delta_paise
          ELSE 0
        END
      ), 0)::text AS sales_paise,
      COALESCE(SUM(
        CASE
          WHEN e.kind = 'payment' THEN -e.signed_delta_paise
          WHEN e.kind = 'reversal' AND orig.kind = 'payment' THEN -e.signed_delta_paise
          ELSE 0
        END
      ), 0)::text AS received_paise
    FROM ledger_events e
    JOIN ledgers l ON l.id = e.ledger_id
    JOIN relationships r ON r.id = l.relationship_id
    LEFT JOIN ledger_events orig ON orig.id = e.reverses_event_id
    WHERE r.business_id = ${businessId}
      AND (${fromDate}::timestamptz IS NULL OR e.recorded_at >= ${fromDate})
      AND e.recorded_at <= ${toDate}
    GROUP BY day
    ORDER BY day ASC
  `;

  let salesTotal = 0n;
  let receivedTotal = 0n;
  const dailySeries: DailySeriesPoint[] = eventRows.map((row) => {
    salesTotal += BigInt(row.sales_paise);
    receivedTotal += BigInt(row.received_paise);
    return {
      date: row.day,
      salesPaise: row.sales_paise,
      receivedPaise: row.received_paise,
    };
  });

  return {
    businessId,
    period,
    month: period === "custom_month" && customMonth ? customMonth : null,
    from: fromDate ? fromDate.toISOString() : null,
    to: toDate.toISOString(),
    currency: "INR",
    totalOutstandingPaise: totalsRow.outstanding_paise,
    connectedCustomersCount: Number(totalsRow.customer_count),
    salesPaise: salesTotal.toString(),
    receivedPaise: receivedTotal.toString(),
    dailySeries,
  };
}

export async function getCustomerSummary(
  db: Db,
  customerUserId: string,
): Promise<CustomerSummary> {
  const rows = await db<
    {
      relationship_id: string;
      ledger_id: string;
      business_id: string;
      business_name: string;
      owner_avatar_url: string | null;
      status: "active" | "revoked";
      balance_paise: string;
      last_event_at: Date | string | null;
    }[]
  >`
    SELECT
      r.id AS relationship_id,
      l.id AS ledger_id,
      b.id AS business_id,
      b.display_name AS business_name,
      ou.avatar_url AS owner_avatar_url,
      r.status,
      l.balance_paise::text AS balance_paise,
      (SELECT MAX(e.recorded_at) FROM ledger_events e WHERE e.ledger_id = l.id) AS last_event_at
    FROM relationships r
    JOIN ledgers l ON l.relationship_id = r.id
    JOIN businesses b ON b.id = r.business_id
    JOIN users ou ON ou.id = b.owner_user_id
    WHERE r.customer_user_id = ${customerUserId}
    ORDER BY r.created_at DESC
  `;

  let totalDue = 0n;
  const businesses: CustomerBusinessSummary[] = rows.map((row) => {
    totalDue += BigInt(row.balance_paise);
    return {
      relationshipId: row.relationship_id,
      ledgerId: row.ledger_id,
      businessId: row.business_id,
      businessName: row.business_name,
      ownerAvatarUrl: row.owner_avatar_url,
      status: row.status,
      balancePaise: row.balance_paise,
      lastEventAt: row.last_event_at
        ? row.last_event_at instanceof Date
          ? row.last_event_at.toISOString()
          : new Date(row.last_event_at).toISOString()
        : null,
    };
  });

  return {
    totalDuePaise: totalDue.toString(),
    currency: "INR",
    businesses,
  };
}
