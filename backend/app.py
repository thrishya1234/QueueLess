import os
import re
from flask import Flask, jsonify, request, g, send_from_directory
from flask_cors import CORS
from werkzeug.security import check_password_hash
from dotenv import load_dotenv

from database import get_connection, init_db, utc_now_iso, today_date_str, mask_phone
from auth import create_auth_token, admin_required

load_dotenv()

app = Flask(__name__)

# Configure CORS from environment variable
raw_origins = os.environ.get(
    "CORS_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173",
)
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
CORS(app, resources={r"/api/*": {"origins": allowed_origins}}, supports_credentials=False)

# Initialize database on startup (works for both `python app.py` and Gunicorn)
init_db()

PHONE_REGEX = re.compile(r"^[0-9+\-\s()]{6,20}$")
SERVICE_CODE_REGEX = re.compile(r"^[A-Z0-9]{2,6}$")
VALID_STATUSES = {"WAITING", "SERVING", "COMPLETED", "SKIPPED"}


def _build_service_state(conn) -> dict:
    """Compute live serving token and waiting sequence lists per service_id."""
    serving_by_service: dict[int, dict] = {}
    waiting_by_service: dict[int, list[int]] = {}

    rows = conn.execute(
        """
        SELECT id, token_number, service_id, sequence_number, status
        FROM tokens
        WHERE status IN ('WAITING', 'SERVING')
        ORDER BY service_id ASC, sequence_number ASC
        """
    ).fetchall()

    for row in rows:
        sid = row["service_id"]
        if row["status"] == "SERVING":
            serving_by_service[sid] = {
                "id": row["id"],
                "token_number": row["token_number"],
            }
        else:
            waiting_by_service.setdefault(sid, []).append(row["id"])

    return {"serving": serving_by_service, "waiting": waiting_by_service}


def _enrich_token_row(row, state: dict, include_phone: bool = False) -> dict:
    """Attach queue position, customers ahead, estimated wait time, and current serving token."""
    sid = row["service_id"]
    status = row["status"]
    avg_time = int(row["average_service_time"])
    current_serving = state["serving"].get(sid)
    current_serving_token = current_serving["token_number"] if current_serving else None

    if status == "WAITING":
        waiting_list = state["waiting"].get(sid, [])
        try:
            idx = waiting_list.index(row["id"])
        except ValueError:
            idx = 0
        queue_position = idx + 1
        customers_ahead = idx + (1 if current_serving else 0)
        estimated_wait_minutes = customers_ahead * avg_time
    elif status == "SERVING":
        queue_position = 0
        customers_ahead = 0
        estimated_wait_minutes = 0
    else:
        queue_position = None
        customers_ahead = 0
        estimated_wait_minutes = None

    data = {
        "id": row["id"],
        "token_number": row["token_number"],
        "customer_name": row["customer_name"],
        "service_id": sid,
        "service": row["service"],
        "service_code": row["service_code"],
        "sequence_number": row["sequence_number"],
        "queue_date": row["queue_date"],
        "status": status,
        "queue_position": queue_position,
        "customers_ahead": customers_ahead,
        "average_service_time": avg_time,
        "estimated_wait_minutes": estimated_wait_minutes,
        "is_estimate": True,
        "current_serving_token": current_serving_token,
        "created_at": row["created_at"],
        "called_at": row["called_at"],
        "completed_at": row["completed_at"],
    }
    if include_phone:
        data["phone"] = mask_phone(row["phone"])
    return data


def _fetch_service_by_input(conn, service_value):
    """Resolve a service by id, service_name, or service_code."""
    if isinstance(service_value, int) or (isinstance(service_value, str) and service_value.isdigit()):
        return conn.execute(
            "SELECT * FROM services WHERE id = ?",
            (int(service_value),),
        ).fetchone()
    if isinstance(service_value, str):
        cleaned = service_value.strip()
        if not cleaned:
            return None
        return conn.execute(
            "SELECT * FROM services WHERE LOWER(service_name) = LOWER(?) OR UPPER(service_code) = UPPER(?)",
            (cleaned, cleaned),
        ).fetchone()
    return None


@app.errorhandler(404)
def handle_404(_err):
    return jsonify({"error": "Endpoint or resource not found."}), 404


