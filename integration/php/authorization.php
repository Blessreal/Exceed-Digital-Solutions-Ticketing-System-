<?php

declare(strict_types=1);

final class AccessFailure extends RuntimeException
{
}

function activeAccount(PDO $db, int $id): array
{
    $query = $db->prepare('SELECT id, name, email, department_id, role FROM accounts WHERE id = ? AND active = TRUE');
    $query->execute([$id]);
    $account = $query->fetch(PDO::FETCH_ASSOC);
    if ($account === false) {
        throw new AccessFailure('Authentication required.', 401);
    }
    return $account;
}

function requireAdmin(array $account): void
{
    if ($account['role'] !== 'admin') {
        throw new AccessFailure('Administrator access required.', 403);
    }
}

/** @return array{0: string, 1: array} */
function ticketScope(array $account): array
{
    return match ($account['role']) {
        'admin' => ['TRUE', []],
        'staff' => ['t.assignee_id = ?', [(int) $account['id']]],
        'user' => ['t.requester_id = ?', [(int) $account['id']]],
        default => throw new AccessFailure('Access denied.', 403),
    };
}

function ticketRows(PDO $db, array $account): array
{
    [$scope, $arguments] = ticketScope($account);
    $query = $db->prepare("SELECT t.* FROM tickets t WHERE $scope ORDER BY t.created_at DESC, t.id DESC LIMIT 100");
    $query->execute($arguments);
    return $query->fetchAll(PDO::FETCH_ASSOC);
}

function ticketDetail(PDO $db, array $account, int $id): array
{
    [$scope, $arguments] = ticketScope($account);
    $query = $db->prepare("SELECT t.* FROM tickets t WHERE $scope AND t.id = ?");
    $query->execute([...$arguments, $id]);
    $ticket = $query->fetch(PDO::FETCH_ASSOC);
    if ($ticket === false) {
        throw new AccessFailure('Ticket unavailable.', 404);
    }
    $visibility = $account['role'] === 'user' ? ' AND item.is_private = FALSE' : '';
    $columns = [
        'ticket_messages' => 'item.id,item.author_id,item.body,item.is_private,item.created_at',
        'ticket_events' => 'item.id,item.actor_id,item.details,item.is_private,item.created_at',
        'ticket_attachments' => 'item.id,item.uploader_id,item.name,item.mime_type,item.is_private,item.created_at',
    ];
    foreach ($columns as $table => $projection) {
        $query = $db->prepare("SELECT $projection FROM $table item JOIN tickets t ON t.id = item.ticket_id
            WHERE $scope AND t.id = ? $visibility ORDER BY item.created_at,item.id");
        $query->execute([...$arguments, $id]);
        $ticket[$table] = $query->fetchAll(PDO::FETCH_ASSOC);
    }
    return $ticket;
}
