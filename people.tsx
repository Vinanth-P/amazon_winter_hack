// The coordinator's people screen: approve new volunteers or shelter staff,
// make co-leads, and turn someone's access off or back on.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, House, ShieldCheck, UserCheck, UserX } from "lucide-react";
import { type Member, type Place } from "./model";
import { idToken } from "./session";
import { poll } from "./poll";

import { api, groupId } from "./scope";
import { GroupAdmin } from "./groups";
type List = { v: number; people: Member[] };
type Change = Pick<Member, "status" | "role" | "site">;

/** Everyone in the group, polled every 5 s. An unchanged list costs a few bytes. */
export function usePeople(on: boolean, recheck: () => void) {
  const [list, setList] = useState<Member[] | null>(null);
  const version = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!on) return;
    let live = true;
    async function load(): Promise<void | false> {
      try {
        const token = await idToken();
        if (!token) return;
        const q = version.current === undefined ? "" : "?v=" + version.current;
        const res = await fetch(api + "/people" + q, {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.timeout(5000),
        });
        if (!live) return;
        if (res.status === 403 || res.status === 401) {
          setList(null);
          version.current = undefined;
          return recheck();
        }
        if (!res.ok) return false;
        const data: List | { v: number; same: true } = await res.json();
        if (!live || data.v < (version.current ?? 0)) return;
        version.current = data.v;
        if (!("same" in data)) setList(data.people);
      } catch { return false; }
    }
    const timer = poll(load, 5000, 600);
    return () => {
      live = false;
      timer.stop();
    };
  }, [on, recheck]);
  async function review(p: Member, x: Change): Promise<string> {
    try {
      const token = await idToken();
      const res = await fetch(api + "/people/" + p.sub, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ ...x, v: p.v }),
        signal: AbortSignal.timeout(8000),
      });
      const body = await res.json();
      if (!res.ok) return body.error;
      if (body.v >= (version.current ?? 0)) {
        version.current = body.v;
        setList(body.people);
      }
      return "";
    } catch {
      return "No answer. Check your connection and try again.";
    }
  }
  return [list, review] as const;
}

export type Review = ReturnType<typeof usePeople>[1];

export function People({
  list,
  me,
  sites,
  review,
}: {
  list: Member[] | null;
  me: Member;
  sites: Place[];
  review: Review;
}) {
  const [busy, setBusy] = useState("");
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [shelters, setShelters] = useState<Record<string, string>>({});
  async function change(p: Member, x: Change) {
    setBusy(p.sub);
    setProblems((old) => ({ ...old, [p.sub]: "" }));
    const error = await review(p, x);
    setProblems((old) => ({ ...old, [p.sub]: error }));
    setBusy("");
  }
  if (!list) return <p role="status">Loading people…</p>;
  const site = (p: Member) => sites.find((s) => s.id === (shelters[p.sub] ?? p.site))?.id
    ?? (p.requestedShelter ? sites.find(s => s.name.toLowerCase() === p.requestedShelter?.toLowerCase())?.id ?? "" : sites[0]?.id);
  const access = (p: Member) =>
    p.role === "Shelter" && !sites.some((s) => s.id === p.site)
      ? { role: "Volunteer" as const }
      : { role: p.role, site: p.site };
  const role = (p: Member) =>
    p.role === "Shelter"
      ? "Shelter staff · " + (sites.find((s) => s.id === p.site)?.name ?? "No active shelter")
      : p.role;
  const group = (status: Member["status"]) => list.filter((p) => p.status === status);
  const row = (p: Member, actions: ReactNode) => (
    <article key={p.sub} className="person">
      <div className="who">
        <span className="initial">{p.name[0]}</span>
        <span>
          <b>{p.name}</b>
          <small>{p.email}</small>
          {p.status !== "pending" && <small>{p.owner ? "Owner · " : ""}{role(p)}</small>}
          {p.status === "pending" && groupId && <small>{p.role === "Shelter" ? "Shelter staff · " + p.requestedShelter : "Volunteer"}</small>}
        </span>
      </div>
      <fieldset className="actions" disabled={busy === p.sub} aria-label={"Access for " + p.name}>
        {actions}
      </fieldset>
      {problems[p.sub] && (
        <p className="error" role="alert">
          {problems[p.sub]}
        </p>
      )}
    </article>
  );
  const waiting = group("pending"),
    off = group("suspended");
  return (
    <div className="people">
      {groupId && <GroupAdmin me={me} members={list} />}
      <section className="panel">
        <div className="heading">
          <h2>
            {groupId ? "Membership requests" : "New volunteers"} <span className="count">{waiting.length}</span>
          </h2>
        </div>
        {!waiting.length && <p className="empty">No one is waiting for approval.</p>}
        {waiting.map((p) =>
          row(
            p,
            <>
              <button className="primary" onClick={() => change(p, { status: "approved", role: "Volunteer" })}>
                <Check /> {p.role === "Shelter" ? "Approve as volunteer" : "Approve"}
              </button>
              {sites.length > 0 && (
                <>
                  <label>
                    Shelter
                    <select
                      value={site(p)}
                      onChange={(e) => setShelters((old) => ({ ...old, [p.sub]: e.target.value }))}
                    >
                      {p.requestedShelter && <option disabled value="">Choose a shelter</option>}
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="secondary"
                    disabled={!site(p)}
                    onClick={() => change(p, { status: "approved", role: "Shelter", site: site(p) })}
                  >
                    <House /> Approve as shelter staff
                  </button>
                </>
              )}
              {p.role === "Shelter" && !sites.length && <small>Add a shelter in Places before approving staff.</small>}
              <button onClick={() => change(p, { status: groupId ? "rejected" : "suspended", role: p.role })}>
                <UserX /> {groupId ? "Reject" : "Decline"}
              </button>
            </>,
          ),
        )}
      </section>
      <section className="panel">
        <div className="heading">
          <h2>
            Approved <span className="count">{group("approved").length}</span>
          </h2>
        </div>
        {group("approved").map((p) =>
          row(
            p,
            p.sub === me.sub || p.owner ? (
              <small>{p.sub === me.sub ? "You" : "Group owner"}</small>
            ) : (
              <>
                {p.role !== "Coordinator" && (
                  <button
                    className="secondary"
                    onClick={() => {
                      if (confirm("Make " + p.name + " a coordinator? They can approve people and manage every run."))
                        change(p, { status: "approved", role: "Coordinator" });
                    }}
                  >
                    <ShieldCheck /> Make coordinator
                  </button>
                )}
                <button onClick={() => change(p, { status: "suspended", ...access(p) })}>
                  <UserX /> Suspend
                </button>
              </>
            ),
          ),
        )}
      </section>
      {off.length > 0 && (
        <section className="panel">
          <div className="heading">
            <h2>
              Access turned off <span className="count">{off.length}</span>
            </h2>
          </div>
          {off.map((p) =>
            row(
              p,
              <button className="secondary" onClick={() => change(p, { status: "approved", ...access(p) })}>
                <UserCheck /> {access(p).role === p.role ? "Turn access back on" : "Restore as volunteer"}
              </button>,
            ),
          )}
        </section>
      )}
    </div>
  );
}