@app.errorhandler(405)
def handle_405(_err):
    return jsonify({"error": "HTTP method not allowed."}), 405


@app.errorhandler(500)
def handle_500(_err):
    return jsonify({"error": "Internal server error. Please try again."}), 500


# ---------------------------------------------------------------------------
# Public Health & Services Endpoints
# ---------------------------------------------------------------------------

@app.route("/api/health", methods=["GET"])
def health_check():
    try:
        conn = get_connection()
        conn.execute("SELECT 1").fetchone()
        conn.close()
        return jsonify({"status": "healthy", "service": "QueueLess API", "timestamp": utc_now_iso()}), 200
    except Exception as exc:
        return jsonify({"status": "unhealthy", "error": str(exc)}), 500


@app.route("/api/services", methods=["GET"])
def list_services():
    include_inactive = request.args.get("include_inactive", "false").lower() == "true"
    conn = get_connection()
    try:
        if include_inactive:
            services = conn.execute("SELECT * FROM services ORDER BY id ASC").fetchall()
        else:
            services = conn.execute(
                "SELECT * FROM services WHERE is_active = 1 ORDER BY id ASC"
            ).fetchall()

        state = _build_service_state(conn)

        # Gather per-service waiting counts & upcoming tokens
        waiting_rows = conn.execute(
            """
            SELECT t.service_id, t.token_number, c.name AS customer_name, t.status, t.sequence_number
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            WHERE t.status = 'WAITING'
            ORDER BY t.service_id ASC, t.sequence_number ASC
            """
        ).fetchall()

        next_map: dict[int, list[dict]] = {}
        for w in waiting_rows:
            next_map.setdefault(w["service_id"], []).append(
                {"token_number": w["token_number"], "customer_name": w["customer_name"]}
            )

        result = []
        for s in services:
            sid = s["id"]
            current_serving = state["serving"].get(sid)
            waiting_list = next_map.get(sid, [])
            waiting_count = len(waiting_list)
            total_ahead_for_new = waiting_count + (1 if current_serving else 0)
            avg_time = int(s["average_service_time"])
            result.append(
                {
                    "id": sid,
                    "service_name": s["service_name"],
                    "service_code": s["service_code"],
                    "description": s["description"],
                    "average_service_time": avg_time,
                    "is_active": bool(s["is_active"]),
                    "current_serving_token": current_serving["token_number"] if current_serving else None,
                    "waiting_count": waiting_count,
                    "estimated_wait_for_new": total_ahead_for_new * avg_time,
                    "next_tokens": waiting_list[:3],
                    "created_at": s["created_at"],
                }
            )
        return jsonify({"services": result}), 200
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Customer Token Endpoints
# ---------------------------------------------------------------------------

@app.route("/api/tokens", methods=["POST"])
def create_token():
    body = request.get_json(silent=True) or {}
    name = (body.get("name") or body.get("customer_name") or "").strip()
    phone = (body.get("phone") or "").strip() or None
    service_input = body.get("service_id") or body.get("service")

    if not name or len(name) < 2:
        return jsonify({"error": "Customer name is required (at least 2 characters)."}), 400
    if len(name) > 100:
        return jsonify({"error": "Customer name must be 100 characters or fewer."}), 400

    if phone is not None and not PHONE_REGEX.match(phone):
        return jsonify({"error": "Please enter a valid phone number (6–20 digits) or leave it blank."}), 400

    if service_input is None or (isinstance(service_input, str) and not service_input.strip()):
        return jsonify({"error": "Please select a service."}), 400

    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")

        service_row = _fetch_service_by_input(conn, service_input)
        if not service_row:
            conn.execute("ROLLBACK")
            return jsonify({"error": "Selected service does not exist."}), 404
        if not service_row["is_active"]:
            conn.execute("ROLLBACK")
            return jsonify({"error": "This service is currently paused and not accepting new tokens."}), 400

        service_id = service_row["id"]
        service_name = service_row["service_name"]
        service_code = service_row["service_code"]

        max_seq_row = conn.execute(
            "SELECT COALESCE(MAX(sequence_number), 0) AS max_seq FROM tokens WHERE service_id = ?",
            (service_id,),
        ).fetchone()
        next_seq = int(max_seq_row["max_seq"]) + 1
        token_number = f"{service_code}-{next_seq:03d}"

        now = utc_now_iso()
        qdate = today_date_str()

        cur = conn.execute(
            "INSERT INTO customers (name, phone, created_at) VALUES (?, ?, ?)",
            (name, phone, now),
        )
        customer_id = cur.lastrowid

        cur = conn.execute(
            """
            INSERT INTO tokens (token_number, customer_id, service_id, service, sequence_number, queue_date, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'WAITING', ?)
            """,
            (token_number, customer_id, service_id, service_name, next_seq, qdate, now),
        )
        token_id = cur.lastrowid

        conn.execute("COMMIT")

        # Read enriched token immediately after commit
        token_row = conn.execute(
            """
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            WHERE t.id = ?
            """,
            (token_id,),
        ).fetchone()
        state = _build_service_state(conn)
        enriched = _enrich_token_row(token_row, state, include_phone=False)

        return jsonify({"message": "Token generated successfully.", "token": enriched}), 201
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


