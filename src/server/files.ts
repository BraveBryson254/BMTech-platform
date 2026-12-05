import "server-only";
import { audit } from "@/server/audit";
import type { Viewer } from "@/server/auth/session";
import { asService, one } from "@/server/db";
import { readPrivateDocument } from "@/server/storage";

export interface PrivateFile {
  bytes: Buffer;
  mime: string;
  name: string;
}

/**
 * Serve a private (encrypted) file to someone entitled to it, and log the access.
 * Returns null for "not found" and "not allowed" alike, so ids can't be probed.
 */
export async function openPrivateFile(viewer: Viewer, fileId: string): Promise<PrivateFile | null> {
  if (!/^[0-9a-f-]{36}$/.test(fileId)) return null;
  const grant = await asService(async (sql) => {
    const file = await one<{ storage_key: string; mime: string; purpose: string; bucket: string; deleted_at: Date | null }>(
      sql, "select storage_key, mime, purpose, bucket, deleted_at from files where id = $1", [fileId]);
    if (!file || file.bucket !== "private" || file.deleted_at) return null;
    const perms = viewer.permissions;
    // Vendor verification documents: the vendor's own team, or vendor reviewers.
    const vendorDoc = await one<{ vendor_id: string }>(sql, "select vendor_id from vendor_documents where file_id = $1", [fileId]);
    if (vendorDoc && (viewer.vendorIds.includes(vendorDoc.vendor_id) || perms.has("vendors.review"))) {
      await audit(sql, { actorId: viewer.id, actorKind: perms.size ? "admin" : "user", action: "document.viewed", targetType: "vendor", targetId: vendorDoc.vendor_id, after: { fileId } });
      return file;
    }
    // Professional documents (licences, qualifications, verification evidence): the provider's team, or verifiers.
    const providerDoc = await one<{ provider_id: string }>(
      sql,
      `select provider_id from licences where document_file_id = $1 or evidence_file_id = $1
       union all select provider_id from qualifications where document_file_id = $1 limit 1`,
      [fileId],
    );
    if (providerDoc) {
      const isEvidence = !!(await one(sql, "select 1 from licences where evidence_file_id = $1", [fileId]));
      // Verifier evidence is internal; providers see their own submitted documents only.
      const allowed = perms.has("providers.verify") || (!isEvidence && viewer.providerIds.includes(providerDoc.provider_id));
      if (allowed) {
        await audit(sql, { actorId: viewer.id, actorKind: perms.size ? "admin" : "user", action: "document.viewed", targetType: "provider", targetId: providerDoc.provider_id, after: { fileId } });
        return file;
      }
    }
    // Health documents attached to a quotation request: the customer, or vendors the request was sent to.
    const clinical = await one<{ id: string; group_id: string; customer_id: string; delete_after: Date }>(
      sql,
      "select d.id, d.group_id, g.customer_id, d.delete_after from clinical.documents d join commerce.quote_groups g on g.id = d.group_id where d.file_id = $1",
      [fileId],
    );
    if (clinical && clinical.delete_after > new Date()) {
      // Only vendors still actively handling the request; declined or passed-over vendors lose access.
      const isVendor = !!(await one(sql,
        "select 1 from commerce.quote_requests where group_id = $1 and vendor_id = any($2::uuid[]) and status in ('submitted', 'quoted', 'clarification_requested', 'accepted')",
        [clinical.group_id, viewer.vendorIds]));
      if (clinical.customer_id === viewer.id || isVendor) {
        await sql.query("insert into clinical.access_log (document_id, group_id, user_id, action) values ($1, $2, $3, 'download_document')", [clinical.id, clinical.group_id, viewer.id]);
        return file;
      }
    }
    return null;
  });
  if (!grant) return null;
  const bytes = await readPrivateDocument(grant.storage_key);
  if (!bytes) return null;
  const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[grant.mime] ?? "bin";
  return { bytes, mime: grant.mime, name: `${grant.purpose}-${fileId.slice(0, 8)}.${ext}` };
}
