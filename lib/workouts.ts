import { auth, db, storage } from "./firebase";
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { GROUP_ID } from "./db";

function todayKey(): string {
  // local date key: YYYY-MM-DD
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export type WorkoutDoc = {
  id: string;
  groupId: string;
  uid: string;
  email: string;
  dateKey: string;
  photos: string[];
};

export async function uploadWorkoutPhoto(file: File) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in");

  const dateKey = todayKey();

  // 1) Find today's workout doc for this user (if any)
  const workoutsRef = collection(db, "workouts");
  const q = query(
    workoutsRef,
    where("groupId", "==", GROUP_ID),
    where("uid", "==", user.uid),
    where("dateKey", "==", dateKey)
  );

  const snap = await getDocs(q);

  let existingDocId: string | null = null;
  let existingPhotosCount = 0;

  snap.forEach((d) => {
    existingDocId = d.id;
    const data = d.data() as any;
    existingPhotosCount = Array.isArray(data.photos) ? data.photos.length : 0;
  });

  // 2) Enforce limit: max 2 photos/day per user
  if (existingPhotosCount >= 2) {
    throw new Error("Daily limit reached (2 photos per day).");
  }

  // 3) Upload image to Storage
  const safeName = file.name.replace(/[^\w.\-]+/g, "_");
  const path = `workouts/${GROUP_ID}/${user.uid}/${dateKey}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, path);

  await uploadBytes(storageRef, file);
  const url = await getDownloadURL(storageRef);

  // 4) Save/update Firestore
  if (existingDocId) {
    const workoutDocRef = doc(db, "workouts", existingDocId);
    await updateDoc(workoutDocRef, {
      photos: arrayUnion(url),
      updatedAt: serverTimestamp(),
    });
  } else {
    await addDoc(workoutsRef, {
      groupId: GROUP_ID,
      uid: user.uid,
      email: user.email ?? "",
      dateKey,
      photos: [url],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  return { url, dateKey };
}