@app.route("/api/tokens", methods=["GET"])
def list_tokens():
    service_param = (request.args.get("service") or "").strip()
    status_param = (request.args.get("status") or "").strip().upper()
    date_param = (request.args.get("date") or "").strip().lower()
    search_param = (request.args.get("search") or "").strip()

    conn = get_connection()
    try:
        where = []
        params = []

        if service_param and service_param.upper() != "ALL":
            svc = _fetch_service_by_input(conn, service_param)
            if svc:
                where.append("t.service_id = ?")
                params.append(svc["id"])
            else:
                return jsonify({"tokens": [], "count": 0}), 200

        if status_param and status_param != "ALL":
            if status_param not in VALID_STATUSES:
                return jsonify({"error": f"Invalid status filter. Allowed: {', '.join(sorted(VALID_STATUSES))}."}), 400
            where.append("t.status = ?")
            params.append(status_param)

        if date_param == "today":
            where.append("t.queue_date = ?")
            params.append(today_date_str())
        elif date_param and re.match(r"^\d{4}-\d{2}-\d{2}$", date_param):
            where.append("t.queue_date = ?")
            params.append(date_param)

        if search_param:
            like = f"%{search_param}%"
            where.append("(UPPER(t.token_number) LIKE UPPER(?) OR LOWER(c.name) LIKE LOWER(?))")
            params.extend([like, like])

        where_sql = f"WHERE {' AND '.join(where)}" if where else ""

        rows = conn.execute(
            f"""
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            {where_sql}
            ORDER BY
                CASE t.status
                    WHEN 'SERVING' THEN 0
                    WHEN 'WAITING' THEN 1
                    WHEN 'SKIPPED' THEN 2
                    WHEN 'COMPLETED' THEN 3
                END,
                t.service_id ASC,
                t.sequence_number ASC
            """,
            params,
        ).fetchall()

        state = _build_service_state(conn)
        tokens = [_enrich_token_row(r, state, include_phone=False) for r in rows]
        return jsonify({"tokens": tokens, "count": len(tokens), "updated_at": utc_now_iso()}), 200
    finally:
        conn.close()


