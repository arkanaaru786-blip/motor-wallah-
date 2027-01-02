/**
 * POST /api/orders — create a Parts or Decor order.
 *
 * Fix 4: the server calculates every line price from the catalogue, stores it
 * in public.products, and `place_order` reads the price from that table. The
 * browser-sent `price` value is ignored. `place_order` is no longer callable by
 * browsers; this route calls it with the service role after verifying the JWT.
 */
import { createFileRoute } from "@tanstack/react-router";

import { databaseError, resolveCaller, zodDetails } from "@/lib/api/auth";
import { apiError, json, methodNotAllowed, preflight, readJson } from "@/lib/api/http";
import { createOrderSchema, ORDER_SELECT, mapOrder } from "@/lib/api/orders";
import { cataloguePriceFor, isPartnerListingProductId } from "@/lib/catalogue-pricing";
import { serverSupabase, serviceConfigured } from "@/lib/server/admin-supabase";
import { sendOrderEmails } from "@/lib/email";

export const Route = createFileRoute("/api/orders/")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),

      POST: async ({ request }) => {
        const auth = await resolveCaller(request);
        if (!auth.ok) return auth.response;
        const { caller } = auth;

        const body = await readJson(request);
        if (!body.ok) return body.response;

        const parsed = createOrderSchema.safeParse(body.value);
        if (!parsed.success) {
          return apiError(
            "bad_request",
            "The order payload is not valid.",
            zodDetails(parsed.error),
          );
        }

        const input = parsed.data;
        if (!serviceConfigured()) {
          return apiError(
            "database_not_ready",
            "Orders need the server database key. Ask the admin to set SUPABASE_SERVICE_ROLE_KEY.",
          );
        }

        const admin = serverSupabase();

        // Recalculate every price on the server. Client prices are ignored.
        const priced: { product_id: string; name?: string; quantity: number; price: number }[] = [];
        const productRows: {
          id: string;
          name: string;
          item_type: string;
          price: number;
          is_active: boolean;
          updated_at: string;
        }[] = [];

        for (const item of input.items) {
          let price = cataloguePriceFor(input.item_type, item.product_id);
          let name = item.name ?? "";

          if (price === null) {
            if (!isPartnerListingProductId(item.product_id)) {
              return apiError(
                "bad_request",
                "This product is not in the catalogue and its price could not be verified.",
              );
            }
            const { data: existing } = await admin
              .from("products")
              .select("price, name")
              .eq("id", item.product_id)
              .eq("item_type", input.item_type)
              .maybeSingle();
            const row = existing as { price?: number | string; name?: string } | null;
            if (!row || row.price === undefined || row.price === null) {
              return apiError(
                "bad_request",
                "This partner listing price is not verified yet. Ask the shop to re-publish it.",
              );
            }
            price = Number(row.price);
            name = name || row.name || "";
          }

          priced.push({
            product_id: item.product_id,
            ...(name ? { name } : {}),
            quantity: item.quantity,
            price,
          });
          productRows.push({
            id: item.product_id,
            name,
            item_type: input.item_type,
            price,
            is_active: true,
            updated_at: new Date().toISOString(),
          });
        }

        // Canonical prices live in public.products; place_order reads them.
        const uniqueRows = [...new Map(productRows.map((row) => [row.id, row])).values()];
        const { error: priceError } = await admin
          .from("products")
          .upsert(uniqueRows, { onConflict: "id" });
        if (priceError) {
          return apiError(
            "database_not_ready",
            "The products table is not set up yet. Run supabase/price-tampering-fix.sql in the Supabase SQL editor.",
          );
        }

        const { email: receiptEmail, ...deliveryFields } = input.delivery ?? {};

        const { data, error } = await admin.rpc("place_order", {
          p_shop_id: input.shop_id,
          p_item_type: input.item_type,
          p_items: priced,
          p_delivery: deliveryFields,
          p_notes: input.notes ?? null,
          p_customer_id: caller.userId,
        });

        if (error) return databaseError(error);

        const created = (Array.isArray(data) ? data[0] : data) as
          | { id?: string }
          | null
          | undefined;
        if (!created?.id) {
          return apiError("server_error", "The order was not created. Try again.");
        }

        // Read the order back through RLS as the caller.
        const { data: row, error: readError } = await caller.db
          .from("orders")
          .select(ORDER_SELECT)
          .eq("id", created.id)
          .single();

        if (readError || !row) {
          return apiError("server_error", "The order was created but could not be read back.");
        }

        const order = mapOrder(row as unknown as Record<string, unknown>);

        // Earn 2% loyalty points on the paid total (server-side, from the DB row).
        const orderMobile = order.delivery.mobile;
        if (orderMobile && order.total_amount > 0) {
          const points = Math.max(0, Math.floor(order.total_amount * 0.02));
          if (points > 0) {
            void admin
              .rpc("loyalty_earn", {
                p_mobile: orderMobile,
                p_points: points,
                p_ref: `order:${order.id}`,
                p_note: `${order.item_type === "decor" ? "Decor" : "Parts"} order ${order.order_ref}`,
              })
              .then(() => undefined);
          }
        }

        void sendOrderEmails({
          orderRef: order.order_ref || order.id.slice(0, 8).toUpperCase(),
          itemType: order.item_type,
          total: order.total_amount,
          currency: order.currency,
          name: order.delivery.name ?? undefined,
          mobile: order.delivery.mobile ?? undefined,
          email: receiptEmail,
          city: order.delivery.city ?? undefined,
          items: order.items.map((item) => ({
            name: item.name ?? "Item",
            quantity: item.quantity,
            price: item.price,
          })),
          notes: input.notes,
        }).catch((error) => {
          console.error("[orders] confirmation email failed:", error);
        });

        return json({ data: order }, 201);
      },

      GET: () => methodNotAllowed(["POST", "OPTIONS"]),
    },
  },
});
