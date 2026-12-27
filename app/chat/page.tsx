import { AppShell } from "../../components/app/AppShell";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; mode?: string }>;
}) {
  const { role, mode } = await searchParams;
  return <AppShell initialRole={role === "ammamma" ? "ammamma" : "grandchild"} initialMode={mode === "ai" ? "ai" : "family"} />;
}
