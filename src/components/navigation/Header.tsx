import { Suspense } from "react";
import { asUser } from "@/server/db";
import { getViewer } from "@/server/auth/session";
import { categoryTree } from "@/server/catalogue/queries";
import { Container } from "@/components/design-system";
import { Logo } from "./Logo";
import { SiteHeader } from "./SiteHeader";

async function HeaderWithData() {
  const viewer = await getViewer();
  const [tree, counts] = await Promise.all([
    categoryTree(viewer?.id ?? null),
    viewer
      ? asUser(viewer.id, async (sql) => {
          const [row] = await sql.query<{ cart: number; unread: number }>(
            `select (select coalesce(sum(i.quantity), 0)::int from commerce.cart_items i join commerce.carts c on c.id = i.cart_id
                      where c.user_id = app.uid() and not i.saved_for_later) cart,
                    (select count(*)::int from notifications where user_id = app.uid() and channel = 'in_app' and read_at is null) unread`,
          );
          return row;
        })
      : { cart: 0, unread: 0 },
  ]);
  return (
    <SiteHeader
      categories={tree.filter((c) => c.slug !== "general").map((c) => ({ slug: c.slug, name: c.name }))}
      viewer={
        viewer && {
          firstName: viewer.fullName.split(" ")[0],
          isAdmin: viewer.permissions.size > 0,
          isVendor: viewer.vendorIds.length > 0,
          isProvider: viewer.providerIds.length > 0,
        }
      }
      cartCount={counts.cart}
      notificationCount={counts.unread}
    />
  );
}

/** Header data reads cookies and the database, so it streams in behind a same-shaped shell. */
export function Header() {
  return (
    <Suspense
      fallback={
        <header className="border-b border-transparent bg-surface lg:pb-11">
          <Container className="flex h-[68px] items-center"><Logo height={34} className="-ml-2" /></Container>
        </header>
      }
    >
      <HeaderWithData />
    </Suspense>
  );
}
