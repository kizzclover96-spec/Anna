// components/KnowledgeReview.tsx
//
// Only ever useful to someone whose account is in the admin_users
// table server-side — but even if this somehow rendered for someone
// else, every action here still goes through approve_knowledge()/
// reject_knowledge() in supabase/schema.sql, which check is_admin()
// again on the server and refuse otherwise. This component is a
// convenience; the actual security boundary is in Postgres.

import { useEffect, useState } from "react";
import {
  approvePendingKnowledge,
  isCurrentUserAdmin,
  listPendingKnowledge,
  rejectPendingKnowledge,
  type PendingKnowledgeEntry,
} from "../knowledgeApi";

export function KnowledgeReview() {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [pending, setPending] = useState<PendingKnowledgeEntry[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function refresh() {
    setPending(await listPendingKnowledge());
  }

  useEffect(() => {
    isCurrentUserAdmin().then((admin) => {
      setIsAdmin(admin);
      if (admin) void refresh();
    });
  }, []);

  async function handleApprove(id: string) {
    setBusyId(id);
    const ok = await approvePendingKnowledge(id);
    if (ok) setPending((previous) => previous.filter((entry) => entry.id !== id));
    setBusyId(null);
  }

  async function handleReject(id: string) {
    setBusyId(id);
    const ok = await rejectPendingKnowledge(id);
    if (ok) setPending((previous) => previous.filter((entry) => entry.id !== id));
    setBusyId(null);
  }

  // Not an admin, or still checking — render nothing rather than a
  // loading flash most people will never actually see resolve.
  if (isAdmin !== true) return null;

  return (
    <div className="anna-knowledge-review">
      <span className="anna-device-card-label">Global knowledge — pending review</span>

      {pending.length === 0 && <p className="anna-device-note">Nothing waiting.</p>}

      {pending.map((entry) => (
        <div key={entry.id} className="anna-knowledge-review-row">
          <div className="anna-knowledge-review-text">
            <strong>{entry.keyword}</strong>
            <p>{entry.response}</p>
          </div>

          <div className="anna-knowledge-review-actions">
            <button
              className="anna-btn anna-btn--primary"
              disabled={busyId === entry.id}
              onClick={() => handleApprove(entry.id)}
            >
              Approve
            </button>
            <button
              className="anna-btn"
              disabled={busyId === entry.id}
              onClick={() => handleReject(entry.id)}
            >
              Reject
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
