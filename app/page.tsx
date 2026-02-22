"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { auth } from "../lib/firebase";
import { onAuthStateChanged, signOut, User } from "firebase/auth";

export default function Home() {
  const [status, setStatus] = useState("Connecting to Firebase...");
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    setStatus("🔥 Firebase Connected Successfully!");
    const unsub = onAuthStateChanged(auth, (u) => setUser(u));
    return () => unsub();
  }, []);

  return (
    <main style={{ padding: "40px", fontSize: "20px" }}>
      <h1 style={{ fontSize: 28, marginBottom: 10 }}>Gym Proof App</h1>
      <p style={{ marginBottom: 20 }}>{status}</p>

      {!user ? (
        <Link
          href="/login"
          style={{
            display: "inline-block",
            padding: 12,
            border: "1px solid #333",
            textDecoration: "none",
            fontWeight: 600,
          }}
        >
          Go to Login
        </Link>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          <p>Signed in as: {user.email}</p>
          <button
            onClick={() => signOut(auth)}
            style={{ padding: 12, border: "1px solid #ccc", cursor: "pointer" }}
          >
            Sign out
          </button>
        </div>
      )}
    </main>
  );
}