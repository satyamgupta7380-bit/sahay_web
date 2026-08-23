/**
 * ============================================
 * SAARTHI Admin Dashboard — Controller & Router
 * Real-time Firebase Sync, Incidents Feed & Dispatch Approval Center
 * (Runs standalone on file:// protocol & web servers without CORS block)
 * ============================================
 */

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

// Initialize Firebase Compat if available
let db = null;
try {
  if (typeof firebase !== 'undefined') {
    if (!firebase.apps || !firebase.apps.length) {
      firebase.initializeApp(firebaseConfig);
    }
    db = firebase.firestore();
  }
} catch (e) {
  console.warn("Firebase initialization deferred:", e);
}

// ===== GLOBAL STATE =====
let map = null;
let mapMarkers = {};
let liveRequests = [];
let activeTab = "overview";
let currentIncFilter = "all";
let currentNotifFilter = "all";

// Seed default demo incidents matching reference designs
const defaultIncidents = [
  {
    id: "default_1042",
    request_id: "INC-1042",
    user_name: "Ramesh Sharma",
    service_type: "ambulance",
    service_name: "Road Accident",
    location_text: "NH-47, Betul",
    location: { lat: 21.9050, lng: 77.9050 },
    time_ago: "2 min ago",
    severity: "CRITICAL",
    status_sub: "Awaiting Ambulance",
    status: "pending",
    assigned_provider_name: null,
    is_default: true
  },
  {
    id: "default_1041",
    request_id: "INC-1041",
    user_name: "Vikram Singh",
    service_type: "towing",
    service_name: "Vehicle Breakdown",
    location_text: "SH-22, Chhindwara",
    location: { lat: 21.8850, lng: 77.9250 },
    time_ago: "9 min ago",
    severity: "HIGH",
    status_sub: "Towing Dispatched",
    status: "assigned",
    assigned_provider_name: "Speedy Towing Co.",
    is_default: true
  },
  {
    id: "default_1040",
    request_id: "INC-1040",
    user_name: "Anjali Gupta",
    service_type: "ambulance",
    service_name: "Medical Emergency",
    location_text: "NH-47 KM 142",
    location: { lat: 21.8750, lng: 77.8900 },
    time_ago: "14 min ago",
    severity: "CRITICAL",
    status_sub: "Ambulance En Route",
    status: "en_route",
    assigned_provider_name: "City Hospital AMB-1",
    is_default: true
  },
  {
    id: "default_1039",
    request_id: "INC-1039",
    user_name: "Suresh Kumar",
    service_type: "towing",
    service_name: "Puncture / Breakdown",
    location_text: "Ring Road, Betul",
    location: { lat: 21.9150, lng: 77.8800 },
    time_ago: "22 min ago",
    severity: "LOW",
    status_sub: "Mechanic Assigned",
    status: "accepted",
    assigned_provider_name: "Speedy Towing Co.",
    is_default: true
  },
  {
    id: "default_1038",
    request_id: "INC-1038",
    user_name: "Deepak Patel",
    service_type: "towing",
    service_name: "Road Accident",
    location_text: "MPR Road, Betul",
    location: { lat: 21.8900, lng: 77.9150 },
    time_ago: "28 min ago",
    severity: "MEDIUM",
    status_sub: "Towing En Route",
    status: "en_route",
    assigned_provider_name: "Speedy Towing Unit 2",
    is_default: true
  },
  {
    id: "default_1037",
    request_id: "INC-1037",
    user_name: "Pooja Verma",
    service_type: "ambulance",
    service_name: "Medical Emergency",
    location_text: "Betul Main Market",
    location: { lat: 21.8950, lng: 77.9000 },
    time_ago: "1 hour ago",
    severity: "MEDIUM",
    status_sub: "Incident Resolved",
    status: "completed",
    assigned_provider_name: "City Hospital AMB-2",
    is_default: true
  }
];

// Active Units for Map
const activeUnits = [
  { id: "AMB-A", name: "Ambulance AMB-ALPHA", location: { lat: 21.8980, lng: 77.8970 }, type: "ambulance" },
  { id: "TOW-T12", name: "Towing TOW-T12", location: { lat: 21.9080, lng: 77.8900 }, type: "towing" }
];