@app.route("/api/tokens/<string:token_number>", methods=["GET"])
def get_token_by_number(token_number: str):
    cleaned = token_number.strip().upper()
    if not cleaned:
        return jsonify({"error": "Token number is required."}), 400

    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            WHERE UPPER(t.token_number) = ?
            """,
            (cleaned,),
        ).fetchone()
        if not row:
            return jsonify({"error": f"Token '{cleaned}' was not found. Please check your token number."}), 404

        state = _build_service_state(conn)
        enriched = _enrich_token_row(row, state, include_phone=False)
        return jsonify({"token": enriched, "updated_at": utc_now_iso()}), 200
    finally:
        conn.close()


@app.route("/api/stats", methods=["GET"])
def get_stats():
    service_param = (request.args.get("service") or "").strip()
    qdate = today_date_str()
    conn = get_connection()
    try:
        svc_filter = None
        if service_param and service_param.upper() != "ALL":
            svc_filter = _fetch_service_by_input(conn, service_param)

        if svc_filter:
            row = conn.execute(
                """
                SELECT
                    COUNT(CASE WHEN queue_date = ? THEN 1 END) AS total_today,
                    COUNT(CASE WHEN status = 'WAITING' THEN 1 END) AS waiting,
                    COUNT(CASE WHEN status = 'SERVING' THEN 1 END) AS serving,
                    COUNT(CASE WHEN status = 'COMPLETED' AND queue_date = ? THEN 1 END) AS completed,
                    COUNT(CASE WHEN status = 'SKIPPED' AND queue_date = ? THEN 1 END) AS skipped
                FROM tokens
                WHERE service_id = ?
                """,
                (qdate, qdate, qdate, svc_filter["id"]),
            ).fetchone()
        else:
            row = conn.execute(
                """
                SELECT
                    COUNT(CASE WHEN queue_date = ? THEN 1 END) AS total_today,
                    COUNT(CASE WHEN status = 'WAITING' THEN 1 END) AS waiting,
                    COUNT(CASE WHEN status = 'SERVING' THEN 1 END) AS serving,
                    COUNT(CASE WHEN status = 'COMPLETED' AND queue_date = ? THEN 1 END) AS completed,
                    COUNT(CASE WHEN status = 'SKIPPED' AND queue_date = ? THEN 1 END) AS skipped
                FROM tokens
                """,
                (qdate, qdate, qdate),
            ).fetchone()

        # Per-service breakdown
        svc_rows = conn.execute(
            """
            SELECT
                s.id AS service_id,
                s.service_name,
                s.service_code,
                s.average_service_time,
                s.is_active,
                COUNT(CASE WHEN t.queue_date = ? THEN 1 END) AS total_today,
                COUNT(CASE WHEN t.status = 'WAITING' THEN 1 END) AS waiting,
                COUNT(CASE WHEN t.status = 'SERVING' THEN 1 END) AS serving,
                COUNT(CASE WHEN t.status = 'COMPLETED' AND t.queue_date = ? THEN 1 END) AS completed,
                COUNT(CASE WHEN t.status = 'SKIPPED' AND t.queue_date = ? THEN 1 END) AS skipped
            FROM services s
            LEFT JOIN tokens t ON t.service_id = s.id
            GROUP BY s.id
            ORDER BY s.id ASC
            """,
            (qdate, qdate, qdate),
        ).fetchall()

        state = _build_service_state(conn)
        by_service = []
        for s in svc_rows:
            sid = s["service_id"]
            cur = state["serving"].get(sid)
            waiting_n = int(s["waiting"])
            avg_t = int(s["average_service_time"])
            by_service.append(
                {
                    "service_id": sid,
                    "service_name": s["service_name"],
                    "service_code": s["service_code"],
                    "average_service_time": avg_t,
                    "is_active": bool(s["is_active"]),
                    "current_serving_token": cur["token_number"] if cur else None,
                    "total_today": int(s["total_today"]),
                    "waiting": waiting_n,
                    "serving": int(s["serving"]),
                    "completed": int(s["completed"]),
                    "skipped": int(s["skipped"]),
                    "estimated_wait_for_new": (waiting_n + (1 if cur else 0)) * avg_t,
                }
            )

        return jsonify(
            {
                "date": qdate,
                "total_today": int(row["total_today"]),
                "waiting": int(row["waiting"]),
                "serving": int(row["serving"]),
                "completed": int(row["completed"]),
                "skipped": int(row["skipped"]),
                "by_service": by_service,
                "updated_at": utc_now_iso(),
            }
        ), 200
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Admin Authentication Endpoints
# ---------------------------------------------------------------------------

@app.route("/api/admin/login", methods=["POST"])
def admin_login():
    body = request.get_json(silent=True) or {}
    username = (body.get("username") or "").strip()
    password = body.get("password") or ""

    if not username or not password:
        return jsonify({"error": "Username and password are required."}), 400

    conn = get_connection()
    try:
        admin = conn.execute(
            "SELECT * FROM admins WHERE username = ?",
            (username,),
        ).fetchone()
        if not admin or not check_password_hash(admin["password_hash"], password):
            return jsonify({"error": "Invalid username or password."}), 401

        auth_token = create_auth_token(admin["id"], admin["username"], admin["role"])
        return jsonify(
            {
                "token": auth_token,
                "admin": {
                    "id": admin["id"],
                    "username": admin["username"],
                    "full_name": admin["full_name"],
                    "role": admin["role"],
                },
            }
        ), 200
    finally:
        conn.close()


@app.route("/api/admin/me", methods=["GET"])
@admin_required
def admin_me():
    conn = get_connection()
    try:
        admin = conn.execute(
            "SELECT id, username, full_name, role, created_at FROM admins WHERE id = ?",
            (g.admin["sub"],),
        ).fetchone()
        if not admin:
            return jsonify({"error": "Admin account not found."}), 404
        return jsonify({"admin": dict(admin)}), 200
    finally:
        conn.close()


@app.route("/api/admin/logout", methods=["POST"])
def admin_logout():
    return jsonify({"message": "Logged out successfully."}), 200


# ---------------------------------------------------------------------------
# Admin Queue Management Endpoints (Protected)
# ---------------------------------------------------------------------------

@app.route("/api/admin/tokens", methods=["GET"])
@admin_required
def admin_list_tokens():
    service_param = (request.args.get("service") or "").strip()
    status_param = (request.args.get("status") or "").strip().upper()
    search_param = (request.args.get("search") or "").strip()

    conn = get_connection()
    try:
        where = []
        params = []

        if service_param and service_param.upper() != "ALL":
            svc = _fetch_service_by_input(conn, service_param)
            if svc:
                where.append("t.service_id = ?")
                params.append(svc["id"])
            else:
                return jsonify({"tokens": [], "count": 0}), 200

        if status_param and status_param != "ALL":
            if status_param not in VALID_STATUSES:
                return jsonify({"error": "Invalid status filter."}), 400
            where.append("t.status = ?")
            params.append(status_param)

        if search_param:
            like = f"%{search_param}%"
            where.append("(UPPER(t.token_number) LIKE UPPER(?) OR LOWER(c.name) LIKE LOWER(?))")
            params.extend([like, like])

        where_sql = f"WHERE {' AND '.join(where)}" if where else ""

        rows = conn.execute(
            f"""
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            {where_sql}
            ORDER BY
                CASE t.status
                    WHEN 'SERVING' THEN 0
                    WHEN 'WAITING' THEN 1
                    WHEN 'SKIPPED' THEN 2
                    WHEN 'COMPLETED' THEN 3
                END,
                t.service_id ASC,
                t.sequence_number ASC
            """,
            params,
        ).fetchall()

        state = _build_service_state(conn)
        tokens = [_enrich_token_row(r, state, include_phone=True) for r in rows]
        return jsonify({"tokens": tokens, "count": len(tokens), "updated_at": utc_now_iso()}), 200
    finally:
        conn.close()


@app.route("/api/admin/next", methods=["POST"])
@admin_required
def admin_call_next():
    body = request.get_json(silent=True) or {}
    service_input = body.get("service_id") or body.get("service")

    if service_input is None or (isinstance(service_input, str) and not service_input.strip()):
        return jsonify({"error": "Please specify a service to call the next token."}), 400

    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")

        svc = _fetch_service_by_input(conn, service_input)
        if not svc:
            conn.execute("ROLLBACK")
            return jsonify({"error": "Service not found."}), 404

        service_id = svc["id"]

        # Ensure only one token per service is actively SERVING
        current_serving = conn.execute(
            "SELECT id, token_number FROM tokens WHERE service_id = ? AND status = 'SERVING' LIMIT 1",
            (service_id,),
        ).fetchone()
        if current_serving:
            conn.execute("ROLLBACK")
            return jsonify(
                {
                    "error": f"Token {current_serving['token_number']} is currently being served for {svc['service_name']}. Complete or skip it before calling the next token.",
                    "current_serving_token": current_serving["token_number"],
                }
            ), 409

        next_token = conn.execute(
            """
            SELECT id, token_number FROM tokens
            WHERE service_id = ? AND status = 'WAITING'
            ORDER BY sequence_number ASC
            LIMIT 1
            """,
            (service_id,),
        ).fetchone()
        if not next_token:
            conn.execute("ROLLBACK")
            return jsonify({"error": f"No waiting tokens in queue for {svc['service_name']}."}), 404

        now = utc_now_iso()
        conn.execute(
            "UPDATE tokens SET status = 'SERVING', called_at = ? WHERE id = ?",
            (now, next_token["id"]),
        )
        conn.execute("COMMIT")

        row = conn.execute(
            """
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            WHERE t.id = ?
            """,
            (next_token["id"],),
        ).fetchone()
        state = _build_service_state(conn)
        return jsonify(
            {
                "message": f"Now serving {next_token['token_number']} ({svc['service_name']}).",
                "token": _enrich_token_row(row, state, include_phone=True),
            }
        ), 200
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


@app.route("/api/admin/complete/<int:token_id>", methods=["POST"])
@admin_required
def admin_complete_token(token_id: int):
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM tokens WHERE id = ?", (token_id,)).fetchone()
        if not row:
            conn.execute("ROLLBACK")
            return jsonify({"error": "Token not found."}), 404

        if row["status"] == "COMPLETED":
            conn.execute("ROLLBACK")
            return jsonify({"error": f"Token {row['token_number']} is already completed."}), 409

        if row["status"] == "SKIPPED":
            conn.execute("ROLLBACK")
            return jsonify({"error": f"Token {row['token_number']} was skipped and cannot be marked completed."}), 409

        now = utc_now_iso()
        called_at = row["called_at"] or now
        conn.execute(
            "UPDATE tokens SET status = 'COMPLETED', called_at = ?, completed_at = ? WHERE id = ?",
            (called_at, now, token_id),
        )
        conn.execute("COMMIT")

        updated = conn.execute(
            """
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            WHERE t.id = ?
            """,
            (token_id,),
        ).fetchone()
        state = _build_service_state(conn)
        return jsonify(
            {
                "message": f"Token {row['token_number']} marked as completed.",
                "token": _enrich_token_row(updated, state, include_phone=True),
            }
        ), 200
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


@app.route("/api/admin/skip/<int:token_id>", methods=["POST"])
@admin_required
def admin_skip_token(token_id: int):
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM tokens WHERE id = ?", (token_id,)).fetchone()
        if not row:
            conn.execute("ROLLBACK")
            return jsonify({"error": "Token not found."}), 404

        if row["status"] == "SKIPPED":
            conn.execute("ROLLBACK")
            return jsonify({"error": f"Token {row['token_number']} is already skipped."}), 409

        if row["status"] == "COMPLETED":
            conn.execute("ROLLBACK")
            return jsonify({"error": f"Token {row['token_number']} is already completed and cannot be skipped."}), 409

        now = utc_now_iso()
        conn.execute(
            "UPDATE tokens SET status = 'SKIPPED', completed_at = ? WHERE id = ?",
            (now, token_id),
        )
        conn.execute("COMMIT")

        updated = conn.execute(
            """
            SELECT t.*, c.name AS customer_name, c.phone AS phone,
                   s.service_code, s.average_service_time
            FROM tokens t
            JOIN customers c ON c.id = t.customer_id
            JOIN services s ON s.id = t.service_id
            WHERE t.id = ?
            """,
            (token_id,),
        ).fetchone()
        state = _build_service_state(conn)
        return jsonify(
            {
                "message": f"Token {row['token_number']} skipped.",
                "token": _enrich_token_row(updated, state, include_phone=True),
            }
        ), 200
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


@app.route("/api/admin/services", methods=["POST"])
@admin_required
def admin_create_service():
    body = request.get_json(silent=True) or {}
    name = (body.get("service_name") or "").strip()
    code = (body.get("service_code") or "").strip().upper()
    description = (body.get("description") or "").strip()
    avg_time = body.get("average_service_time", 4)

    if not name or len(name) < 2 or len(name) > 80:
        return jsonify({"error": "Service name must be between 2 and 80 characters."}), 400
    if not SERVICE_CODE_REGEX.match(code):
        return jsonify({"error": "Service code must be 2–6 uppercase letters or digits (e.g. DOC, ECG)."}), 400
    try:
        avg_time = int(avg_time)
    except (TypeError, ValueError):
        return jsonify({"error": "Average service time must be a whole number of minutes."}), 400
    if avg_time < 1 or avg_time > 180:
        return jsonify({"error": "Average service time must be between 1 and 180 minutes."}), 400

    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        existing = conn.execute(
            "SELECT id FROM services WHERE LOWER(service_name) = LOWER(?) OR UPPER(service_code) = UPPER(?)",
            (name, code),
        ).fetchone()
        if existing:
            conn.execute("ROLLBACK")
            return jsonify({"error": "A service with that name or code already exists."}), 409

        now = utc_now_iso()
        cur = conn.execute(
            """
            INSERT INTO services (service_name, service_code, description, average_service_time, is_active, created_at)
            VALUES (?, ?, ?, ?, 1, ?)
            """,
            (name, code, description, avg_time, now),
        )
        svc_id = cur.lastrowid
        conn.execute("COMMIT")
        svc = conn.execute("SELECT * FROM services WHERE id = ?", (svc_id,)).fetchone()
        return jsonify(
            {
                "message": f"Service '{name}' created.",
                "service": {
                    "id": svc["id"],
                    "service_name": svc["service_name"],
                    "service_code": svc["service_code"],
                    "description": svc["description"],
                    "average_service_time": int(svc["average_service_time"]),
                    "is_active": bool(svc["is_active"]),
                    "created_at": svc["created_at"],
                },
            }
        ), 201
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


@app.route("/api/admin/services/<int:service_id>", methods=["PUT", "PATCH"])
@admin_required
def admin_update_service(service_id: int):
    body = request.get_json(silent=True) or {}
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        svc = conn.execute("SELECT * FROM services WHERE id = ?", (service_id,)).fetchone()
        if not svc:
            conn.execute("ROLLBACK")
            return jsonify({"error": "Service not found."}), 404

        avg_time = svc["average_service_time"]
        if "average_service_time" in body:
            try:
                avg_time = int(body["average_service_time"])
            except (TypeError, ValueError):
                conn.execute("ROLLBACK")
                return jsonify({"error": "Average service time must be a whole number of minutes."}), 400
            if avg_time < 1 or avg_time > 180:
                conn.execute("ROLLBACK")
                return jsonify({"error": "Average service time must be between 1 and 180 minutes."}), 400

        is_active = svc["is_active"]
        if "is_active" in body:
            is_active = 1 if bool(body["is_active"]) else 0

        description = svc["description"]
        if "description" in body:
            description = str(body["description"] or "").strip()[:240]

        conn.execute(
            "UPDATE services SET average_service_time = ?, is_active = ?, description = ? WHERE id = ?",
            (avg_time, is_active, description, service_id),
        )
        conn.execute("COMMIT")

        updated = conn.execute("SELECT * FROM services WHERE id = ?", (service_id,)).fetchone()
        return jsonify(
            {
                "message": f"Updated '{updated['service_name']}' settings.",
                "service": {
                    "id": updated["id"],
                    "service_name": updated["service_name"],
                    "service_code": updated["service_code"],
                    "description": updated["description"],
                    "average_service_time": int(updated["average_service_time"]),
                    "is_active": bool(updated["is_active"]),
                    "created_at": updated["created_at"],
                },
            }
        ), 200
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


STATIC_FOLDER = os.environ.get("STATIC_FOLDER", "").strip()


@app.route("/", defaults={"path": ""}, methods=["GET"])
@app.route("/<path:path>", methods=["GET"])
def serve_spa(path: str):
    """Serve built React frontend when STATIC_FOLDER is configured (single-container mode)."""
    if path.startswith("api/"):
        return jsonify({"error": "Endpoint or resource not found."}), 404
    if not STATIC_FOLDER or not os.path.isdir(STATIC_FOLDER):
        return jsonify({"service": "QueueLess API", "status": "running", "docs": "/api/health"}), 200
    full_path = os.path.join(STATIC_FOLDER, path)
    if path and os.path.isfile(full_path):
        return send_from_directory(STATIC_FOLDER, path)
    return send_from_directory(STATIC_FOLDER, "index.html")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)

