import { AppShell } from "../../components/app/AppShell";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const { role } = await searchParams;
  return <AppShell initialRole={role === "ammamma" ? "ammamma" : "grandchild"} />;
}