const defaultProviders = [
  { id: "provider_001", name: "City Hospital", service_type: "ambulance", status: "available" },
  { id: "provider_002", name: "Backup Hospital", service_type: "ambulance", status: "available" },
  { id: "provider_003", name: "Speedy Towing Co.", service_type: "towing", status: "available" }
];

// These arrays are populated only from Firestore.  The historical fixture
// records above are retained as design references, but are never rendered.
let liveProviders = [];

// ===== INITIALIZATION =====
document.addEventListener("DOMContentLoaded", () => {
  initUserSession();
  initTabRouter();
  initOverviewMap();
  
  // Start empty: the Firestore listener is the source of truth.  Do not show
  // fixture incidents while live data is loading or when a read is denied.
  liveRequests = [];
  renderOverviewIncidentsFeed(liveRequests);
  renderIncidentsTableFeed(liveRequests);
  renderNotificationsDispatchFeed(liveRequests);
  updateMetricsCounts(liveRequests);

  setupFirestoreListener();
  setupCCTVHandlers();
  setupIncidentsFilters();
  setupNotificationsFilters();
  setupEventListeners();
});

// User Session
function initUserSession() {
  const roleDisplay = document.getElementById("user-role-display");
  const storedRole = localStorage.getItem("saarthi_user_role");
  if (storedRole && roleDisplay) {
    roleDisplay.textContent = formatRole(storedRole);
  }
}

function formatRole(roleKey) {
  const roles = {
    "iccc_operator": "ICCC Operator",
    "hospital": "Hospital",
    "towing": "Towing Operator"
  };
  return roles[roleKey] || "ICCC Operator";
}

// ===== DYNAMIC TAB ROUTER (100% RELIABLE) =====
function initTabRouter() {
  // Directly bind click handlers to all sidebar nav links
  const navLinks = document.querySelectorAll(".sidebar-nav .nav-item");
  
  navLinks.forEach(link => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      let targetTab = link.dataset.tab;
      if (!targetTab && link.getAttribute("href")) {
        const href = link.getAttribute("href");
        if (href.startsWith("#") && href.length > 1) {
          targetTab = href.substring(1);
        } else {
          // CCTV monitoring is an independent analysis page, not a dispatch tab.
          window.location.href = href;
          return;
        }
      }

      if (targetTab === "live-map") targetTab = "incidents";

      if (targetTab) {
        switchTab(targetTab);
        try { history.pushState(null, null, `#${targetTab}`); } catch(err) {}
      }
    });
  });

  // Also bind to any hash links inside views
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("a[href^='#'], [data-tab]");
    if (!trigger || trigger.classList.contains("nav-item")) return;

    let targetTab = trigger.dataset.tab;
    if (!targetTab && trigger.getAttribute("href")) {
      const href = trigger.getAttribute("href");
      if (href.startsWith("#") && href.length > 1) {
        targetTab = href.substring(1);
      }
    }

    if (targetTab === "live-map") targetTab = "incidents";

    if (targetTab && ["overview", "incidents", "cctv", "notifications", "analytics"].includes(targetTab)) {
      e.preventDefault();
      switchTab(targetTab);
    }
  });

  // Top notification bell button
  const notifBtn = document.getElementById("notif-btn");
  if (notifBtn) {
    notifBtn.addEventListener("click", (e) => {
      e.preventDefault();
      switchTab("notifications");
    });
  }

  // Hash change listener
  window.addEventListener("hashchange", () => {
    const hash = window.location.hash.replace("#", "");
    const cleanHash = hash === "live-map" ? "incidents" : hash;
    if (cleanHash && ["overview", "incidents", "cctv", "notifications", "analytics"].includes(cleanHash)) {
      switchTab(cleanHash);
    }
  });

  // Initial load check
  const initialHash = window.location.hash.replace("#", "");
  const cleanInitial = initialHash === "live-map" ? "incidents" : initialHash;
  if (cleanInitial && ["overview", "incidents", "cctv", "notifications", "analytics"].includes(cleanInitial)) {
    switchTab(cleanInitial);
  } else {
    switchTab("overview");
  }
}

