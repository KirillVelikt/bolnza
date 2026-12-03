<?php
declare(strict_types=1);

define('PAI_API_REQUEST', true);
require_once dirname(__DIR__, 2) . '/app/hospital_portal.php';
require_once dirname(__DIR__, 2) . '/app/security.php';

const API_VERSION = '1.0.0';
const API_TOKEN_TTL_DAYS = 30;

function api_json(int $status, array $body): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('Pragma: no-cache');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
function api_ok(mixed $data, array $meta = []): never {
    api_json(200, ['success' => true, 'data' => $data, 'meta' => $meta]);
}
function api_error(int $status, string $code, string $message): never {
    api_json($status, ['success' => false, 'error' => ['code' => $code, 'message' => $message]]);
}
function api_method(): string { return strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')); }
function api_body(): array {
    $length = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($length > 65536) api_error(413, 'payload_too_large', 'Размер запроса превышает 64 КБ.');
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') return [];
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) api_error(400, 'invalid_json', 'Ожидается JSON-объект.');
    return $decoded;
}
function api_header(string $name): string {
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    if (isset($_SERVER[$key])) return trim((string)$_SERVER[$key]);
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $header => $value) if (strcasecmp((string)$header, $name) === 0) return trim((string)$value);
    }
    return '';
}
function api_cors(): void {
    $origin = trim((string)($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin !== '') {
        $parts = parse_url($origin);
        $host = strtolower((string)($parts['host'] ?? ''));
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        $requestHost = strtolower(preg_replace('/:\\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')) ?? '');
        $allowed = $scheme === 'https' && $host !== '' && $host === $requestHost;
        if (!$allowed && database_configured()) {
            $configured = data_read('settings')['api_allowed_origins'] ?? [];
            if (is_array($configured)) $allowed = in_array($origin, $configured, true);
        }
        if ($allowed) {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Vary: Origin');
            header('Access-Control-Allow-Headers: Authorization, Content-Type');
            header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        }
    }
    if (api_method() === 'OPTIONS') { http_response_code(204); exit; }
}
function api_ensure_schema(): void {
    static $ready = false;
    if ($ready) return;
    if (!database_configured()) api_error(503, 'database_not_configured', 'Сначала завершите установку МИС через install.php.');
    try {
        db()->exec("CREATE TABLE IF NOT EXISTS mis_api_tokens (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        error_log('[PAI-DOMEN API] Schema migration failed: ' . $e->getMessage());
        api_error(503, 'api_schema_unavailable', 'Не удалось подготовить таблицы API. Проверьте права пользователя MySQL на CREATE TABLE.');
    }
    $ready = true;
}
function api_token_issue(string $type, int $id, string $device = ''): array {
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    $hash = hash('sha256', $token);
    $expires = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify('+' . API_TOKEN_TTL_DAYS . ' days');
    $stmt = db()->prepare('INSERT INTO mis_api_tokens(token_hash, principal_type, principal_id, device_name, expires_at, created_at) VALUES(?,?,?,?,?,UTC_TIMESTAMP())');
    $stmt->execute([$hash, $type, $id, substr($device, 0, 100), $expires->format('Y-m-d H:i:s')]);
    return ['access_token' => $token, 'token_type' => 'Bearer', 'expires_at' => $expires->format(DateTimeInterface::ATOM), 'expires_in' => API_TOKEN_TTL_DAYS * 86400];
}
function api_bearer(): string {
    $header = api_header('Authorization');
    if (!preg_match('/^Bearer\\s+([A-Za-z0-9._~-]{32,160})$/i', $header, $m)) return '';
    return $m[1];
}
function api_resolve_principal(string $type, int $id): ?array {
    $table = match ($type) { 'staff' => 'staff', 'patient' => 'patients', 'hospital' => 'hospital_accounts', default => '' };
    if ($table === '') return null;
    $record = find_by_id($table, $id);
    if (!$record || empty($record['active'])) return null;
    if ($type === 'hospital') {
        $application = hospital_application((int)($record['hospital_id'] ?? 0));
        if (!$application) return null;
        $record['_application'] = $application;
    }
    return $record;
}
function api_authenticate(bool $required = true): ?array {
    api_ensure_schema();
    $token = api_bearer();
    if ($token === '') {
        if ($required) api_error(401, 'unauthorized', 'Передайте токен в заголовке Authorization: Bearer.');
        return null;
    }
    $hash = hash('sha256', $token);
    $stmt = db()->prepare('SELECT principal_type, principal_id, expires_at, revoked_at FROM mis_api_tokens WHERE token_hash=? LIMIT 1');
    $stmt->execute([$hash]);
    $row = $stmt->fetch();
    if (!$row || $row['revoked_at'] !== null || strtotime((string)$row['expires_at'] . ' UTC') <= time()) {
        if ($required) api_error(401, 'invalid_token', 'Токен недействителен или срок его действия истёк.');
        return null;
    }
    $principal = api_resolve_principal((string)$row['principal_type'], (int)$row['principal_id']);
    if (!$principal) {
        if ($required) api_error(401, 'account_inactive', 'Учётная запись отключена или удалена.');
        return null;
    }
    db()->prepare('UPDATE mis_api_tokens SET last_used_at=UTC_TIMESTAMP() WHERE token_hash=?')->execute([$hash]);
    return ['type' => (string)$row['principal_type'], 'id' => (int)$row['principal_id'], 'record' => $principal, 'token_hash' => $hash];
}
function api_public_user(array $auth): array {
    $r = $auth['record'];
    if ($auth['type'] === 'staff') return [
        'id' => (int)$r['id'], 'type' => 'staff', 'name' => (string)($r['full_name'] ?? ''),
        'username' => (string)($r['username'] ?? ''), 'role' => (string)($r['role'] ?? ''),
        'role_label' => role_label((string)($r['role'] ?? '')),
    ];
    if ($auth['type'] === 'patient') return [
        'id' => (int)$r['id'], 'type' => 'patient', 'name' => (string)($r['full_name'] ?? ''),
        'chart_number' => (string)($r['chart_number'] ?? ''),
    ];
    $app = $r['_application'];
    return [
        'id' => (int)$r['id'], 'type' => 'hospital', 'name' => (string)($r['full_name'] ?? ''),
        'username' => (string)($r['username'] ?? ''), 'hospital_id' => (int)($r['hospital_id'] ?? 0),
        'organization' => (string)($app['organization'] ?? ''), 'hospital_status' => (string)($app['status'] ?? 'На проверке'),
    ];
}
function api_login(): never {
    if (!db_ready()) api_error(503, 'database_unavailable', 'База данных не подключена. Откройте /api/v1/health и проверьте настройки install.php.');
    if (api_method() !== 'POST') api_error(405, 'method_not_allowed', 'Используйте POST.');
    $body = api_body();
    $type = strtolower(trim((string)($body['type'] ?? 'staff')));
    $login = trim((string)($body['login'] ?? ''));
    $password = (string)($body['password'] ?? '');
    $device = trim((string)($body['device_name'] ?? ''));
    if (!in_array($type, ['staff', 'patient', 'hospital'], true) || $login === '' || $password === '' || strlen($login) > 160 || strlen($password) > 512) {
        api_error(422, 'validation_error', 'Проверьте тип учётной записи, логин и пароль.');
    }
    if (!rate_limit_check('api-login-' . $type . '-' . strtolower($login), 8, 600)) api_error(429, 'rate_limited', 'Слишком много попыток входа. Повторите позже.');
    $table = match ($type) { 'staff' => 'staff', 'patient' => 'patients', 'hospital' => 'hospital_accounts' };
    $field = $type === 'patient' ? 'chart_number' : 'username';
    $match = null;
    foreach (data_read($table) as $record) {
        if (strcasecmp((string)($record[$field] ?? ''), $login) === 0) { $match = $record; break; }
    }
    if (!$match || empty($match['active']) || empty($match['password_hash']) || !password_verify($password, (string)$match['password_hash'])) {
        audit('api.auth.failed', 'auth', 0, 'unknown', 'unknown');
        api_error(401, 'invalid_credentials', 'Неверный логин или пароль.');
    }
    if ($type === 'hospital' && !hospital_application((int)($match['hospital_id'] ?? 0))) api_error(403, 'hospital_not_found', 'Организация не найдена или не подтверждена администратором.');
    api_ensure_schema();
    $tokens = api_token_issue($type, (int)$match['id'], $device);
    $auth = ['type' => $type, 'id' => (int)$match['id'], 'record' => $type === 'hospital' ? api_resolve_principal($type, (int)$match['id']) : $match];
    if (!$auth['record']) api_error(403, 'account_inactive', 'Учётная запись отключена.');
    audit('api.auth.login', $type, $match['id'], $type, $match['id']);
    api_ok($tokens + ['user' => api_public_user($auth)]);
}
function api_require_hospital_verified(array $auth): int {
    if ($auth['type'] !== 'hospital') api_error(403, 'forbidden', 'Этот раздел доступен только кабинету медицинской организации.');
    $app = $auth['record']['_application'];
    if (($app['status'] ?? '') !== 'Верифицирована') api_error(403, 'hospital_pending', 'Организация ещё не прошла проверку. Доступны только сведения профиля и статус проверки.');
    return (int)$app['id'];
}
function api_require_staff(array $auth, array $roles = []): array {
    if ($auth['type'] !== 'staff') api_error(403, 'forbidden', 'Раздел доступен сотрудникам МИС.');
    $staff = $auth['record'];
    $role = (string)($staff['role'] ?? '');
    if ($roles && $role !== 'admin' && !in_array($role, $roles, true)) api_error(403, 'forbidden', 'Недостаточно прав для этого раздела.');
    return $staff;
}
function api_page(array $rows): array {
    $page = max(1, (int)($_GET['page'] ?? 1));
    $perPage = min(100, max(1, (int)($_GET['per_page'] ?? 25)));
    $total = count($rows);
    $slice = array_slice($rows, ($page - 1) * $perPage, $perPage);
    return [$slice, ['page' => $page, 'per_page' => $perPage, 'total' => $total, 'pages' => (int)ceil($total / $perPage)]];
}
function api_patient_summary(array $p): array {
    $keys = ['id','chart_number','full_name','birth_date','gender','phone','email','address','patient_category'];
    $out = [];
    foreach ($keys as $key) if (array_key_exists($key, $p)) $out[$key] = $p[$key];
    return $out;
}
function api_appointment_summary(array $a): array {
    $keys = ['id','patient_id','patient_name','doctor_id','doctor_name','specialty','scheduled_date','scheduled_time','duration_minutes','status','created_at','updated_at'];
    $out = [];
    foreach ($keys as $key) if (array_key_exists($key, $a)) $out[$key] = $a[$key];
    return $out;
}
function api_document_summary(array $d, bool $includeBody = false): array {
    $keys = ['id','patient_id','patient_name','kind','title','document_type','issue_date','document_number','created_at','type'];
    if ($includeBody) $keys[] = 'body';
    $out = [];
    foreach ($keys as $key) if (array_key_exists($key, $d)) $out[$key] = $d[$key];
    return $out;
}
function api_dispatch(array $auth, string $route): never {
    $method = api_method();
    if ($route === 'auth/logout') {
        if ($method !== 'POST') api_error(405, 'method_not_allowed', 'Используйте POST.');
        db()->prepare('UPDATE mis_api_tokens SET revoked_at=UTC_TIMESTAMP() WHERE token_hash=? AND revoked_at IS NULL')->execute([$auth['token_hash']]);
        audit('api.auth.logout', $auth['type'], $auth['id'], $auth['type'], $auth['id']);
        api_ok(['revoked' => true]);
    }
    if ($route === 'auth/refresh') {
        if ($method !== 'POST') api_error(405, 'method_not_allowed', 'Используйте POST.');
        db()->beginTransaction();
        try {
            db()->prepare('UPDATE mis_api_tokens SET revoked_at=UTC_TIMESTAMP() WHERE token_hash=? AND revoked_at IS NULL')->execute([$auth['token_hash']]);
            $tokens = api_token_issue($auth['type'], $auth['id'], 'refresh');
            db()->commit();
            audit('api.auth.refresh', $auth['type'], $auth['id'], $auth['type'], $auth['id']);
        } catch (Throwable $e) { if (db()->inTransaction()) db()->rollBack(); throw $e; }
        api_ok($tokens + ['user' => api_public_user($auth)]);
    }
    if ($method !== 'GET') api_error(405, 'method_not_allowed', 'Для этого ресурса доступен только GET.');
    if ($route === 'me') api_ok(api_public_user($auth));
    if ($route === 'dashboard') {
        if ($auth['type'] === 'staff') {
            $staff = $auth['record'];
            $appointments = data_read('appointments');
            if (in_array(($staff['role'] ?? ''), ['doctor','surgeon','anesthesiologist','radiologist'], true)) $appointments = array_values(array_filter($appointments, fn($a) => empty($a['doctor_id']) || (int)$a['doctor_id'] === (int)$staff['id']));
            $data = ['patients' => count(data_read('patients')), 'appointments' => count($appointments), 'documents' => count(data_read('documents')), 'staff' => count(data_read('staff'))];
        } elseif ($auth['type'] === 'patient') {
            $id = $auth['id'];
            $data = ['appointments' => count(array_filter(data_read('appointments'), fn($a) => (int)($a['patient_id'] ?? 0) === $id)), 'documents' => count(array_filter(data_read('documents'), fn($d) => (int)($d['patient_id'] ?? 0) === $id)), 'notifications' => count(array_filter(data_read('notification_log'), fn($n) => (int)($n['patient_id'] ?? 0) === $id))];
        } else {
            $hid = api_require_hospital_verified($auth);
            $data = ['patients' => count(hospital_read($hid, 'patients')), 'appointments' => count(hospital_read($hid, 'appointments')), 'documents' => count(hospital_read($hid, 'documents')), 'doctors' => count(hospital_read($hid, 'doctors'))];
        }
        api_ok($data);
    }
    if ($route === 'patients') {
        if ($auth['type'] === 'staff') {
            api_require_staff($auth, ['doctor','registrar','nurse','manager','surgeon','anesthesiologist','operating_nurse','radiologist']);
            $rows = array_map('api_patient_summary', data_read('patients'));
        } elseif ($auth['type'] === 'hospital') {
            $hid = api_require_hospital_verified($auth);
            $rows = array_map('api_patient_summary', hospital_read($hid, 'patients'));
        } else {
            $rows = [api_patient_summary($auth['record'])];
        }
        audit('api.read', 'patients', 'list', $auth['type'], $auth['id']);
        [$items, $meta] = api_page($rows);
        api_ok($items, $meta);
    }
    if ($route === 'appointments') {
        if ($auth['type'] === 'staff') {
            $staff = api_require_staff($auth, ['doctor','registrar','nurse','manager','surgeon','anesthesiologist','operating_nurse','radiologist']);
            $rows = data_read('appointments');
            if (in_array(($staff['role'] ?? ''), ['doctor','surgeon','anesthesiologist','radiologist'], true)) $rows = array_values(array_filter($rows, fn($a) => empty($a['doctor_id']) || (int)$a['doctor_id'] === (int)$staff['id']));
        } elseif ($auth['type'] === 'hospital') {
            $hid = api_require_hospital_verified($auth);
            $rows = hospital_read($hid, 'appointments');
        } else {
            $pid = $auth['id'];
            $rows = array_values(array_filter(data_read('appointments'), fn($a) => (int)($a['patient_id'] ?? 0) === $pid));
        }
        usort($rows, fn($a,$b) => strcmp((string)($a['scheduled_date'] ?? ''), (string)($b['scheduled_date'] ?? '')) ?: strcmp((string)($a['scheduled_time'] ?? ''), (string)($b['scheduled_time'] ?? '')));
        $rows = array_map('api_appointment_summary', $rows);
        audit('api.read', 'appointments', 'list', $auth['type'], $auth['id']);
        [$items, $meta] = api_page($rows);
        api_ok($items, $meta);
    }
    if ($route === 'documents') {
        if ($auth['type'] === 'staff') {
            api_require_staff($auth, ['doctor','registrar','nurse','manager','surgeon','anesthesiologist','operating_nurse','radiologist','lab']);
            $rows = array_map(fn($d) => api_document_summary($d, false), data_read('documents'));
        } elseif ($auth['type'] === 'hospital') {
            $hid = api_require_hospital_verified($auth);
            $rows = array_map(fn($d) => api_document_summary($d, false), hospital_read($hid, 'documents'));
        } else {
            $pid = $auth['id'];
            $rows = array_map(fn($d) => api_document_summary($d, true), array_values(array_filter(data_read('documents'), fn($d) => (int)($d['patient_id'] ?? 0) === $pid && ($d['kind'] ?? '') === 'pdf')));
        }
        audit('api.read', 'documents', 'list', $auth['type'], $auth['id']);
        [$items, $meta] = api_page($rows);
        api_ok($items, $meta);
    }
    if ($route === 'notifications') {
        if ($auth['type'] !== 'patient') api_error(403, 'forbidden', 'Лента уведомлений доступна только пациенту в собственном кабинете.');
        $pid = $auth['id'];
        $rows = array_values(array_filter(data_read('notification_log'), fn($n) => (int)($n['patient_id'] ?? 0) === $pid));
        $rows = array_map(function ($n) { return ['id' => $n['id'] ?? null, 'event' => $n['event_label'] ?? '', 'status' => $n['status'] ?? '', 'created_at' => $n['created_at'] ?? '']; }, $rows);
        usort($rows, fn($a,$b) => strcmp((string)($b['created_at'] ?? ''), (string)($a['created_at'] ?? '')));
        audit('api.read', 'notifications', 'list', $auth['type'], $auth['id']);
        [$items, $meta] = api_page($rows);
        api_ok($items, $meta);
    }
    api_error(404, 'not_found', 'Метод API не найден.');
}

try {
    api_cors();
    $path = (string)(parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?? '/');
    $prefix = '/api/v1';
    $route = trim(str_starts_with($path, $prefix) ? substr($path, strlen($prefix)) : $path, '/');
    if ($route === '' || $route === 'health') {
        if (api_method() !== 'GET') api_error(405, 'method_not_allowed', 'Используйте GET.');
        api_ok(['service' => 'PAI-DOMEN API', 'version' => API_VERSION, 'database' => db_ready() ? 'connected' : 'not_ready']);
    }
    if ($route === 'auth/login') api_login();
    $auth = api_authenticate(true);
    api_dispatch($auth, $route);
} catch (Throwable $e) {
    error_log('[PAI-DOMEN API] ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine());
    api_error(500, 'internal_error', 'Внутренняя ошибка API. Подробности записаны в журнал сервера.');
}
