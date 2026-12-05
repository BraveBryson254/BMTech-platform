import { NextResponse, type NextRequest } from "next/server";
import { exportReport, REPORTS, type ReportKey } from "@/server/admin/analytics";
import { getViewer } from "@/server/auth/session";
import { AccessDenied } from "@/server/errors";

/** CSV downloads for finance. Permission is checked inside exportReport; nothing is cached. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  if (!(report in REPORTS)) return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  const sp = request.nextUrl.searchParams;
  const to = sp.get("to") ? new Date(`${sp.get("to")}T23:59:59.999+03:00`) : new Date();
  const from = sp.get("from") ? new Date(`${sp.get("from")}T00:00:00+03:00`) : new Date(to.getTime() - 90 * 864e5);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return NextResponse.json({ error: "Bad date range" }, { status: 400 });
  if (!(await getViewer())) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  try {
    const csv = await exportReport(report as ReportKey, from, to);
    return new NextResponse(csv, { headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="bmtech-${report}-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    } });
  } catch (err) {
    if (err instanceof AccessDenied) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw err;
  }
}