function switchTab(tabId) {
  const cleanTab = tabId.replace("#", "");
  activeTab = cleanTab;

  // Highlight Nav Link
  const navLinks = document.querySelectorAll(".sidebar-nav .nav-item");
  navLinks.forEach(link => {
    if (link.dataset.tab === cleanTab || link.getAttribute("href") === `#${cleanTab}`) {
      link.classList.add("active");
    } else {
      link.classList.remove("active");
    }
  });

  // Switch View Visibility
  const tabViews = document.querySelectorAll(".tab-view");
  tabViews.forEach(v => {
    v.classList.remove("active");
    v.style.display = "none";
  });

  const targetView = document.getElementById(`view-${cleanTab}`);
  if (targetView) {
    targetView.classList.add("active");
    targetView.style.display = "flex";
  }

  // Update Header Titles
  const headerTitle = document.getElementById("page-header-title");
  const headerSubtitle = document.getElementById("page-header-subtitle");

  const headersMap = {
    "overview": { title: "Emergency Response Overview", subtitle: "Real-time roadside incidents and emergency service coordination across NH-47 region" },
    "incidents": { title: "Incidents & Emergency Registry", subtitle: "Comprehensive list of all active and past emergency requests" },
    "cctv": { title: "CCTV Accident Detection", subtitle: "Real-time roadside incidents and emergency service coordination" },
    "notifications": { title: "Incoming Emergency Dispatch Center", subtitle: "Approve, assign ambulances, and coordinate incoming emergency requests" },
    "analytics": { title: "Emergency Response Analytics", subtitle: "Performance metrics and emergency incident response benchmarks" }
  };

  if (headersMap[cleanTab] && headerTitle && headerSubtitle) {
    headerTitle.textContent = headersMap[cleanTab].title;
    headerSubtitle.textContent = headersMap[cleanTab].subtitle;
  }

  if (cleanTab === "overview" && map) {
    setTimeout(() => { try { map.invalidateSize(); } catch(e) {} }, 100);
  }
}

// ===== LEAFLET MAP =====
function initOverviewMap() {
  const mapContainer = document.getElementById("map");
  if (!mapContainer || typeof L === "undefined") return;

  try {
    map = L.map("map", { center: [21.8974, 77.9010], zoom: 13, zoomControl: true });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    // Provider locations are not part of the Firestore provider schema yet,
    // so only incident markers are shown. This avoids presenting fake units.
  } catch (err) {
    console.warn("Map setup error:", err);
  }
}

function renderMapMarkers(incidents, mapInstance) {
  if (!mapInstance || typeof L === "undefined") return;

  // Remove stale incident pins before rendering the current Firestore snapshot.
  Object.values(mapMarkers).forEach(marker => mapInstance.removeLayer(marker));
  mapMarkers = {};

  incidents.forEach(item => {
    if (!item.location || !item.location.lat || !item.location.lng) return;

    const customIcon = L.divIcon({
      className: "custom-leaflet-marker",
      html: `
        <div style="
          background-color: ${getSeverityHex(item.severity)};
          color: white;
          padding: 4px 8px;
          border-radius: 14px;
          font-size: 11px;
          font-weight: 700;
          font-family: Inter, sans-serif;
          box-shadow: 0 3px 8px rgba(0,0,0,0.3);
          border: 2px solid white;
          white-space: nowrap;
        ">
          ${item.request_id || item.id}
        </div>
      `,
      iconSize: [80, 24],
      iconAnchor: [40, 12]
    });

    const marker = L.marker([item.location.lat, item.location.lng], { icon: customIcon }).addTo(mapInstance);
    
    marker.bindPopup(`
      <div style="font-family: Inter, sans-serif; padding: 4px;">
        <strong style="font-size: 13px; color: #0f172a;">${item.request_id || 'Incident'}</strong><br/>
        <span style="font-size: 12px; color: #475569;">${item.service_name || item.service_type}</span><br/>
        <span style="font-size: 11px; color: #64748b;">📍 ${item.location_text || item.address || 'Betul'}</span><br/>
        <button id="popup-btn-${item.id}" style="
          margin-top: 8px; width: 100%; padding: 6px; background: #1d4ed8; color: white; border: none; border-radius: 4px; font-size: 11px; font-weight: 600; cursor: pointer;
        ">Manage Incident</button>
      </div>
    `);

    marker.on('popupopen', () => {
      const btn = document.getElementById(`popup-btn-${item.id}`);
      if (btn) btn.onclick = () => openIncidentModal(item);
    });

    mapMarkers[item.id] = marker;
  });
}

