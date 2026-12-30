import os
import sqlite3
from datetime import datetime, timezone
from werkzeug.security import generate_password_hash

DEFAULT_DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "queueless.db")

DEFAULT_SERVICES = [
    ("General Consultation", "GEN", "General inquiries, check-ins, and primary assistance.", 4),
    ("Banking & Accounts", "BNK", "Deposits, withdrawals, account services, and loan desks.", 4),
    ("Pharmacy Pickup", "PHM", "Prescription verification, counseling, and medication pickup.", 4),
    ("Diagnostic Lab", "LAB", "Blood work, imaging registration, and test report collection.", 4),
    ("Customer Support", "SUP", "Billing questions, service upgrades, and complaint resolution.", 4),
]


def get_db_path() -> str:
    return os.environ.get("DATABASE_PATH", DEFAULT_DB_PATH)


def get_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=15.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA busy_timeout = 10000;")
    return conn


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def today_date_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def init_db() -> None:
    """Create database tables, indexes, default services, and default admin."""
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS services (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                service_name TEXT NOT NULL UNIQUE,
                service_code TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                average_service_time INTEGER NOT NULL DEFAULT 4 CHECK(average_service_time > 0 AND average_service_time <= 180),
                is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
                created_at TEXT NOT NULL
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS customers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                phone TEXT,
                created_at TEXT NOT NULL
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS tokens (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                token_number TEXT NOT NULL UNIQUE,
                customer_id INTEGER NOT NULL,
                service_id INTEGER NOT NULL,
                service TEXT NOT NULL,
                sequence_number INTEGER NOT NULL,
                queue_date TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'WAITING' CHECK(status IN ('WAITING', 'SERVING', 'COMPLETED', 'SKIPPED')),
                created_at TEXT NOT NULL,
                called_at TEXT,
                completed_at TEXT,
                FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
                FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE RESTRICT,
                UNIQUE(service_id, sequence_number)
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL DEFAULT 'Queue Administrator',
                role TEXT NOT NULL DEFAULT 'admin',
                created_at TEXT NOT NULL
            )
            """
        )

        conn.execute("CREATE INDEX IF NOT EXISTS idx_tokens_service_status ON tokens (service_id, status, sequence_number)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tokens_queue_date ON tokens (queue_date)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tokens_number ON tokens (token_number)")

        now = utc_now_iso()

        # Seed default services if none exist
        service_count = conn.execute("SELECT COUNT(*) FROM services").fetchone()[0]
        if service_count == 0:
            for name, code, desc, avg_time in DEFAULT_SERVICES:
                conn.execute(
                    """
                    INSERT INTO services (service_name, service_code, description, average_service_time, is_active, created_at)
                    VALUES (?, ?, ?, ?, 1, ?)
                    """,
                    (name, code, desc, avg_time, now),
                )

        # Ensure default admin account exists
        admin_username = os.environ.get("ADMIN_USERNAME", "admin").strip()
        admin_password = os.environ.get("ADMIN_PASSWORD", "Admin@123")
        existing_admin = conn.execute(
            "SELECT id FROM admins WHERE username = ?",
            (admin_username,),
        ).fetchone()
        if existing_admin is None:
            conn.execute(
                """
                INSERT INTO admins (username, password_hash, full_name, role, created_at)
                VALUES (?, ?, ?, 'admin', ?)
                """,
                (admin_username, generate_password_hash(admin_password), "Queue Administrator", now),
            )

        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def mask_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    cleaned = phone.strip()
    if len(cleaned) <= 4:
        return "*" * len(cleaned)
    return "*" * (len(cleaned) - 4) + cleaned[-4:]

