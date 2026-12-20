import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The franchise application form lives on /franchise. Keep this older link
 * working by sending visitors straight to the real application flow.
 */
export const Route = createFileRoute("/franchise/apply")({
  beforeLoad: () => {
    throw redirect({ to: "/franchise" });
  },
});