function renderUnitMarkers(units, mapInstance) {
  if (!mapInstance || typeof L === "undefined") return;

  units.forEach(unit => {
    const unitIcon = L.divIcon({
      className: "unit-leaflet-marker",
      html: `
        <div style="
          background-color: ${unit.type === 'ambulance' ? '#22c55e' : '#f97316'};
          color: white;
          padding: 4px 8px;
          border-radius: 14px;
          font-size: 11px;
          font-weight: 700;
          font-family: Inter, sans-serif;
          box-shadow: 0 3px 8px rgba(0,0,0,0.3);
          border: 2px solid white;
        ">
          ${unit.id}
        </div>
      `,
      iconSize: [80, 24],
      iconAnchor: [40, 12]
    });

    const marker = L.marker([unit.location.lat, unit.location.lng], { icon: unitIcon }).addTo(mapInstance);
    marker.bindPopup(`<strong>${unit.name}</strong><br/>Type: ${unit.type}`);
  });
}

// ===== FIRESTORE REAL-TIME LISTENER =====
function setupFirestoreListener() {
  if (!db) return;

  try {
    db.collection("service_requests")
      .onSnapshot((snapshot) => {
        const formattedFirestore = [];
        snapshot.forEach((doc) => {
          const data = doc.data();
          const createdAt = data.created_at?.toDate ? data.created_at.toDate() : new Date(data.created_at || 0);
          const location = normaliseLocation(data.location);
          formattedFirestore.push({
            id: doc.id,
            request_id: data.request_id || `REQ-${doc.id.slice(-4)}`,
            user_name: data.user_name || "Emergency Caller",
            service_type: data.service_type || "ambulance",
            service_name: formatServiceType(data.service_type),
            location_text: data.address || data.location_text || "Live Location (GPS)",
            location,
            time_ago: formatTimeAgo(createdAt),
            createdAt,
            severity: data.severity || (data.service_type === "ambulance" ? "CRITICAL" : "HIGH"),
            status_sub: formatStatusSub(data.status, data.assigned_provider_name),
            status: data.status || "pending",
            assigned_provider_id: data.assigned_provider_id || null,
            assigned_provider_name: data.assigned_provider_name || null,
            is_default: false
          });
        });

        formattedFirestore.sort((a, b) => b.createdAt - a.createdAt);
        // Real user requests and Firebase-seeded demo requests both live in
        // this collection.  Never append browser-only mock incidents.
        liveRequests = formattedFirestore;
        
        updateMetricsCounts(liveRequests);
        renderOverviewIncidentsFeed(liveRequests);
        renderIncidentsTableFeed(liveRequests);
        renderNotificationsDispatchFeed(liveRequests);
        if (map) renderMapMarkers(liveRequests, map);
      }, (error) => {
        console.warn("Firestore listener error:", error);
        showToast("Live incidents could not be read from Firebase. Check Firestore access rules.", "error");
      });

    db.collection("providers").onSnapshot((snapshot) => {
      const providers = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        providers.push({
          id: data.provider_id || doc.id,
          name: data.name || "Unnamed Provider",
          service_type: data.service_type || "",
          status: data.status || "available"
        });
      });

      // Providers are managed in Firestore, including the seeded demo entries.
      liveProviders = providers;
      renderNotificationsDispatchFeed(liveRequests);
      }, (error) => {
        console.warn("Provider listener error:", error);
        showToast("Firebase providers could not be read. Check Firestore access rules.", "error");
    });
  } catch (e) {
    console.warn("Firestore query error:", e);
  }
}

// ===== UI RENDERERS =====

