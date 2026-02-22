import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyAZZduIhB_NnG08ji3MMsLnOfQ1hYpcjq4",
  authDomain: "gym-proof.firebaseapp.com",
  projectId: "gym-proof",
  storageBucket: "gym-proof.firebasestorage.app",
  messagingSenderId: "32227086765",
  appId: "1:32227086765:web:34e4c94dba4e43cd75d124",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);