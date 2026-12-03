-- PAI-DOMEN API access tokens. Created automatically by the API on first request.
CREATE TABLE IF NOT EXISTS mis_api_tokens (
    token_hash CHAR(64) NOT NULL PRIMARY KEY,
    principal_type VARCHAR(16) NOT NULL,
    principal_id BIGINT UNSIGNED NOT NULL,
    device_name VARCHAR(100) NOT NULL DEFAULT '',
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL,
    last_used_at DATETIME NULL,
    revoked_at DATETIME NULL,
    KEY ix_api_principal (principal_type, principal_id),
    KEY ix_api_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