// Overview Feed
function renderOverviewIncidentsFeed(incidents) {
  const container = document.getElementById("incidents-list");
  if (!container) return;

  container.innerHTML = "";

  const activeOnly = incidents.filter(i => i.status !== "completed" && i.status !== "cancelled");

  if (!activeOnly.length) {
    container.innerHTML = '<p class="empty-state">No live incidents are currently in Firestore.</p>';
    return;
  }

  activeOnly.forEach(item => {
    const card = document.createElement("div");
    card.className = "incident-card-item";
    card.dataset.id = item.id;

    const iconInfo = getServiceIconInfo(item.service_type);

    card.innerHTML = `
      <div class="incident-left-group">
        <div class="incident-type-icon ${iconInfo.bgClass}">
          ${iconInfo.symbol}
        </div>
        <div class="incident-info-col">
          <div class="incident-title-row">
            <span class="incident-id-tag">${item.request_id || item.id}</span>
            <span class="incident-name">${item.service_name || item.service_type}</span>
          </div>
          <span class="incident-location-text">📍 ${item.location_text}</span>
        </div>
      </div>

      <div class="incident-right-group">
        <div class="incident-meta-top">
          <span class="incident-time">${item.time_ago}</span>
          <span class="severity-pill ${getSeverityPillClass(item.severity)}">• ${item.severity}</span>
        </div>
        <span class="incident-status-sub">${item.status_sub}</span>
      </div>
    `;

    card.onclick = () => openIncidentModal(item);
    container.appendChild(card);
  });
}

// Incidents Tab Feed
function renderIncidentsTableFeed(incidents) {
  const container = document.getElementById("incidents-table-feed");
  if (!container) return;

  container.innerHTML = "";

  const searchVal = (document.getElementById("inc-search-input")?.value || "").toLowerCase();

  let filtered = incidents.filter(item => {
    if (currentIncFilter === "active") return item.status !== "completed" && item.status !== "cancelled";
    if (currentIncFilter === "completed") return item.status === "completed" || item.status === "cancelled";
    if (currentIncFilter === "ambulance") return item.service_type === "ambulance";
    if (currentIncFilter === "towing") return item.service_type === "towing";
    return true;
  });

  if (searchVal) {
    filtered = filtered.filter(item => 
      (item.request_id || "").toLowerCase().includes(searchVal) ||
      (item.user_name || "").toLowerCase().includes(searchVal) ||
      (item.location_text || "").toLowerCase().includes(searchVal)
    );
  }

  if (!filtered.length) {
    container.innerHTML = '<p class="empty-state">No Firestore incidents match this view.</p>';
    return;
  }

  filtered.forEach(item => {
    const row = document.createElement("div");
    row.className = "inc-row-card";

    const statusBadgeClass = getStatusBadgeClass(item.status);

    row.innerHTML = `
      <div class="inc-row-left">
        <div class="inc-row-id">${item.request_id || item.id}</div>
        <div class="inc-row-details">
          <span class="inc-row-title">${item.service_name} — ${item.user_name}</span>
          <span class="inc-row-meta">📍 ${item.location_text} &bull; ${item.time_ago}</span>
        </div>
      </div>
      <div class="inc-row-right">
        <span class="severity-pill ${getSeverityPillClass(item.severity)}">${item.severity}</span>
        <span class="inc-row-status-badge ${statusBadgeClass}">${formatStatusBadgeText(item.status)}</span>
        <button class="btn-primary" style="padding: 6px 12px; font-size: 0.75rem;" id="manage-row-${item.id}">Manage</button>
      </div>
    `;

    container.appendChild(row);

    const btnManage = document.getElementById(`manage-row-${item.id}`);
    if (btnManage) btnManage.onclick = () => openIncidentModal(item);
  });
}

