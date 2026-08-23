/**
 * ============================================
 * SAARTHI Admin Dashboard — Firebase Config & SDK
 * Project: sahay-a312b
 * ============================================
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
  getFirestore, 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  serverTimestamp,
  addDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Firebase web configuration (sahay-a312b)
const firebaseConfig = {
  apiKey: "AIzaSyD0Yf5kf4liUyTCZxFKyAjn4ddLlwpLi6Y",
  authDomain: "sahay-a312b.firebaseapp.com",
  databaseURL: "https://sahay-a312b-default-rtdb.firebaseio.com/",
  projectId: "sahay-a312b",
  storageBucket: "sahay-a312b.firebasestorage.app",
  messagingSenderId: "581128416323",
  appId: "1:581128416323:web:eba4f8c7c4794e1310f8f6"
};

// Initialize Firebase App
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

/**
 * Listen to real-time service requests matching is_demo == true
 * @param {Function} callback - Callback function receiving array of requests
 * @returns {Function} Unsubscribe function
 */
export function listenToServiceRequests(callback) {
  const q = query(
    collection(db, "service_requests"),
    where("is_demo", "==", true)
  );

  return onSnapshot(q, (snapshot) => {
    const requests = [];
    snapshot.forEach((doc) => {
      requests.push({ id: doc.id, ...doc.data() });
    });
    // Sort client-side by created_at descending if timestamp exists
    requests.sort((a, b) => {
      const timeA = a.created_at?.toDate ? a.created_at.toDate() : new Date(a.created_at || 0);
      const timeB = b.created_at?.toDate ? b.created_at.toDate() : new Date(b.created_at || 0);
      return timeB - timeA;
    });
    callback(requests);
  }, (error) => {
    console.warn("Firestore listener fallback (using mock/offline data if network restricted):", error);
  });
}

/**
 * Update request status in Firestore
 * @param {string} docId - Firestore document ID
 * @param {string} status - New status string ('accepted', 'rejected', 'reassigned', 'en_route', 'completed')
 * @param {Object} extraData - Optional provider info or escalation count
 */
export async function updateRequestStatus(docId, status, extraData = {}) {
  try {
    const docRef = doc(db, "service_requests", docId);
    await updateDoc(docRef, {
      status,
      ...extraData,
      updated_at: serverTimestamp()
    });
    return { success: true };
  } catch (error) {
    console.error("Error updating Firestore request:", error);
    return { success: false, error };
  }
}

/**
 * Create a new demo emergency request into Firestore
 * @param {Object} requestData - Incident request payload
 */
export async function createDemoServiceRequest(requestData) {
  try {
    const reqId = "req_" + Date.now().toString().slice(-6);
    const newDoc = {
      request_id: reqId,
      user_id: requestData.user_id || "user_demo",
      user_name: requestData.user_name || "Emergency Caller",
      service_type: requestData.service_type || "ambulance", // "ambulance" | "towing"
      status: "pending",
      location: requestData.location || { lat: 21.8974, lng: 77.9010 }, // Betul default
      address: requestData.address || "NH-47, Betul",
      assigned_provider_id: null,
      assigned_provider_name: null,
      is_demo: true,
      escalation_count: 0,
      severity: requestData.severity || "CRITICAL",
      created_at: serverTimestamp(),
      updated_at: serverTimestamp()
    };

    const docRef = await addDoc(collection(db, "service_requests"), newDoc);
    return { success: true, id: docRef.id, request_id: reqId };
  } catch (error) {
    console.error("Error creating demo request:", error);
    return { success: false, error };
  }
}

export { db, app };
