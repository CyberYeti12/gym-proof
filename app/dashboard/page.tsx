"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { auth, db } from "../../lib/firebase";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { GROUP_ID, ensureGroupExists, ensureUserProfile } from "../../lib/db";
import { uploadWorkoutPhoto } from "../../lib/workouts";

type Member = {
  uid: string;
  email: string;
};

type FeedItem = {
  id: string;
  uid: string;
  email: string;
  dateKey: string;
  photos: string[];
};

const MONTHLY_GOAL = 16;

function todayKey(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function currentMonthPrefix(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`; // "YYYY-MM"
}

function dateKeyToDate(k: string): Date {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function dateToKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function addDays(d: Date, delta: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + delta);
  return copy;
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, n));
}

/** (A) helper for pace math */
function daysInMonth(d = new Date()): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);

  const [members, setMembers] = useState<Member[]>([]);
  const [feed, setFeed] = useState<FeedItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");

  // upload UI state
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string>("");

  // streak state
  const [workedOutToday, setWorkedOutToday] = useState(false);
  const [currentStreak, setCurrentStreak] = useState(0);

  // leaderboard state
  const [leaderboard, setLeaderboard] = useState<
    { email: string; count: number }[]
  >([]);

  const today = useMemo(() => todayKey(), []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);

      if (!u) {
        setLoading(false);
        return;
      }

      try {
        setError("");
        setLoading(true);

        await ensureGroupExists();
        await ensureUserProfile(u.uid, u.email);

        // Members list
        const membersQ = query(
          collection(db, "users"),
          where("groupId", "==", GROUP_ID)
        );
        const membersSnap = await getDocs(membersQ);

        const membersList: Member[] = [];
        membersSnap.forEach((d) => {
          const data = d.data() as any;
          membersList.push({ uid: data.uid, email: data.email });
        });
        setMembers(membersList);

        // ---- STREAK QUERY (your last ~60 workout-days) ----
        const streakQ = query(
          collection(db, "workouts"),
          where("groupId", "==", GROUP_ID),
          where("uid", "==", u.uid),
          orderBy("dateKey", "desc"),
          limit(60)
        );
        const streakSnap = await getDocs(streakQ);

        const dayKeys: string[] = [];
        streakSnap.forEach((d) => {
          const data = d.data() as any;
          if (data?.dateKey) dayKeys.push(String(data.dateKey));
        });

        const uniqueDays = Array.from(new Set(dayKeys));
        const hasToday = uniqueDays.includes(today);
        setWorkedOutToday(hasToday);

        const endDate = hasToday
          ? dateKeyToDate(today)
          : addDays(dateKeyToDate(today), -1);

        const daySet = new Set(uniqueDays);
        let streak = 0;
        let cursor = endDate;

        while (daySet.has(dateToKey(cursor))) {
          streak++;
          cursor = addDays(cursor, -1);
        }

        setCurrentStreak(streak);

        // ---- LEADERBOARD QUERY (current month) ----
        const monthPrefix = currentMonthPrefix();

        const leaderboardQ = query(
          collection(db, "workouts"),
          where("groupId", "==", GROUP_ID),
          orderBy("dateKey", "desc")
        );

        const lbSnap = await getDocs(leaderboardQ);

        const perUserDays: Record<string, Set<string>> = {};

        lbSnap.forEach((doc) => {
          const data = doc.data() as any;
          const dk = String(data.dateKey || "");
          if (!dk.startsWith(monthPrefix)) return;

          const email = String(data.email || "unknown");

          if (!perUserDays[email]) perUserDays[email] = new Set();
          perUserDays[email].add(dk);
        });

        const lbList = Object.entries(perUserDays)
          .map(([email, set]) => ({ email, count: set.size }))
          .sort((a, b) => b.count - a.count);

        setLeaderboard(lbList);

        // ---- LIVE FEED (most recent 20 workout docs) ----
        const feedQ = query(
          collection(db, "workouts"),
          where("groupId", "==", GROUP_ID),
          orderBy("createdAt", "desc"),
          limit(20)
        );

        const unsubFeed = onSnapshot(
          feedQ,
          (snap) => {
            const items: FeedItem[] = [];
            snap.forEach((d) => {
              const data = d.data() as any;
              items.push({
                id: d.id,
                uid: data.uid ?? "",
                email: data.email ?? "",
                dateKey: data.dateKey ?? "",
                photos: Array.isArray(data.photos) ? data.photos : [],
              });
            });
            setFeed(items);
          },
          (err) => setError(err.message)
        );

        return () => unsubFeed();
      } catch (e: any) {
        setError(e?.message ?? "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    });

    return () => unsub();
  }, [today]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";
    setUploading(true);
    setUploadMsg("");

    try {
      if (!file.type.startsWith("image/")) {
        throw new Error("Please choose an image file.");
      }

      await uploadWorkoutPhoto(file);
      setUploadMsg("✅ Uploaded! (counts toward your 2/day limit)");
    } catch (err: any) {
      setUploadMsg(`❌ ${err?.message ?? "Upload failed"}`);
    } finally {
      setUploading(false);
    }
  }

  const todaysPhotosCount = useMemo(() => {
    if (!user) return 0;
    let count = 0;
    feed.forEach((item) => {
      if (item.dateKey === today && item.email === (user.email ?? "")) {
        count += item.photos.length;
      }
    });
    return count;
  }, [feed, today, user]);

  const streakBadge = useMemo(() => {
    if (currentStreak >= 30) return "👑 Beast Mode";
    if (currentStreak >= 20) return "💀 LEGEND";
    if (currentStreak >= 14) return "🧱 Machine";
    if (currentStreak >= 10) return "🔥 ON FIRE";
    if (currentStreak >= 7) return "💪 Consistent";
    if (currentStreak >= 5) return "✅ SOLID";
    if (currentStreak >= 3) return "🔥 Warm-up";
    if (currentStreak >= 1) return "🙂 STARTED";
    return "😈 NO MERCY";
  }, [currentStreak]);

  function getGoalBadge(count: number) {
    if (count >= MONTHLY_GOAL) {
      return "🏆 Goal Completed — Safe from penalty";
    }
    return "⚠️ Still in danger zone";
  }

  const myMonthlyCount = useMemo(() => {
    if (!user) return 0;
    const entry = leaderboard.find((e) => e.email === user.email);
    return entry?.count ?? 0;
  }, [leaderboard, user]);

  const myMonthlyPct = useMemo(() => {
    return clampPct((myMonthlyCount / MONTHLY_GOAL) * 100);
  }, [myMonthlyCount]);

  /**
   * (B) Pace + penalty status
   */
  const dayOfMonth = useMemo(() => new Date().getDate(), []);
  const dim = useMemo(() => daysInMonth(new Date()), []);

  const expectedByToday = useMemo(() => {
    return Math.ceil((dayOfMonth / dim) * MONTHLY_GOAL);
  }, [dayOfMonth, dim]);

  const paceDelta = useMemo(() => {
    return myMonthlyCount - expectedByToday;
  }, [myMonthlyCount, expectedByToday]);

  const penaltyStatus = useMemo(() => {
    if (myMonthlyCount >= MONTHLY_GOAL) {
      return { label: "✅ Safe (goal hit)", color: "green" as const };
    }
    if (paceDelta >= 0) {
      return { label: "🟡 On pace", color: "#b7791f" as const };
    }
    return { label: "⚠️ Behind pace", color: "crimson" as const };
  }, [myMonthlyCount, paceDelta]);

  const paceLabel = useMemo(() => {
    if (paceDelta === 0) return "On pace";
    if (paceDelta > 0) return `Ahead by ${paceDelta}`;
    return `Behind by ${Math.abs(paceDelta)}`;
  }, [paceDelta]);

  if (loading) {
    return (
      <main style={{ padding: 40 }}>
        <h1 style={{ fontSize: 28 }}>Dashboard</h1>
        <p>Loading...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main style={{ padding: 40 }}>
        <h1 style={{ fontSize: 28 }}>Dashboard</h1>
        <p>You’re not signed in.</p>
        <Link href="/login">Go to Login</Link>
      </main>
    );
  }

  return (
    <main style={{ padding: 40, maxWidth: 900 }}>
      <h1 style={{ fontSize: 28, marginBottom: 8 }}>Gym Proof Alpha</h1>
      <p style={{ opacity: 0.8, marginBottom: 8 }}>
        Signed in as: {user.email}
      </p>

      <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <button
          onClick={() => signOut(auth)}
          style={{ padding: 12, border: "1px solid #ccc", cursor: "pointer" }}
        >
          Sign out
        </button>

        <Link
          href="/login"
          style={{
            padding: 12,
            border: "1px solid #ccc",
            textDecoration: "none",
            display: "inline-block",
          }}
        >
          Login Page
        </Link>
      </div>

      {error && (
        <p style={{ marginBottom: 14, color: "crimson" }}>Error: {error}</p>
      )}

      {/* PERSONAL: STREAK + MONTHLY PROGRESS */}
      <section
        style={{
          border: "1px solid #ddd",
          padding: 16,
          marginBottom: 20,
        }}
      >
        <h2 style={{ fontSize: 20, marginBottom: 10 }}>Your Progress</h2>

        <div style={{ marginBottom: 14 }}>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Streak</h3>
          <p style={{ marginBottom: 6 }}>
            Today:{" "}
            <b style={{ color: workedOutToday ? "green" : "crimson" }}>
              {workedOutToday ? "✅ Done" : "❌ Not yet"}
            </b>
          </p>
          <p style={{ marginBottom: 0 }}>
            Current streak: <b>{currentStreak}</b> day
            {currentStreak === 1 ? "" : "s"}{" "}
            <span style={{ opacity: 0.8 }}>— {streakBadge}</span>
          </p>
        </div>

        <div>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Monthly Goal</h3>
          <p style={{ marginBottom: 8 }}>
            Progress: <b>{myMonthlyCount}</b> / {MONTHLY_GOAL} workout days
          </p>

          <div
            style={{
              height: 20,
              background: "#eee",
              border: "1px solid #ccc",
              position: "relative",
            }}
          >
            <div
              style={{
                width: `${myMonthlyPct}%`,
                height: "100%",
                background: myMonthlyCount >= MONTHLY_GOAL ? "green" : "#4caf50",
                transition: "width 0.3s",
              }}
            />
          </div>

          {/* (C) Pace + penalty status shown */}
          <p style={{ marginTop: 8, marginBottom: 4, opacity: 0.9 }}>
            <b style={{ color: penaltyStatus.color }}>{penaltyStatus.label}</b>{" "}
            <span style={{ opacity: 0.75 }}>
              — Expected by today: <b>{expectedByToday}</b> / {MONTHLY_GOAL} (
              {paceLabel})
            </span>
          </p>

          <p style={{ marginTop: 6, opacity: 0.8 }}>
            {getGoalBadge(myMonthlyCount)}
          </p>
        </div>
      </section>

      {/* LEADERBOARD w/ PROGRESS BARS */}
      <section
        style={{
          border: "1px solid #ddd",
          padding: 16,
          marginBottom: 20,
        }}
      >
        <h2 style={{ fontSize: 20, marginBottom: 10 }}>
          🏆 Monthly Leaderboard
        </h2>

        {leaderboard.length === 0 ? (
          <p>No workouts this month yet.</p>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {leaderboard.map((entry, i) => {
              const pct = clampPct((entry.count / MONTHLY_GOAL) * 100);
              const medal =
                i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : "•";
              const isYou = entry.email === user.email;

              // for YOU only, show a tiny pace line
              const youExpected = expectedByToday;
              const youDelta = entry.count - youExpected;
              const youPace =
                youDelta === 0
                  ? "On pace"
                  : youDelta > 0
                  ? `Ahead by ${youDelta}`
                  : `Behind by ${Math.abs(youDelta)}`;

              return (
                <div
                  key={entry.email}
                  style={{
                    border: "1px solid #eee",
                    padding: 10,
                    background: isYou ? "#fafafa" : "white",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      marginBottom: 8,
                      gap: 10,
                    }}
                  >
                    <div style={{ fontWeight: 700 }}>
                      {medal} {entry.email} {isYou ? "(you)" : ""}
                    </div>
                    <div style={{ opacity: 0.8 }}>
                      <b>{entry.count}</b> / {MONTHLY_GOAL}
                    </div>
                  </div>

                  <div
                    style={{
                      height: 14,
                      background: "#eee",
                      border: "1px solid #ccc",
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        background:
                          entry.count >= MONTHLY_GOAL ? "green" : "#4caf50",
                      }}
                    />
                  </div>

                  {isYou && (
                    <div style={{ marginTop: 8, fontSize: 13, opacity: 0.85 }}>
                      Pace: Expected <b>{youExpected}</b> by today —{" "}
                      <b
                        style={{
                          color:
                            entry.count >= MONTHLY_GOAL
                              ? "green"
                              : youDelta >= 0
                              ? "#b7791f"
                              : "crimson",
                        }}
                      >
                        {entry.count >= MONTHLY_GOAL ? "Safe" : youPace}
                      </b>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Upload section */}
      <section
        style={{
          border: "1px solid #ddd",
          padding: 16,
          marginBottom: 20,
        }}
      >
        <h2 style={{ fontSize: 20, marginBottom: 8 }}>Upload today’s proof</h2>
        <p style={{ marginBottom: 10, opacity: 0.8 }}>
          Limit: <b>2 photos per day</b>. Today you’ve uploaded:{" "}
          <b>{todaysPhotosCount}/2</b>
        </p>

        <input
          type="file"
          accept="image/*"
          onChange={handleUpload}
          disabled={uploading}
        />

        {uploading && <p style={{ marginTop: 10 }}>Uploading…</p>}
        {uploadMsg && <p style={{ marginTop: 10 }}>{uploadMsg}</p>}
      </section>

      {/* Members */}
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 20, marginBottom: 10 }}>Members (up to 10)</h2>
        {members.length === 0 ? (
          <p>No members yet.</p>
        ) : (
          <ul style={{ lineHeight: 1.8 }}>
            {members.map((m) => (
              <li key={m.uid}>{m.email || m.uid}</li>
            ))}
          </ul>
        )}
      </section>

      {/* Feed */}
      <section>
        <h2 style={{ fontSize: 20, marginBottom: 10 }}>Recent proofs</h2>

        {feed.length === 0 ? (
          <p>No uploads yet. Be the first.</p>
        ) : (
          <div style={{ display: "grid", gap: 16 }}>
            {feed.map((item) => (
              <div
                key={item.id}
                style={{ border: "1px solid #ddd", padding: 12 }}
              >
                <div style={{ marginBottom: 10 }}>
                  <b>{item.email || "Unknown"}</b> — {item.dateKey}
                  <span style={{ opacity: 0.7 }}>
                    {" "}
                    ({item.photos.length} photo
                    {item.photos.length === 1 ? "" : "s"})
                  </span>
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {item.photos.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer">
                      <img
                        src={url}
                        alt="Workout proof"
                        style={{
                          width: 140,
                          height: 140,
                          objectFit: "cover",
                          border: "1px solid #ccc",
                        }}
                      />
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}