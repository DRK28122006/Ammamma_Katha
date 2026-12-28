import { AppShell } from "../../components/app/AppShell";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; mode?: string }>;
}) {
  const { role, mode } = await searchParams;
  // No role in the URL is meaningful: AppShell uses the role this browser
  // remembered, or sends a first-time visitor back to the welcome doors.
  const initialRole = role === "ammamma" || role === "grandchild" ? role : null;
  return <AppShell initialRole={initialRole} initialMode={mode === "ai" ? "ai" : "family"} />;
}
