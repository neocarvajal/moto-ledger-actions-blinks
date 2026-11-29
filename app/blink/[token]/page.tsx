import { BlinkTrustClient } from "./trust-client";

export const dynamic = "force-dynamic";

export default async function BlinkTrustPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <BlinkTrustClient token={token} />;
}
