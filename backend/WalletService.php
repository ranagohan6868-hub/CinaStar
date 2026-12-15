<?php
declare(strict_types=1);

final class WalletService
{
    public static function getPaymentMethods(PDO $pdo, bool $onlyActive = true): array
    {
        $sql = 'SELECT * FROM payment_methods';
        if ($onlyActive) {
            $sql .= ' WHERE is_active = 1';
        }
        $sql .= ' ORDER BY id ASC';
        return $pdo->query($sql)->fetchAll();
    }

    public static function createDepositRequest(PDO $pdo, int $userId, array $input, ?string $proofPath = null): array
    {
        $methodType = Security::cleanString($input['methodType'] ?? '', 32);
        $amount = round((float) ($input['amount'] ?? 0), 2);
        $txReference = Security::cleanString($input['txReference'] ?? '', 140);
        $idempotencyKey = Security::cleanString($input['idempotencyKey'] ?? '', 96) ?: Security::uuidv4();

        if ($amount < 0.01 || $amount > 10000.00) {
            Security::json(['error' => 'Deposit amount must be between $0.01 and $10,000.00 USD equivalent.'], 400);
        }

        $methodStmt = $pdo->prepare('SELECT * FROM payment_methods WHERE method_type = ? AND is_active = 1 LIMIT 1');
        $methodStmt->execute([$methodType]);
        $method = $methodStmt->fetch();
        if (!$method) {
            Security::json(['error' => 'Selected payment method is unavailable.'], 400);
        }

        $minLimit = max(0.01, (float) $method['min_amount']);
        $maxLimit = min(10000.00, (float) $method['max_amount']);
        if ($amount < $minLimit || $amount > $maxLimit) {
            Security::json([
                'error' => sprintf('Amount must be between %.2f and %.2f USD.', $minLimit, $maxLimit),
            ], 400);
        }

        $existing = $pdo->prepare('SELECT id, reference_code, status FROM deposit_requests WHERE idempotency_key = ? LIMIT 1');
        $existing->execute([$idempotencyKey]);
        if ($row = $existing->fetch()) {
            return $row;
        }

        $referenceCode = 'DEP-' . strtoupper(substr(bin2hex(random_bytes(5)), 0, 10));

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO deposit_requests (user_id, payment_method_id, reference_code, idempotency_key, amount, tx_reference, proof_path, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, "pending")'
            );
            $stmt->execute([$userId, $method['id'], $referenceCode, $idempotencyKey, $amount, $txReference ?: null, $proofPath]);
            $depositId = (int) $pdo->lastInsertId();

            $pdo->prepare('UPDATE wallets SET pending_balance = pending_balance + ? WHERE user_id = ?')
                ->execute([$amount, $userId]);

            $pdo->prepare('INSERT INTO notifications (user_id, title, message, category) VALUES (?, ?, ?, ?)')
                ->execute([
                    $userId,
                    'Deposit Submitted (' . $referenceCode . ')',
                    sprintf('Your $%.2f top-up request via %s is pending verification.', $amount, $method['display_name']),
                    'wallet',
                ]);

