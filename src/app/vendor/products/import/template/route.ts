import { IMPORT_COLUMNS } from "@/server/vendors/import";

/** Header-only CSV template; opens in Excel or Google Sheets. */
export function GET() {
  return new Response(`${IMPORT_COLUMNS.join(",")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="bmtech-products-template.csv"',
    },
  });
}
