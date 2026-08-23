# Service Request Integration — Shared Spec

**Purpose of this doc:** This is the single source of truth for how the
User App (Pushkar) and the Admin Dashboard (teammate) talk to each other
through Firebase Firestore. Both sides build independently against this
doc. If either side needs to change a field name or status value, it
must be updated HERE first and confirmed with the other person before
changing code — do not improvise field names locally.

---

## 1. The Story / What We're Building

We are building a two-sided emergency/roadside-assistance platform for
a hackathon demo:

- **User App** (mobile, built by Pushkar): lets a user request help —
  ambulance or towing — either from live demo simulation cards or from
  real static operator listings (Indore towing data, already built).
- **Admin Dashboard** (web, built by teammate): lets a "provider"
  (hospital / towing operator, played by teammate at demo time) see
  incoming requests in real time and Accept / Reject them. Also hosts a
  separate CCTV accident-detection AI feature (unrelated to this
  request flow — kept fully separate).

**What we are NOT doing for this hackathon:** no real phone calls to
real ambulances, no real dispatch, no production deployment. Everything
in the demo flow is simulated through Firestore documents flagged
`is_demo: true`.

**The live demo we're building toward:**
1. User taps a "Demo Ambulance Request" card on the phone.
2. Request appears instantly on teammate's laptop (admin dashboard).
3. Teammate clicks **Reject** → phone shows "Reassigning..." → a new
   provider is auto-assigned → phone updates to the new provider.
4. Teammate clicks **Accept** on the new assignment → phone shows
   "Accepted, ETA X mins."
5. User taps **Cancel** → dashboard reflects cancellation instantly.
6. Below the demo cards, the app also shows real static operator data
   (Indore towing contacts) — unrelated to Firestore, just informational
   cards with Call/WhatsApp buttons.

This proves the full request → assign → reassign → accept/reject →
cancel loop live, without needing any real backend logic beyond
Firestore's built-in real-time sync.

---

## 2. Architecture

- **Database:** Firebase Firestore (same project as the existing Sahay
  backend — do NOT create a new Firebase project).
- **No custom backend server needed.** Both apps read/write directly to
  Firestore using the Firebase SDK (Flutter/Dart SDK for the user app,
  Web SDK for the admin dashboard).
- **Real-time sync:** both sides use Firestore's `onSnapshot()` /
  `addSnapshotListener()` — never polling.
- Reassignment logic (on reject) can live as simple client-side code on
  either side for now — no Cloud Functions required for the hackathon.

---

## 3. Firestore Collections

Two collections. Both are created automatically the first time a
document is written to them — no manual "create collection" step
needed in code. `providers` should be seeded manually via the Firebase
Console since it's static one-time data (2-3 dummy entries).

### 3.1 `service_requests`

One collection handles every service type via the `service_type`
field — do not create separate collections per service.

```json
{
  "request_id": "req_001",
  "user_id": "user_123",
  "user_name": "Pushkar",
  "service_type": "ambulance",
  "status": "pending",
  "location": { "lat": 22.7196, "lng": 75.8577 },
  "assigned_provider_id": null,
  "assigned_provider_name": null,
  "is_demo": true,
  "escalation_count": 0,
  "created_at": "server_timestamp",
  "updated_at": "server_timestamp"
}
```

**`service_type` allowed values:** `"ambulance"` | `"towing"`

**`status` allowed values (exact spelling — do not improvise synonyms):**
`"pending"` | `"assigned"` | `"accepted"` | `"rejected"` |
`"reassigned"` | `"en_route"` | `"completed"` | `"cancelled"`

**Field ownership — who is allowed to write which field:**
| Field | Written by |
|---|---|
| `request_id`, `user_id`, `user_name`, `service_type`, `location`, `is_demo`, `created_at` | User App only (on creation, never changed after) |
| `status`, `assigned_provider_id`, `assigned_provider_name`, `escalation_count`, `updated_at` | Admin Dashboard (except `status: "cancelled"`, which User App sets) |

### 3.2 `providers`

Static seed data, entered manually in Firebase Console. 2-3 entries is enough for the demo.

```json
{
  "provider_id": "provider_001",
  "name": "City Hospital",
  "service_type": "ambulance",
  "status": "available",
  "is_demo": true
}
```

Suggested seed set:
- `provider_001` — City Hospital — ambulance
- `provider_002` — Backup Hospital — ambulance
- `provider_003` — Speedy Towing Co. — towing

---

## 4. Event-by-Event Signal Reference

### 4.1 User creates a request (User App → Firestore)
Creates a **new document** in `service_requests` with the shape in 3.1,
`status: "pending"`, `assigned_provider_id: null`.

### 4.2 Admin dashboard listens for incoming requests
Query: `is_demo == true AND status == "pending"`
(and separately: `assigned_provider_id == currentProviderId` for
requests already routed to them). Reads the same document shape as 3.1.

### 4.3 Admin accepts or rejects (Admin → Firestore, partial `update()`)
This patches the existing document — it is NOT a new document.

```json
{
  "status": "accepted",
  "assigned_provider_id": "provider_001",
  "assigned_provider_name": "City Hospital",
  "updated_at": "server_timestamp"
}
```
(or `"status": "rejected"` with the same provider fields, to record who rejected it)

### 4.4 Reassignment (on reject)
```json
{
  "status": "reassigned",
  "assigned_provider_id": "provider_002",
  "assigned_provider_name": "Provider 2",
  "escalation_count": 1,
  "updated_at": "server_timestamp"
}
```

### 4.5 User cancels (User App → Firestore, partial `update()`)
```json
{ "status": "cancelled", "updated_at": "server_timestamp" }
```

### 4.6 User App listens for live status
Listens on `service_requests/{request_id}` via `onSnapshot`. Every
field change above (status, provider name) should trigger a UI update
automatically.

---

## 5. What Each Side Builds

### User App (Pushkar / Codex)
- Demo request cards (Ambulance / Towing) → write new doc per 4.1
- Live status tracker UI → listens per 4.6, renders status changes
- Cancel button → writes per 4.5
- Existing static operator cards (Indore JSON data) stay untouched, no Firestore involvement

### Admin Dashboard (teammate / Antigravity)
- Incoming requests panel → listens per 4.2
- Accept / Reject buttons → writes per 4.3
- Reassignment trigger on reject → writes per 4.4
- Progress buttons (En Route / Completed) → update `status` further
- CCTV AI feature — completely separate page/tab, no shared data with this flow

---

## 6. Before Writing Any UI Code — Do This First

1. Confirm which Firebase project/config both of you are pointing at (same project as Sahay).
2. Do a joint smoke test: Person A writes a dummy `service_requests` doc from their side. Person B confirms their listener picks it up and every field reads correctly. Person B updates `status`. Person A confirms it updates live on their side.
3. Only after that round-trip works, start building UI in parallel.
