"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { auth } from "../../lib/firebase";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  User,
} from "firebase/auth";
import { ensureGroupExists, ensureUserProfile } from "../../lib/db";

export default function LoginPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string>("");

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        setStatus("");
        router.push("/dashboard");
      }
    });
    return () => unsub();
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setStatus("Working...");

    try {
      if (mode === "signup") {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }

      // Ensure group + user profile exist
      await ensureGroupExists();
      await ensureUserProfile(
        auth.currentUser!.uid,
        auth.currentUser!.email
      );

      setStatus("Success! Redirecting...");
      router.push("/dashboard");
    } catch (err: any) {
      setStatus(err?.message ?? "Something went wrong");
    }
  }

  async function handleSignOut() {
    await signOut(auth);
    setStatus("Signed out");
    setUser(null);
  }

  return (
    <main style={{ padding: 40, maxWidth: 420 }}>
      <h1 style={{ fontSize: 28, marginBottom: 10 }}>Gym Proof</h1>
      <p style={{ marginBottom: 20, opacity: 0.8 }}>
        {mode === "signup" ? "Create your account" : "Sign in"}
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          onClick={() => setMode("signin")}
          style={{
            padding: "8px 12px",
            border: "1px solid #ccc",
            background: mode === "signin" ? "#eee" : "white",
            cursor: "pointer",
          }}
        >
          Sign in
        </button>
        <button
          onClick={() => setMode("signup")}
          style={{
            padding: "8px 12px",
            border: "1px solid #ccc",
            background: mode === "signup" ? "#eee" : "white",
            cursor: "pointer",
          }}
        >
          Sign up
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
        <label style={{ display: "grid", gap: 6 }}>
          Email
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            required
            style={{ padding: 10, border: "1px solid #ccc" }}
          />
        </label>

        <label style={{ display: "grid", gap: 6 }}>
          Password
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            required
            minLength={6}
            style={{ padding: 10, border: "1px solid #ccc" }}
          />
        </label>

        <button
          type="submit"
          style={{
            padding: 12,
            border: "1px solid #333",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          {mode === "signup" ? "Create account" : "Sign in"}
        </button>

        {status && (
          <p style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{status}</p>
        )}
      </form>

      {user && (
        <div style={{ marginTop: 20 }}>
          <p style={{ opacity: 0.8 }}>Signed in as: {user.email}</p>
          <button
            onClick={handleSignOut}
            style={{
              marginTop: 10,
              padding: 10,
              border: "1px solid #ccc",
              cursor: "pointer",
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </main>
  );
}