import { db } from "./firebase";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";

export const GROUP_ID = "gym-proof-alpha";

export async function ensureGroupExists() {
  const groupRef = doc(db, "groups", GROUP_ID);
  const snap = await getDoc(groupRef);

  if (!snap.exists()) {
    await setDoc(groupRef, {
      name: "Gym Proof Alpha",
      monthGoal: 12,
      createdAt: serverTimestamp(),
    });
  }
}

export async function ensureUserProfile(uid: string, email: string | null) {
  const userRef = doc(db, "users", uid);
  const snap = await getDoc(userRef);

  if (!snap.exists()) {
    await setDoc(userRef, {
      uid,
      email: email ?? "",
      groupId: GROUP_ID,
      joinedAt: serverTimestamp(),
    });
  } else {
    // keep groupId consistent, in case we change logic later
    await updateDoc(userRef, { groupId: GROUP_ID });
  }
}