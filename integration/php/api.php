<?php

declare(strict_types=1);

require __DIR__ . '/authorization.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function respond(array $body, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($body, JSON_THROW_ON_ERROR);
    exit;
}

try {
    session_set_cookie_params([
        'httponly' => true,
        'samesite' => 'Strict',
        'secure' => true,
        'path' => '/',
    ]);
    if (!session_start(['use_strict_mode' => true, 'use_only_cookies' => true])) {
        throw new RuntimeException('Session storage is unavailable.');
    }
    $db = new PDO(
        getenv('EXCEED_DB_DSN') ?: '',
        getenv('EXCEED_DB_USER') ?: '',
        getenv('EXCEED_DB_PASSWORD') ?: '',
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]
    );
    $resource = $_GET['resource'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'POST') {
        $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($contentType !== 'application/json') {
            respond(['error' => 'Send an application/json request.'], 415);
        }
    }
    if ($resource === 'login' && $method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($input) || !is_string($input['email'] ?? null) || !is_string($input['password'] ?? null)) {
            respond(['error' => 'Provide an email and password.'], 400);
        }
        $query = $db->prepare('SELECT id, password_hash FROM accounts WHERE email = ? AND active = TRUE');
        $query->execute([strtolower(trim($input['email']))]);
        $row = $query->fetch(PDO::FETCH_ASSOC);
        if ($row === false || !password_verify($input['password'], $row['password_hash'])) {
            respond(['error' => 'Invalid credentials.'], 401);
        }
        session_regenerate_id(true);
        $_SESSION['account_id'] = (int) $row['id'];
        respond(['account' => activeAccount($db, $_SESSION['account_id'])]);
    }
    if ($resource === 'logout' && $method === 'POST') {
        $_SESSION = [];
        session_destroy();
        setcookie(session_name(), '', [
            'expires' => time() - 3600, 'path' => '/', 'secure' => true,
            'httponly' => true, 'samesite' => 'Strict',
        ]);
        respond(['signedOut' => true]);
    }
    $account = activeAccount($db, (int) ($_SESSION['account_id'] ?? 0));
    if ($method === 'GET' && $resource === 'profile') {
        respond(['account' => $account]);
    }
    if ($method === 'GET' && $resource === 'tickets') {
        if (!array_key_exists('id', $_GET)) {
            respond(['tickets' => ticketRows($db, $account)]);
        }
        $id = filter_var($_GET['id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($id === false) {
            respond(['error' => 'Invalid ticket identifier.'], 400);
        }
        respond(['ticket' => ticketDetail($db, $account, $id)]);
    }
    respond(['error' => 'Endpoint unavailable.'], 404);
} catch (AccessFailure $error) {
    respond(['error' => $error->getMessage()], $error->getCode());
} catch (JsonException) {
    respond(['error' => 'Invalid JSON.'], 400);
} catch (Throwable $error) {
    error_log($error->getMessage());
    respond(['error' => 'The service could not complete the request.'], 500);
}