// Notifications Dispatch Approval Feed
function renderNotificationsDispatchFeed(incidents) {
  const container = document.getElementById("notifications-feed-list");
  if (!container) return;

  container.innerHTML = "";

  let filtered = incidents.filter(item => {
    if (currentNotifFilter === "pending") return item.status === "pending";
    if (currentNotifFilter === "ambulance") return item.service_type === "ambulance";
    if (currentNotifFilter === "towing") return item.service_type === "towing";
    return true;
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="empty-state">No live service requests are currently in Firestore.</p>';
    return;
  }

  filtered.forEach(item => {
    const card = document.createElement("div");
    const borderClass = item.severity === "CRITICAL" ? "card-border-red" : (item.service_type === "ambulance" ? "card-border-orange" : "card-border-yellow");
    card.className = `notif-card ${borderClass}`;

    const iconSymbol = item.service_type === "ambulance" ? "🚑" : "🚜";

    card.innerHTML = `
      <div class="notif-card-icon">${iconSymbol}</div>
      <div class="notif-card-content">
        <div class="notif-title-line">
          <strong class="notif-title">${item.request_id}: Emergency Request by ${item.user_name}</strong>
          <span class="notif-time">${item.time_ago} <span class="unread-dot"></span></span>
        </div>
        <p class="notif-subtext">Service: <strong>${item.service_name}</strong> &bull; Location: 📍 ${item.location_text} &bull; Status: <strong style="color:#1d4ed8;">${item.status.toUpperCase()}</strong></p>

        <div class="notif-card-actions">
          <select id="notif-provider-select-${item.id}" class="provider-select-inline">
            ${providerOptions(item.service_type, item.assigned_provider_id)}
          </select>
          <button class="btn-notif-action btn-notif-approve" id="approve-btn-${item.id}">✓ APPROVE & ASSIGN</button>
          <button class="btn-notif-action btn-notif-enroute" id="enroute-btn-${item.id}">🚑 EN ROUTE</button>
          <button class="btn-notif-action btn-notif-reject" id="reject-btn-${item.id}">✕ REJECT</button>
          <button class="btn-notif-action btn-notif-complete" id="complete-btn-${item.id}">✔ COMPLETED</button>
        </div>
      </div>
    `;

    container.appendChild(card);

    const btnApprove = document.getElementById(`approve-btn-${item.id}`);
    const btnEnroute = document.getElementById(`enroute-btn-${item.id}`);
    const btnReject = document.getElementById(`reject-btn-${item.id}`);
    const btnComplete = document.getElementById(`complete-btn-${item.id}`);
    const selectProvider = document.getElementById(`notif-provider-select-${item.id}`);

    if (btnApprove) {
      btnApprove.onclick = () => {
        handleStatusUpdate(item, "accepted", selectProvider?.value);
      };
    }
    if (btnEnroute) {
      btnEnroute.onclick = () => {
        handleStatusUpdate(item, "en_route", selectProvider?.value);
      };
    }
    if (btnReject) {
      btnReject.onclick = () => {
        handleStatusUpdate(item, "reassigned", selectProvider?.value);
      };
    }
    if (btnComplete) {
      btnComplete.onclick = () => {
        handleStatusUpdate(item, "completed", "Resolved");
      };
    }
  });
}

function updateMetricsCounts(incidents) {
  const activeCountEl = document.getElementById("metric-active-count");
  const criticalCountEl = document.getElementById("metric-critical-count");
  const headerCriticalEl = document.getElementById("critical-count-text");

  const active = incidents.filter(i => i.status !== "completed" && i.status !== "cancelled").length;
  const critical = incidents.filter(i => i.severity === "CRITICAL" && i.status !== "completed").length;

  if (activeCountEl) activeCountEl.textContent = active;
  if (criticalCountEl) criticalCountEl.textContent = critical;
  if (headerCriticalEl) headerCriticalEl.textContent = `${critical} Critical`;
}

// ===== CCTV ACCIDENT DETECTION HANDLERS =====
function setupCCTVHandlers() {
  const btnVerify = document.getElementById("btn-verify-incident");
  if (!btnVerify) return;

  btnVerify.addEventListener("click", async () => {
    btnVerify.disabled = true;
    btnVerify.textContent = "Creating Incident...";

    let reqId = "INC-" + Date.now().toString().slice(-4);

    if (db) {
      try {
        await db.collection("service_requests").add({
          request_id: reqId,
          user_id: "cctv_ai_agent",
          user_name: "CCTV AI Detection (CAM-042)",
          service_type: "ambulance",
          location: { lat: 21.8985, lng: 77.9030 },
          address: "NH-47, KM 148, Betul",
          severity: "CRITICAL",
          status: "pending",
          is_demo: true,
          created_at: firebase.firestore.FieldValue.serverTimestamp()
        });
      } catch (e) {
        console.warn("Firestore add error:", e);
      }
    }

    btnVerify.disabled = false;
    btnVerify.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
      <span>Verify Incident</span>
    `;

    showToast(`Incident verified & added: ${reqId}!`, "success");
    setTimeout(() => switchTab("notifications"), 1000);
  });
}

// Incidents Tab Filters
function setupIncidentsFilters() {
  const filterBtns = document.querySelectorAll(".incidents-filter-pills .inc-filter-btn");
  filterBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      filterBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentIncFilter = btn.dataset.incFilter;
      renderIncidentsTableFeed(liveRequests);
    });
  });

  const searchInput = document.getElementById("inc-search-input");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      renderIncidentsTableFeed(liveRequests);
    });
  }
}

// Notifications Filters
function setupNotificationsFilters() {
  const filterPills = document.querySelectorAll(".notifications-header-row .filter-pill");
  filterPills.forEach(pill => {
    pill.addEventListener("click", () => {
      filterPills.forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      currentNotifFilter = pill.dataset.filter;
      renderNotificationsDispatchFeed(liveRequests);
    });
  });

  const btnMarkRead = document.getElementById("btn-mark-all-read");
  if (btnMarkRead) {
    btnMarkRead.onclick = () => {
      document.querySelectorAll(".unread-dot").forEach(dot => dot.remove());
      const badge = document.getElementById("nav-notif-count");
      if (badge) badge.textContent = "0";
      showToast("All notifications marked as read", "success");
    };
  }
}

// ===== INCIDENT ACTION MODAL HANDLER =====
function openIncidentModal(item) {
  const modal = document.getElementById("incident-modal");
  const modalTitle = document.getElementById("modal-title");
  const modalBody = document.getElementById("modal-body");

  if (!modal || !modalBody) return;

  modalTitle.textContent = `${item.request_id || 'Incident'} — ${item.service_name || item.service_type}`;

  modalBody.innerHTML = `
    <div style="background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
      <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
        <span style="font-weight: 700; color: #0f172a;">Caller Name:</span>
        <span style="color: #334155;">${item.user_name || 'Pushkar'}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
        <span style="font-weight: 700; color: #0f172a;">Service Requested:</span>
        <span style="color: #334155; text-transform: capitalize;">${item.service_type}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
        <span style="font-weight: 700; color: #0f172a;">Current Status:</span>
        <span style="font-weight: 700; color: #1d4ed8; text-transform: uppercase;">${item.status}</span>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span style="font-weight: 700; color: #0f172a;">Location:</span>
        <span style="color: #334155;">${item.location_text}</span>
      </div>
    </div>

    <div class="modal-form-group">
      <label>Assign Response Unit / Provider</label>
      <select id="modal-provider-select" class="modal-select">
        ${providerOptions(item.service_type, item.assigned_provider_id)}
      </select>
    </div>

    <div class="modal-actions-row">
      <button class="btn-modal-action btn-accept" id="btn-action-accept">ACCEPT & ASSIGN</button>
      <button class="btn-modal-action btn-reject" id="btn-action-reject">REJECT (REASSIGN)</button>
    </div>

    <div class="modal-actions-row" style="margin-top: 6px;">
      <button class="btn-modal-action btn-enroute" id="btn-action-enroute">MARK EN ROUTE</button>
      <button class="btn-modal-action btn-complete" id="btn-action-complete">MARK COMPLETED</button>
    </div>
  `;

  modal.classList.add("show");

  document.getElementById("btn-action-accept").onclick = () => handleStatusUpdate(item, "accepted");
  document.getElementById("btn-action-reject").onclick = () => handleStatusUpdate(item, "reassigned");
  document.getElementById("btn-action-enroute").onclick = () => handleStatusUpdate(item, "en_route");
  document.getElementById("btn-action-complete").onclick = () => handleStatusUpdate(item, "completed");
}

async function handleStatusUpdate(item, newStatus, providerId = null) {
  const providerSelect = document.getElementById("modal-provider-select");
  const selectedProviderId = providerId || providerSelect?.value || item.assigned_provider_id || null;
  const provider = liveProviders.find(p => p.id === selectedProviderId);
  const providerName = provider?.name || item.assigned_provider_name || "Unassigned provider";
  const modal = document.getElementById("incident-modal");

  if (!db) {
    showToast("Unable to update: Firebase is not available.", "error");
    return;
  }

  if (!selectedProviderId && newStatus !== "completed") {
    showToast("Add a matching provider in Firestore before assigning this request.", "error");
    return;
  }

  try {
    await db.collection("service_requests").doc(item.id).update({
      status: newStatus,
      assigned_provider_id: selectedProviderId,
      assigned_provider_name: providerName,
      updated_at: firebase.firestore.FieldValue.serverTimestamp()
    });
    showToast(`Firestore updated: Request status changed to '${newStatus}'`, "success");
  } catch (e) {
    console.warn("Firestore update error:", e);
    showToast("Firebase could not save the update.", "error");
    return;
  }

  // Update local state for instant responsiveness
  item.status = newStatus;
  item.assigned_provider_name = providerName;
  item.status_sub = formatStatusSub(newStatus, providerName);
  
  renderOverviewIncidentsFeed(liveRequests);
  renderIncidentsTableFeed(liveRequests);
  renderNotificationsDispatchFeed(liveRequests);
  updateMetricsCounts(liveRequests);
  
  showToast(`Updated incident status to '${newStatus}'`, "success");

  if (modal) modal.classList.remove("show");
}

// ===== GENERAL EVENT LISTENERS =====
function setupEventListeners() {
  const closeBtn = document.getElementById("modal-close-btn");
  const modal = document.getElementById("incident-modal");

  if (closeBtn && modal) {
    closeBtn.onclick = () => modal.classList.remove("show");
    modal.onclick = (e) => {
      if (e.target === modal) modal.classList.remove("show");
    };
  }

  const signOutBtn = document.getElementById("signout-btn");
  if (signOutBtn) {
    signOutBtn.onclick = () => {
      localStorage.removeItem("saarthi_user_role");
      window.location.href = "index.html";
    };
  }
}

// ===== UTILITIES =====
function getSeverityHex(severity) {
  switch (severity) {
    case "CRITICAL": return "#ef4444";
    case "HIGH": return "#f97316";
    case "MEDIUM": return "#eab308";
    default: return "#3b82f6";
  }
}

function getSeverityPillClass(severity) {
  switch (severity) {
    case "CRITICAL": return "pill-critical";
    case "HIGH": return "pill-high";
    case "MEDIUM": return "pill-medium";
    default: return "pill-low";
  }
}

function getStatusBadgeClass(status) {
  switch (status) {
    case "pending": return "badge-status-pending";
    case "assigned": return "badge-status-assigned";
    case "accepted": return "badge-status-accepted";
    case "en_route": return "badge-status-enroute";
    case "completed": return "badge-status-completed";
    default: return "badge-status-pending";
  }
}

function formatStatusBadgeText(status) {
  if (status === "pending") return "Pending";
  if (status === "assigned") return "Assigned";
  if (status === "accepted") return "Accepted";
  if (status === "en_route") return "En Route";
  if (status === "reassigned") return "Reassigned";
  if (status === "completed") return "Completed";
  return status;
}

function getServiceIconInfo(serviceType) {
  if (serviceType === "ambulance") return { symbol: "🚑", bgClass: "icon-bg-red" };
  if (serviceType === "towing") return { symbol: "🚜", bgClass: "icon-bg-orange" };
  return { symbol: "⚠️", bgClass: "icon-bg-yellow" };
}

function formatServiceType(type) {
  if (type === "ambulance") return "Medical Emergency";
  if (type === "towing") return "Vehicle Breakdown";
  return "Emergency Request";
}

function normaliseLocation(location) {
  if (!location) return null;
  // Firestore may return a plain object or a GeoPoint.
  const lat = Number(location.lat ?? location.latitude);
  const lng = Number(location.lng ?? location.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

function formatTimeAgo(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Just now";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function providerOptions(serviceType, selectedId) {
  const matching = liveProviders.filter(provider =>
    provider.status !== "unavailable" && (!serviceType || provider.service_type === serviceType)
  );
  if (!matching.length) {
    return '<option value="">No matching Firebase provider available</option>';
  }
  return matching.map(provider =>
    `<option value="${provider.id}" ${provider.id === selectedId ? "selected" : ""}>${provider.name}</option>`
  ).join("");
}

function formatStatusSub(status, providerName) {
  if (status === "accepted") return `Accepted by ${providerName || 'Provider'}`;
  if (status === "assigned") return `Towing Dispatched`;
  if (status === "en_route") return `Ambulance En Route`;
  if (status === "reassigned") return `Reassigned to Backup`;
  if (status === "completed") return `Incident Resolved`;
  return "Awaiting Ambulance";
}

function showToast(message, type = "info") {
  const existing = document.querySelector(".toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add("show"));

  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}
