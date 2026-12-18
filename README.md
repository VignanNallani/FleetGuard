# FleetGuard — Journey Risk Monitoring System

**FleetGuard** is a complete, runnable educational prototype demonstrating how GPS location and speed telemetry can be processed in real time to detect hazard-zone approaches, geofence crossings, zone-specific speed violations, and downstream enterprise webhook notifications.

> **Important Disclaimer:**  
> This is an **independent educational prototype** inspired by publicly documented Sensel Fleet Smart Journey Risk Management concepts. It is **not** Sensel's actual software, is **not connected to Sensel hardware or production services**, and must **not** be represented as an official Sensel integration. All GPS coordinates, vehicle routes, and ERP webhook deliveries are simulated locally in memory.

---

## 1. Business Problem

A logistics operator transporting hazardous cargo (such as industrial solvents and compressed gases) requires continuous operational visibility across designated transit corridors:

- Tracking vehicles along planned routes in real time.
- Warning operators when a hazardous cargo vehicle approaches a sensitive or restricted hazard zone.
- Recording exact hazard-zone entry and exit transitions.
- Enforcing zone-specific speed limits **only while a vehicle is inside the hazard zone**.
- Preventing alert fatigue by deduplicating repeated telemetry inside the same state and filtering minor GPS boundary jitter.
- Forwarding actionable safety events to downstream enterprise systems (simulated locally via an ERP webhook sink).

---

## 2. Product Inspiration & Project Scope

### Inspiration
Inspired by Journey Risk Management workflows commonly used in commercial fleet telematics (including publicly documented Sensel Fleet Smart Journey Risk Management capabilities), where raw telemetry is transformed into geofence alerts, speed-compliance exceptions, and dispatch notifications.

### Scope
- **Included:** Express REST API, telemetry payload validation, Haversine distance engine, stateful geofence risk engine (`OUTSIDE` → `APPROACHING` → `INSIDE` → `EXITED`) with hysteresis and violation deduplication, deterministic two-vehicle simulator, local simulated ERP webhook endpoint (`POST /api/webhooks/erp`), self-contained SVG route dashboard, and automated unit + HTTP integration tests.
- **Excluded (by design for MVP):** External databases, Docker, React/TypeScript build tooling, paid mapping APIs, authentication, live GPS hardware feeds, and real external ERP connections.

---

## 3. Architecture Diagram

```text
+-------------------------------------------------------------------+
|                   Browser Dashboard (public/)                     |
|  index.html • styles.css • app.js (SVG Route Map + Live Tables)   |
+---------------------------------+---------------------------------+
                                  | HTTP Poll (1s) & Control Actions
                                  v
+-------------------------------------------------------------------+
|                 Express REST API (src/app.js)                     |
|  /api/telemetry  /api/vehicles  /api/events  /api/zones           |
|  /api/simulation/{start,stop,reset,demo,status}                   |
|  /api/webhooks/erp  /api/webhooks/received  /api/health           |
+--------+-----------------------------+-------------------+--------+
         |                             |                   |
         v                             v                   v
+--------------------+    +------------------------+   +--------------------+
| Simulation Service |    |   Telemetry Service    |   |  Webhook Sink      |
| (Deterministic     +--->| (Validation + State)   |   |  POST /webhooks/erp|
|  TRUCK-001 & 002)  |    +-----------+------------+   |  (Loop-safe store) |
+--------------------+                |                +---------^----------+
                                      v                          |
                         +------------------------+              |
                         |  Risk Engine Service   |              |
                         |  - Haversine Distance  |              |
                         |  - Hysteresis (40 m)   |              |
                         |  - Speed Limit inside  |              |
                         +-----------+------------+              |
                                     |                           |
                                     v                           |
                         +------------------------+              |
                         |     Event Service      +--------------+
                         | (In-memory alerts +    |  HTTP POST +
                         |  delivery status)      |  Loop Guard
                         +------------------------+
```

---

## 4. Technology Stack

- **Backend:** Node.js (v22+), Express.js, JavaScript (CommonJS), REST JSON APIs
- **Frontend:** HTML5, CSS3, Vanilla JavaScript, self-contained SVG map projection
- **Testing:** Node.js built-in test runner (`node --test`) and `node:assert/strict`
- **Storage:** In-memory JavaScript data structures (zero database setup required)

---

## 5. Folder Structure