            $pdo->commit();
            return [
                'id' => $depositId,
                'referenceCode' => $referenceCode,
                'amount' => $amount,
                'status' => 'pending',
                'methodType' => $methodType,
            ];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Unable to submit deposit request.'], 500);
        }
    }

    public static function reviewDeposit(PDO $pdo, int $adminUserId, int $depositId, string $decision, string $note = ''): array
    {
        if (!in_array($decision, ['approve', 'reject'], true)) {
            Security::json(['error' => 'Invalid deposit review decision.'], 400);
        }

        $pdo->beginTransaction();
        try {
            $depStmt = $pdo->prepare('SELECT * FROM deposit_requests WHERE id = ? FOR UPDATE');
            $depStmt->execute([$depositId]);
            $deposit = $depStmt->fetch();

            if (!$deposit) {
                $pdo->rollBack();
                Security::json(['error' => 'Deposit request not found.'], 404);
            }
            if ($deposit['status'] !== 'pending') {
                $pdo->rollBack();
                Security::json(['error' => 'Deposit request has already been processed (' . $deposit['status'] . ').'], 409);
            }

            $userId = (int) $deposit['user_id'];
            $amount = (float) $deposit['amount'];

            $walletStmt = $pdo->prepare('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE');
            $walletStmt->execute([$userId]);
            $wallet = $walletStmt->fetch();
            if (!$wallet) {
                $pdo->rollBack();
                Security::json(['error' => 'User wallet record missing.'], 500);
            }

            $newStatus = $decision === 'approve' ? 'approved' : 'rejected';
            $pdo->prepare(
                'UPDATE deposit_requests SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(), review_note = ? WHERE id = ?'
            )->execute([$newStatus, $adminUserId, Security::cleanString($note, 255) ?: null, $depositId]);

            $pdo->prepare('UPDATE wallets SET pending_balance = GREATEST(0, pending_balance - ?) WHERE id = ?')
                ->execute([$amount, $wallet['id']]);

            if ($decision === 'approve') {
                $before = (float) $wallet['available_balance'];
                $after = round($before + $amount, 2);

                $pdo->prepare('UPDATE wallets SET available_balance = ?, total_deposited = total_deposited + ? WHERE id = ?')
                    ->execute([$after, $amount, $wallet['id']]);

                $txRef = 'TX-' . strtoupper(substr(bin2hex(random_bytes(6)), 0, 12));
                $idempotency = 'deposit_approve_' . $depositId;

                $pdo->prepare(
                    'INSERT INTO wallet_transactions (wallet_id, user_id, tx_type, amount, balance_before, balance_after, reference_code, idempotency_key, admin_user_id, note)
                     VALUES (?, ?, "deposit_credit", ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $wallet['id'],
                    $userId,
                    $amount,
                    $before,
                    $after,
                    $txRef,
                    $idempotency,
                    $adminUserId,
                    'Approved deposit ' . $deposit['reference_code'] . ($note ? ' — ' . $note : ''),
                ]);

                $pdo->prepare('INSERT INTO notifications (user_id, title, message, category) VALUES (?, ?, ?, ?)')
                    ->execute([
                        $userId,
                        'Deposit Approved (' . $deposit['reference_code'] . ')',
                        sprintf('$%.2f has been credited to your CinaStar wallet.', $amount),
                        'wallet',
                    ]);
            } else {
                $pdo->prepare('INSERT INTO notifications (user_id, title, message, category) VALUES (?, ?, ?, ?)')
                    ->execute([
                        $userId,
                        'Deposit Rejected (' . $deposit['reference_code'] . ')',
                        'Your deposit request was declined.' . ($note ? ' Reason: ' . $note : ''),
                        'wallet',
                    ]);
            }

            Security::logAdminAction($pdo, $adminUserId, 'deposit_' . $newStatus, 'deposit_request', (string) $depositId, $note);
            $pdo->commit();

            return ['depositId' => $depositId, 'status' => $newStatus];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Deposit verification transaction failed.'], 500);
        }
    }

    public static function refundDeposit(PDO $pdo, int $adminUserId, int $depositId, string $note = ''): array
    {
        $pdo->beginTransaction();
        try {
            $depStmt = $pdo->prepare('SELECT * FROM deposit_requests WHERE id = ? FOR UPDATE');
            $depStmt->execute([$depositId]);
            $deposit = $depStmt->fetch();
            if (!$deposit) {
                $pdo->rollBack();
                Security::json(['error' => 'Deposit request not found.'], 404);
            }
            if ($deposit['status'] !== 'approved') {
                $pdo->rollBack();
                Security::json(['error' => 'Only approved deposits can be refunded/reversed.'], 409);
            }
            $userId = (int) $deposit['user_id'];
            $amount = (float) $deposit['amount'];
            $walletStmt = $pdo->prepare('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE');
            $walletStmt->execute([$userId]);
            $wallet = $walletStmt->fetch();
            if (!$wallet || (float) $wallet['available_balance'] < $amount) {
                $pdo->rollBack();
                Security::json(['error' => 'User wallet balance is lower than the refundable deposit amount.'], 409);
            }
            $before = (float) $wallet['available_balance'];
            $after = round($before - $amount, 2);
            $pdo->prepare('UPDATE deposit_requests SET status = "refunded", reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(), review_note = ? WHERE id = ?')
                ->execute([$adminUserId, Security::cleanString($note, 255) ?: 'Refunded by administrator', $depositId]);
            $pdo->prepare('UPDATE wallets SET available_balance = ? WHERE id = ?')->execute([$after, $wallet['id']]);
            $txRef = 'REV-' . strtoupper(substr(bin2hex(random_bytes(5)), 0, 10));
            $pdo->prepare(
                'INSERT INTO wallet_transactions (wallet_id, user_id, tx_type, amount, balance_before, balance_after, reference_code, idempotency_key, admin_user_id, note)
                 VALUES (?, ?, "admin_debit", ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $wallet['id'], $userId, $amount, $before, $after, $txRef,
                'deposit_refund_' . $depositId, $adminUserId,
                'Deposit reversed/refunded (' . $deposit['reference_code'] . ')' . ($note ? ' — ' . $note : ''),
            ]);
            Security::logAdminAction($pdo, $adminUserId, 'deposit_refunded', 'deposit_request', (string) $depositId, $note);
            $pdo->commit();
            return ['depositId' => $depositId, 'status' => 'refunded', 'reversalReference' => $txRef];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Deposit refund failed.'], 500);
        }
    }

    public static function adminAdjustWallet(PDO $pdo, int $adminUserId, int $targetUserId, string $direction, float $amount, string $note): array
    {
        $amount = round($amount, 2);
        if ($amount <= 0 || !in_array($direction, ['credit', 'debit'], true)) {
            Security::json(['error' => 'Invalid adjustment amount or direction.'], 400);
        }

        $pdo->beginTransaction();
        try {
            $walletStmt = $pdo->prepare('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE');
            $walletStmt->execute([$targetUserId]);
            $wallet = $walletStmt->fetch();
            if (!$wallet) {
                $pdo->rollBack();
                Security::json(['error' => 'Target user wallet not found.'], 404);
            }

            $before = (float) $wallet['available_balance'];
            if ($direction === 'debit' && $before < $amount) {
                $pdo->rollBack();
                Security::json(['error' => 'Insufficient wallet balance for deduction.'], 400);
            }

            $after = $direction === 'credit' ? round($before + $amount, 2) : round($before - $amount, 2);
            $pdo->prepare('UPDATE wallets SET available_balance = ? WHERE id = ?')->execute([$after, $wallet['id']]);

            $txRef = 'ADM-' . strtoupper(substr(bin2hex(random_bytes(5)), 0, 10));
            $txType = $direction === 'credit' ? 'admin_credit' : 'admin_debit';
            $pdo->prepare(
                'INSERT INTO wallet_transactions (wallet_id, user_id, tx_type, amount, balance_before, balance_after, reference_code, idempotency_key, admin_user_id, note)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $wallet['id'],
                $targetUserId,
                $txType,
                $amount,
                $before,
                $after,
                $txRef,
                Security::uuidv4(),
                $adminUserId,
                Security::cleanString($note, 255) ?: 'Manual administrator adjustment',
            ]);

            $pdo->prepare('INSERT INTO notifications (user_id, title, message, category) VALUES (?, ?, ?, ?)')
                ->execute([
                    $targetUserId,
                    $direction === 'credit' ? 'Wallet Credited' : 'Wallet Adjusted',
                    sprintf('An administrator %s $%.2f (%s).', $direction === 'credit' ? 'added' : 'deducted', $amount, $note ?: 'Account adjustment'),
                    'wallet',
                ]);

            Security::logAdminAction($pdo, $adminUserId, 'wallet_' . $direction, 'user', (string) $targetUserId, sprintf('$%.2f — %s', $amount, $note));
            $pdo->commit();

            return ['availableBalance' => $after, 'referenceCode' => $txRef];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Wallet adjustment failed.'], 500);
        }
    }

    public static function purchaseSubscription(PDO $pdo, int $userId, int $planId): array
    {
        $pdo->beginTransaction();
        try {
            $planStmt = $pdo->prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1 LIMIT 1');
            $planStmt->execute([$planId]);
            $plan = $planStmt->fetch();
            if (!$plan) {
                $pdo->rollBack();
                Security::json(['error' => 'Subscription plan not found or inactive.'], 404);
            }

            $basePrice = (float) $plan['price'];
            $discount = (int) $plan['discount_percent'];
            $finalPrice = round($basePrice * (1 - ($discount / 100)), 2);

            $walletStmt = $pdo->prepare('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE');
            $walletStmt->execute([$userId]);
            $wallet = $walletStmt->fetch();
            if (!$wallet || (float) $wallet['available_balance'] < $finalPrice) {
                $pdo->rollBack();
                Security::json(['error' => sprintf('Insufficient wallet balance. Plan costs $%.2f USD.', $finalPrice)], 402);
            }

            $before = (float) $wallet['available_balance'];
            $after = round($before - $finalPrice, 2);
            $pdo->prepare('UPDATE wallets SET available_balance = ? WHERE id = ?')->execute([$after, $wallet['id']]);

            $txRef = 'SUB-' . strtoupper(substr(bin2hex(random_bytes(5)), 0, 10));
            $pdo->prepare(
                'INSERT INTO wallet_transactions (wallet_id, user_id, tx_type, amount, balance_before, balance_after, reference_code, idempotency_key, note)
                 VALUES (?, ?, "subscription_debit", ?, ?, ?, ?, ?, ?)'
            )->execute([
                $wallet['id'],
                $userId,
                $finalPrice,
                $before,
                $after,
                $txRef,
                Security::uuidv4(),
                'Purchased ' . $plan['name'],
            ]);
            $txId = (int) $pdo->lastInsertId();

            $pdo->prepare("UPDATE user_subscriptions SET status = 'expired' WHERE user_id = ? AND status = 'active'")
                ->execute([$userId]);

            $durationDays = (int) $plan['duration_days'];
            $pdo->prepare(
                'INSERT INTO user_subscriptions (user_id, plan_id, status, starts_at, expires_at, amount_paid, wallet_tx_id)
                 VALUES (?, ?, "active", UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY), ?, ?)'
            )->execute([$userId, $planId, $durationDays, $finalPrice, $txId]);

            // Promote standard_user -> premium_user (do not downgrade admin/moderator)
            $pdo->prepare(
                "UPDATE users u
                 JOIN roles r_cur ON r_cur.id = u.role_id
                 JOIN roles r_prem ON r_prem.slug = 'premium_user'
                 SET u.role_id = r_prem.id
                 WHERE u.id = ? AND r_cur.slug = 'standard_user'"
            )->execute([$userId]);

            $pdo->prepare('INSERT INTO notifications (user_id, title, message, category) VALUES (?, ?, ?, ?)')
                ->execute([
                    $userId,
                    'Premium Activated: ' . $plan['name'],
                    sprintf('Your subscription is active for %d days. Enjoy 4K UHD streaming.', $durationDays),
                    'subscription',
                ]);

            $pdo->commit();
            return ['planName' => $plan['name'], 'amountPaid' => $finalPrice, 'availableBalance' => $after];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Security::json(['error' => 'Subscription purchase failed.'], 500);
        }
    }
}
