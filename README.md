# QueueLess — Smart Token & Waiting Time System

QueueLess is a full-stack, modern, Docker-ready digital queue management web application built for hospitals, banks, clinics, and service centres. Customers generate digital tokens and track live waiting-time estimates from anywhere, while administrators manage service-specific queues, call tokens, and configure average service times in real time.

---

## Problem Statement

Traditional physical queues lead to overcrowding, long waits, manual tracking errors, and customer frustration. Customers have no visibility into how many people are ahead of them or how long they will wait.

## Project Objectives

- Replace physical waiting lines with unique digital tokens per service.
- Calculate and dynamically update estimated waiting times based on live queue length and configurable service durations.
- Give administrators a centralized, authenticated dashboard to call, complete, skip, and monitor tokens per service.
- Persist all records reliably in SQLite with transactional safety against duplicate token numbers.
- Provide a clean, production-ready Docker Compose deployment accessible at `http://localhost:3000`.

---

## Features

### Customer Module
- Modern welcome screen with live service queue overview cards.
- Token generation form with service selection, full name, and optional phone number.
- Instant digital **Token Pass Card** displaying unique token number (copyable), selected service, current serving token, customers ahead, estimated waiting time, creation time, status badge, and visual progress bar.
- Dedicated **Track Token** page to look up any token by number (with recent token chips).
- **Live Display Board** wallboard showing all active counters, now-serving token, and upcoming tokens.
- Automatic real-time polling every **5 seconds** with manual refresh controls.

### Admin Dashboard
- Protected **Admin Portal** with password hashing and signed bearer token authentication.
- Responsive sidebar layout (**Queue Overview**, **Live Queue**, **Services & Timing**).
- Real-time KPI cards: **Total Tokens Today**, **Currently Waiting**, **Currently Serving**, **Completed**, and **Skipped**.
- Per-service **Counter Controls** enforcing **at most one `SERVING` token per service at a time**.
- Filterable, searchable **Live Queue Management Table** with inline **Call Next**, **Mark Completed**, **Skip Token**, and **Refresh Queue** actions.
- **Services & Timing Manager** to configure `average_service_time` per service (instant wait-time recalculation), pause/activate services, and create new services.
- Masked phone numbers in admin views; phone numbers are never exposed on public endpoints.

### Smart Waiting Time Calculation
```
Estimated Waiting Time = Number of Customers Ahead × Average Service Time
```
- Default average service time: **4 minutes** (configurable per service by admin, 1–180 min).
- Includes the currently `SERVING` customer in `customers_ahead` for accurate real-world estimates.
- Updates automatically whenever a token is generated, called, completed, skipped, or when average service time changes.
- Clearly labeled as an estimate across the UI.

---

## Technology Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 18, Vite 6, JavaScript, HTML5, CSS3, Lucide React |
| Backend | Python 3.12, Flask 3.1, Flask-CORS, Gunicorn, Werkzeug |
| Database | SQLite 3 (WAL mode, foreign keys, `BEGIN IMMEDIATE` transactions) |
| Web Server / Proxy | Nginx 1.27 Alpine |
| Containerization | Docker & Docker Compose |
| Version Control | Git / GitHub |

---

## Architecture

```
Browser (http://localhost:3000)
          │
          ▼
┌──────────────────────────────┐
│  Nginx Frontend Container    │  (Port 3000 → 80)
│  - Serves React Vite bundle  │
│  - Proxies /api/* → backend  │
└──────────────┬───────────────┘
               │  Docker internal network (queueless-net)
               ▼
┌──────────────────────────────┐
│  Flask + Gunicorn Backend    │  (Internal Port 5000)
│  - REST API & Auth           │
│  - Smart Wait Calculations   │
└──────────────┬───────────────┘
               │  Named Docker Volume (queueless_data)
               ▼
┌──────────────────────────────┐
│  SQLite Database             │  (/app/data/queueless.db)
│  - services, customers,      │
│    tokens, admins            │
└──────────────────────────────┘
```

---

## Database Structure

- **`services`**: `id`, `service_name` (UNIQUE), `service_code` (UNIQUE), `description`, `average_service_time` (DEFAULT 4), `is_active`, `created_at`
- **`customers`**: `id`, `name`, `phone`, `created_at`
- **`tokens`**: `id`, `token_number` (UNIQUE), `customer_id` (FK → `customers.id`), `service_id` (FK → `services.id`), `service`, `sequence_number`, `queue_date`, `status` (`WAITING` | `SERVING` | `COMPLETED` | `SKIPPED`), `created_at`, `called_at`, `completed_at`
- **`admins`**: `id`, `username` (UNIQUE), `password_hash`, `full_name`, `role`, `created_at`

Tables, indexes, default services (`GEN`, `BNK`, `PHM`, `LAB`, `SUP`), and the initial admin account are created automatically on startup. Concurrent token requests use `BEGIN IMMEDIATE` transactions plus `UNIQUE(service_id, sequence_number)` constraints to guarantee zero duplicates.

---

## Project Structure

```
QueueLess/
  frontend/
    src/
      components/
        AdminSidebar.jsx
        EmptyState.jsx
        LoadingSpinner.jsx
        Modal.jsx
        Navbar.jsx
        StatusBadge.jsx
        Toast.jsx
        TokenPassCard.jsx
      pages/
        AdminDashboardPage.jsx
        AdminLoginPage.jsx
        CustomerPage.jsx
        DisplayBoardPage.jsx
        TrackTokenPage.jsx
      services/
        api.js
      App.css
      App.jsx
      main.jsx
    index.html
    vite.config.js
    package.json
    Dockerfile
    nginx.conf
  backend/
    app.py
    auth.py
    database.py
    requirements.txt
    test_api.py
    Dockerfile
  docker-compose.yml
  .env.example
  .gitignore
  README.md
```