```text
Sensel-Fleet-Monitor/
├── package.json
├── README.md
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── src/
│   ├── app.js
│   ├── server.js
│   ├── config/
│   │   └── zones.js
│   ├── routes/
│   │   ├── events.routes.js
│   │   ├── simulation.routes.js
│   │   └── telemetry.routes.js
│   ├── services/
│   │   ├── event.service.js
│   │   ├── risk-engine.service.js
│   │   ├── simulation.service.js
│   │   ├── telemetry.service.js
│   │   └── webhook.service.js
│   └── utils/
│       ├── geo.js
│       └── validation.js
└── tests/
    ├── api.test.js
    ├── geo.test.js
    └── risk-engine.test.js
```

---

## 6. Installation & Running (PowerShell)

### Prerequisites
- Node.js `v18+` (verified on `v22.22.2`)
- npm `v9+` (verified on `10.9.7`)

### Install Dependencies
```powershell
npm install
```

### Start the Server
```powershell
npm start
```
The server starts on **`http://127.0.0.1:3000`** (configurable via `PORT` and `HOST` environment variables).

### Run the Test Suite
```powershell
npm test
```

---

## 7. Fictional Hazard Zone & Risk Engine Rules

Configured in `src/config/zones.js` using a fictional Bengaluru demonstration corridor:

- **Zone ID:** `HZ-001`
- **Zone Name:** `Peenya Chemical Depot Corridor (Demo)`
- **Center Coordinates:** `12.9850, 77.6100`
- **Zone Radius:** `600 m`
- **Approach Threshold:** `500 m` beyond radius (`<= 1,100 m` from center)
- **Hysteresis Buffer:** `40 m` (prevents GPS jitter near boundaries from causing duplicate crossings, and prevents exiting vehicles from firing false `ZONE_APPROACH` alerts while leaving)
- **Maximum Permitted Speed (inside zone only):** `30 km/h`

### State Transitions & Events
1. `OUTSIDE` → `APPROACHING` (`<= 1100 m`): Emits `ZONE_APPROACH`
2. `APPROACHING` → `INSIDE` (`<= 600 m`): Emits `ZONE_ENTER`
3. `INSIDE` and `speed_kmh > 30`: Emits `SPEED_VIOLATION` (deduplicated while continuously speeding; resets if vehicle slows to `<= 30 km/h` so a later violation fires normally)
4. `INSIDE` → `EXITED` (`> 640 m`): Emits `ZONE_EXIT`
5. `EXITED` → `OUTSIDE` (`> 1140 m`): Clears exit state silently for future journeys

---

## 8. API Documentation

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service health check and simulation disclaimer |
| `GET` | `/api/vehicles` | Live vehicle snapshots, overview KPIs, and breadcrumb trails |
| `GET` | `/api/events` | Safety events (`?vehicle_id=`, `?event_type=`, `?limit=`) with webhook status |
| `GET` | `/api/zones` | Configured hazard zones |
| `GET` | `/api/webhooks/received` | Payloads captured by the simulated local ERP endpoint |
| `GET` | `/api/simulation/status` | Current simulation status, step counter, and route waypoints |
| `POST` | `/api/telemetry` | Ingest and validate a vehicle GPS + speed telemetry message |
| `POST` | `/api/simulation/start` | Start live step-by-step deterministic playback (`1.2s` per step) |
| `POST` | `/api/simulation/stop` | Pause live simulation playback |
| `POST` | `/api/simulation/reset` | Reset vehicles, events, and webhook history to step 0 |
| `POST` | `/api/simulation/demo` | Execute the complete 13-step deterministic demo scenario end-to-end |
| `POST` | `/api/webhooks/erp` | **Simulated ERP Webhook Sink** (returns `202 Accepted`, loop-safe) |

### Sample Payloads

#### 1. `POST /api/telemetry` (Valid Request)
```json
{
  "vehicle_id": "TRUCK-001",
  "driver_name": "Driver A",
  "latitude": 12.9716,
  "longitude": 77.5946,
  "speed_kmh": 45,
  "timestamp": "2026-12-18T10:15:30Z"
}
```

#### 2. `POST /api/telemetry` (Validation Error — HTTP `400`)
```json
{
  "error": "ValidationError",
  "message": "Invalid telemetry payload.",
  "details": [
    "latitude must be between -90 and 90 degrees.",
    "speed_kmh must be non-negative (>= 0)."
  ]
}
```

