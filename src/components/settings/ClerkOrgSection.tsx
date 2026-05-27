import { useState } from "react";
import { useOrganizationList } from "@clerk/clerk-react";
import { Link2, Check, Loader2, AlertCircle } from "lucide-react";
import { useMe } from "@/hooks/useMe";
import { useLinkClerkOrg } from "@/hooks/useLinkClerkOrg";
import { useToast } from "@/hooks/use-toast";

// L2 — Settings → "Clerk organization" card. Owner-only.
//
// Two states:
//   • Not linked  — shows a dropdown of the user's Clerk Orgs (from
//     useOrganizationList) + a Link button. Empty state if user has no
//     Clerk Orgs yet, pointing at the Clerk dashboard.
//   • Linked      — shows the linked Clerk Org id. No unlink UI yet
//     (backend refuses to silently overwrite; deliberate to avoid
//     accidental teammate-loss). Contact support for re-link.
//
// Closes the manual SQL paper-cut: before L2, an Owner who created a
// Clerk Org in the dashboard had to ask AntAtlas eng to write the link
// row. Now they self-serve it from Settings.

export function ClerkOrgSection() {
  const me = useMe();
  const isOwner = me.data?.membership?.role === "Owner";
  const currentLink = me.data?.org.clerkOrgId ?? null;

  // L2 is Owner-only — Approvers / Viewers don't see this card at all.
  // Backend re-checks via requireRole; this hide is the UX polish.
  if (!isOwner) return null;

  return (
    <section
      data-testid="clerk-org-section"
      className="rounded-lg border border-border bg-card"
    >
      <div className="border-b border-border px-4 py-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Link2 className="h-3.5 w-3.5" /> Clerk organization
          </h2>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            Link this AntAtlas org to a Clerk Organization so team invites
            from the Clerk dashboard land in your members list.
          </p>
        </div>
        {currentLink ? (
          <span className="inline-flex items-center gap-1 rounded border border-success/30 bg-success/10 px-1.5 py-0.5 text-2xs font-medium text-success">
            <Check className="h-3 w-3" /> Linked
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-2xs font-medium text-warning-foreground">
            <AlertCircle className="h-3 w-3" /> Not linked
          </span>
        )}
      </div>
      <div className="px-4 py-3">
        {currentLink ? <LinkedView clerkOrgId={currentLink} /> : <UnlinkedView />}
      </div>
    </section>
  );
}

function LinkedView({ clerkOrgId }: { clerkOrgId: string }) {
  return (
    <div data-testid="clerk-org-linked" className="text-2xs space-y-1.5">
      <p className="text-foreground">
        Linked to Clerk Org{" "}
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
          {clerkOrgId}
        </code>
        .
      </p>
      <p className="text-muted-foreground">
        Inviting a teammate to that Clerk Org will now also add them as a
        Viewer here. Promote them to Approver from <strong>Members</strong>{" "}
        below.
      </p>
    </div>
  );
}

function UnlinkedView() {
  const link = useLinkClerkOrg();
  const { toast } = useToast();
  const orgList = useOrganizationList({ userMemberships: true });
  const [selected, setSelected] = useState<string>("");

  const memberships = orgList.userMemberships?.data ?? [];
  const isLoading = !orgList.isLoaded;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    link.mutate(
      { clerkOrgId: selected },
      {
        onSuccess: () => {
          toast({
            title: "Linked",
            description: "Team invitations will now flow into AntAtlas.",
          });
        },
        onError: (err: unknown) => {
          const apiErr = err as { body?: { error?: string; message?: string }; message?: string };
          const message =
            apiErr.body?.message ?? apiErr.message ?? "Linking failed. Try again.";
          toast({ title: "Couldn't link", description: message, variant: "destructive" });
        },
      },
    );
  }

  if (isLoading) {
    return (
      <div
        data-testid="clerk-org-loading"
        className="flex items-center gap-2 text-2xs text-muted-foreground"
      >
        <Loader2 className="h-3 w-3 animate-spin" /> Loading your Clerk orgs…
      </div>
    );
  }

  if (memberships.length === 0) {
    return (
      <div data-testid="clerk-org-empty" className="text-2xs space-y-2">
        <p className="text-muted-foreground">
          You're not a member of any Clerk Organization yet. Create one in
          the{" "}
          <a
            href="https://dashboard.clerk.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            Clerk dashboard
          </a>
          , add yourself as <code className="rounded bg-muted px-1 py-0.5 font-mono">admin</code>,
          then come back here.
        </p>
      </div>
    );
  }

  return (
    <form
      data-testid="clerk-org-form"
      onSubmit={handleSubmit}
      className="space-y-2"
    >
      <label className="block text-2xs font-medium text-foreground">
        Pick a Clerk Org to link
      </label>
      <select
        data-testid="clerk-org-select"
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        disabled={link.isPending}
        className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-2xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        required
      >
        <option value="" disabled>
          Select a Clerk Org…
        </option>
        {memberships.map((m) => (
          <option key={m.organization.id} value={m.organization.id}>
            {m.organization.name} ({m.role})
          </option>
        ))}
      </select>
      <p className="text-2xs text-muted-foreground">
        You can only link Clerk Orgs where you're <code className="rounded bg-muted px-1 py-0.5 font-mono">admin</code>.
      </p>
      <button
        type="submit"
        data-testid="clerk-org-link-button"
        disabled={!selected || link.isPending}
        className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-2xs font-medium text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {link.isPending ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Link2 className="h-3 w-3" />
        )}
        Link
      </button>
    </form>
  );
}
