import os
from functools import wraps
from flask import request, jsonify, g
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

TOKEN_MAX_AGE_SECONDS = int(os.environ.get("AUTH_TOKEN_TTL_SECONDS", "43200"))  # 12 hours


def _get_serializer() -> URLSafeTimedSerializer:
    secret_key = os.environ.get("SECRET_KEY", "queueless-dev-secret-change-in-production")
    return URLSafeTimedSerializer(secret_key, salt="queueless-admin-auth")


def create_auth_token(admin_id: int, username: str, role: str) -> str:
    serializer = _get_serializer()
    return serializer.dumps({"sub": admin_id, "username": username, "role": role})


def verify_auth_token(token: str) -> dict | None:
    serializer = _get_serializer()
    try:
        return serializer.loads(token, max_age=TOKEN_MAX_AGE_SECONDS)
    except (BadSignature, SignatureExpired):
        return None


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return jsonify({"error": "Authentication required."}), 401
        raw_token = auth_header[7:].strip()
        if not raw_token:
            return jsonify({"error": "Missing authentication token."}), 401
        payload = verify_auth_token(raw_token)
        if not payload or payload.get("role") != "admin":
            return jsonify({"error": "Invalid or expired session. Please sign in again."}), 401
        g.admin = payload
        return fn(*args, **kwargs)

    return wrapper