---

## Setup & Installation

### Option 1: Docker Compose (Recommended)

```bash
cd QueueLess

# Optional: copy and customize environment variables
cp .env.example .env

# Build and start containers
docker compose build
docker compose up -d

# Verify running containers
docker ps

# Inspect logs
docker compose logs -f

# Stop and remove containers (database volume is preserved)
docker compose down
```

Open **http://localhost:3000** in your browser.

Default admin login (override via `.env`):
- **Username**: `admin`
- **Password**: `Admin@123`

> **Security Note:** Change `SECRET_KEY` and `ADMIN_PASSWORD` in `.env` before deploying to any shared or production environment.

### Option 2: Local Development

#### Backend Setup
```bash
cd QueueLess/backend
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
python app.py
```
The Flask API runs at `http://localhost:5000`.

#### Frontend Setup
```bash
cd QueueLess/frontend
npm install
npm run dev
```
The Vite dev server runs at `http://localhost:5173` and automatically proxies `/api` requests to `http://localhost:5000`.

---

## REST API Documentation

### Public Endpoints
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | API and SQLite database health check |
| `GET` | `/api/services` | List active services with live serving token, waiting count, and wait estimate |
| `POST` | `/api/tokens` | Generate a new customer token (`{ name, phone?, service_id }`) |
| `GET` | `/api/tokens` | List tokens with optional filters (`service`, `status`, `date`, `search`) |
| `GET` | `/api/tokens/{token_number}` | Retrieve live status for a single token (case-insensitive) |
| `GET` | `/api/stats` | Overall and per-service queue statistics |

### Admin Endpoints (`Authorization: Bearer <token>` required)
| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/admin/login` | Authenticate admin and return signed bearer token |
| `GET` | `/api/admin/me` | Fetch current authenticated admin profile |
| `POST` | `/api/admin/logout` | Sign out current admin session |
| `GET` | `/api/admin/tokens` | Full queue list with masked customer phone numbers |
| `POST` | `/api/admin/next` | Call the next `WAITING` token for a service (`{ service_id }`) |
| `POST` | `/api/admin/complete/{token_id}` | Mark a token as `COMPLETED` |
| `POST` | `/api/admin/skip/{token_id}` | Mark a token as `SKIPPED` |
| `POST` | `/api/admin/services` | Create a new service queue |
| `PUT` | `/api/admin/services/{service_id}` | Update service average time, active state, or description |

---

## Testing

Run the automated backend functional & concurrency test suite:

```bash
cd QueueLess/backend
python test_api.py
```

The test suite verifies:
1. Health check and service seeding
2. Unique token generation per service (including 20 concurrent requests across 8 threads)
3. Token lookup and privacy protection (phone numbers omitted publicly, masked for admin)
4. Accurate queue position and smart waiting-time calculations
5. Waiting-time recalculation on generate, call next, complete, skip, and average-time updates
6. Single active `SERVING` token enforcement per service
7. Independent multi-service queues
8. Admin authentication & authorization enforcement (`401` when unauthenticated)
9. Dashboard statistics accuracy
10. Input validation and error status codes (`400`, `401`, `404`, `409`)
11. Database persistence across restarts

---

## Screenshots

Add screenshots of your running application here after deployment:

- `docs/screenshots/customer-token-portal.png` — Customer Token Generation & Live Pass Card
- `docs/screenshots/track-token.png` — Live Token Tracking View
- `docs/screenshots/live-display-board.png` — Public Live Serving Board
- `docs/screenshots/admin-dashboard.png` — Admin Queue Dashboard & Counter Controls
- `docs/screenshots/services-settings.png` — Service & Average Waiting Time Configuration


---

## Single-Container Docker Deployment (Quick Demo / Port Remapping)

In addition to `docker compose up -d`, the root [Dockerfile](Dockerfile) packages the React frontend, Flask backend, and SQLite database into one container listening on port `3000`:

```bash
cd QueueLess

# Build the Docker image
docker build -t queueless-image .

# Confirm the image exists
docker images

# Run the container (host port 3000 -> container port 3000)
docker run -d -p 3000:3000 --name queueless -v queueless_data:/app/data queueless-image

# Check status and logs
docker ps
docker logs queueless
```

Open **http://localhost:3000**.

### Changing Host Port Mapping (e.g. `8080` → `3000`)
```bash
docker rm -f queueless
docker run -d -p 8080:3000 --name queueless -v queueless_data:/app/data queueless-image
```
Open **http://localhost:8080**.

---

## GitHub Team Collaboration Workflow (4 Members)

1. **Repository Owner** creates one shared GitHub repo (e.g. `QueueLess`), then goes to **Settings → Collaborators → Add people** and invites the other 3 teammates.
2. **Owner pushes the initial commit:**
   ```bash
   cd QueueLess
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```
3. **Every teammate clones & collaborates:**
   ```bash
   git clone https://github.com/<your-username>/<repo-name>.git
   cd <repo-name>
   git pull origin main
   # make changes, then:
   git status
   git add .
   git commit -m "Describe your change"
   git push origin main
   ```

## Backend Health Check

Send a GET request to /api/health to check that the backend API is running.