#### 3. Simulated ERP Webhook Payload (`POST /api/webhooks/erp`)
```json
{
  "webhook_delivery_id": "DLV-0003",
  "simulated_erp_integration": true,
  "integration_note": "Simulated local ERP webhook integration — not an actual ERP system.",
  "event_id": "EVT-0003",
  "event_type": "SPEED_VIOLATION",
  "severity": "CRITICAL",
  "vehicle_id": "TRUCK-001",
  "driver_name": "Raghav Menon",
  "zone_id": "HZ-001",
  "zone_name": "Peenya Chemical Depot Corridor (Demo)",
  "speed_kmh": 48,
  "speed_limit_kmh": 30,
  "distance_meters": 0,
  "coordinates": { "latitude": 12.985, "longitude": 77.61 },
  "timestamp": "2026-12-18T10:01:00.000Z",
  "message": "TRUCK-001 exceeded speed limit in \"Peenya Chemical Depot Corridor (Demo)\": 48 km/h > 30 km/h.",
  "_dispatched": true
}
```

### PowerShell API Examples
```powershell
# Check service health
Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/health" -Method Get

# Run the complete demonstration scenario
Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/simulation/demo" -Method Post

# Send custom telemetry
$body = @{
  vehicle_id = "TRUCK-003"
  driver_name = "Kiran Nair"
  latitude = 12.9850
  longitude = 77.6100
  speed_kmh = 48
  timestamp = (Get-Date).ToUniversalTime().ToString("o")
} | ConvertTo-Json

Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/telemetry" -Method Post -ContentType "application/json" -Body $body

# Reset simulation
Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/simulation/reset" -Method Post
```

---

## 9. Demonstration Instructions

1. Run `npm start` and open `http://127.0.0.1:3000` in your browser.
2. Observe the baseline state: `TRUCK-001` and `TRUCK-002` both start `OUTSIDE` (`NORMAL` green status), `0` safety events.
3. Click **Start** to watch live step-by-step playback (or **Run Demo Scenario** for instant full-sequence execution):
   - **Steps 0–1:** `TRUCK-001` travels outside the zone (`OUTSIDE`).
   - **Steps 2–3:** `TRUCK-001` enters the 1,100 m approach ring → status turns **Amber** (`APPROACHING`) and generates `ZONE_APPROACH`.
   - **Steps 4–5:** `TRUCK-001` enters `HZ-001` at 26–28 km/h (below 30 km/h limit) → generates `ZONE_ENTER`.
   - **Steps 6–7:** `TRUCK-001` accelerates to 48 km/h and 52 km/h → status turns **Red** (`CRITICAL`), generating exactly one `SPEED_VIOLATION` (deduplicated on step 7).
   - **Step 8:** `TRUCK-001` slows down to 24 km/h → violation clears while remaining inside.
   - **Steps 9–12:** `TRUCK-001` exits `HZ-001` → generates `ZONE_EXIT` and returns to `NORMAL` status, without triggering a false approach alert on exit.
   - **Throughout:** `TRUCK-002` travels safely along the eastern bypass corridor (`OUTSIDE`, `NORMAL`, 0 events).
4. Inspect **Safety Alerts & Event Log** and **Simulated ERP Webhook Sink** to verify `DELIVERED (202)` status on all 4 events.
5. Click **Reset** to restore the baseline state cleanly.

---

## 10. Limitations & Future Improvements

### Known Limitations
- **In-Memory Persistence:** All vehicle snapshots, events, and webhook logs reset when the Node.js process restarts.
- **Single-Instance Simulation:** Designed as a single-process MVP; horizontal scaling would require shared state.
- **Simulated Inputs & Outputs:** GPS coordinates and ERP webhook receipts are simulated locally.
- **Polling UI:** Dashboard polls backend REST endpoints every 1 second rather than using WebSockets/SSE.

### Future Improvements
- Persistent time-series storage (e.g., PostgreSQL + PostGIS) for historical trip replay.
- Polygon geofences (beyond circular radius) and directional corridor matching.
- WebSocket / Server-Sent Events (SSE) push updates for sub-second fleet map rendering.
- Authenticated webhook signing (HMAC-SHA256) and retry queues with exponential backoff.
- Multi-zone overlapping priority rules and driver scorecard analytics.
