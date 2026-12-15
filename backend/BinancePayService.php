<?php
declare(strict_types=1);

final class BinancePayService
{
    public static function isConfigured(): bool
    {
        $apiKey = cinamax_env('BINANCE_PAY_API_KEY', '');
        $secretKey = cinamax_env('BINANCE_PAY_SECRET_KEY', '');
        return $apiKey !== null && $apiKey !== '' && $secretKey !== null && $secretKey !== '';
    }

    private static function baseUrl(): string
    {
        $env = strtolower((string) cinamax_env('BINANCE_PAY_ENV', 'sandbox'));
        return $env === 'production'
            ? 'https://bpay.binanceapi.com'
            : 'https://bpay.binanceapi.com';
    }

    private static function signPayload(int $timestampMs, string $nonce, string $bodyJson, string $secretKey): string
    {
        $payload = $timestampMs . "\n" . $nonce . "\n" . $bodyJson . "\n";
        return strtoupper(hash_hmac('sha512', $payload, $secretKey));
    }

    public static function createOrder(PDO $pdo, int $userId, float $amount, string $returnUrl): array
    {
        if (!self::isConfigured()) {
            return [
                'configured' => false,
                'error' => 'Binance Pay Merchant credentials (BINANCE_PAY_API_KEY / BINANCE_PAY_SECRET_KEY) are not configured on this server.',
            ];
        }

        $apiKey = (string) cinamax_env('BINANCE_PAY_API_KEY');
        $secretKey = (string) cinamax_env('BINANCE_PAY_SECRET_KEY');
        $merchantTradeNo = 'CNX' . time() . strtoupper(bin2hex(random_bytes(4)));

        $body = [
            'env' => ['terminalType' => 'WEB'],
            'merchantTradeNo' => $merchantTradeNo,
            'orderAmount' => number_format($amount, 2, '.', ''),
            'currency' => 'USDT',
            'goods' => [
                'goodsType' => '02',
                'goodsCategory' => 'Z000',
                'referenceGoodsId' => 'cinastar_wallet_topup',
                'goodsName' => 'CinaStar Wallet Top-Up',
            ],
            'returnUrl' => $returnUrl,
        ];
        $bodyJson = json_encode($body, JSON_UNESCAPED_SLASHES);
        $timestampMs = (int) round(microtime(true) * 1000);
        $nonce = bin2hex(random_bytes(16));
        $signature = self::signPayload($timestampMs, $nonce, (string) $bodyJson, $secretKey);

        $ch = curl_init(self::baseUrl() . '/binancepay/openapi/v2/order');
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_POSTFIELDS => $bodyJson,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'BinancePay-Timestamp: ' . $timestampMs,
                'BinancePay-Nonce: ' . $nonce,
                'BinancePay-Certificate-SN: ' . $apiKey,
                'BinancePay-Signature: ' . $signature,
            ],
        ]);
        $responseRaw = curl_exec($ch);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if ($responseRaw === false) {
            return ['configured' => true, 'error' => 'Binance Pay gateway unreachable: ' . $curlErr];
        }

        $decoded = json_decode($responseRaw, true);
        if (!is_array($decoded) || ($decoded['status'] ?? '') !== 'SUCCESS') {
            return [
                'configured' => true,
                'error' => $decoded['errorMessage'] ?? 'Binance Pay order creation rejected by merchant API.',
            ];
        }

        $deposit = WalletService::createDepositRequest($pdo, $userId, [
            'methodType' => 'binance_pay',
            'amount' => $amount,
            'txReference' => $merchantTradeNo,
        ]);

        $pdo->prepare(
            'INSERT INTO payment_records (deposit_request_id, gateway, gateway_order_id, gateway_status, amount, currency)
             VALUES (?, "binance_pay", ?, "INITIAL", ?, "USD")'
        )->execute([$deposit['id'], $merchantTradeNo, $amount]);

        return [
            'configured' => true,
            'deposit' => $deposit,
            'checkoutUrl' => $decoded['data']['checkoutUrl'] ?? null,
            'qrcodeLink' => $decoded['data']['qrcodeLink'] ?? null,
            'merchantTradeNo' => $merchantTradeNo,
        ];
    }

    public static function handleWebhook(PDO $pdo): array
    {
        if (!self::isConfigured()) {
            Security::json(['error' => 'Binance Pay webhook rejected: merchant keys missing.'], 503);
        }

        $rawBody = file_get_contents('php://input') ?: '';
        $timestamp = $_SERVER['HTTP_BINANCEPAY_TIMESTAMP'] ?? '';
        $nonce = $_SERVER['HTTP_BINANCEPAY_NONCE'] ?? '';
        $sigHeader = $_SERVER['HTTP_BINANCEPAY_SIGNATURE'] ?? '';

        if ($timestamp === '' || $nonce === '' || $sigHeader === '') {
            Security::logSecurityEvent($pdo, null, 'binance_webhook_missing_headers', 'warning', 'Rejected Binance Pay webhook missing signature headers');
            Security::json(['returnCode' => 'FAIL', 'returnMessage' => 'Missing signature headers'], 401);
        }

        $secretKey = (string) cinamax_env('BINANCE_PAY_SECRET_KEY');
        $expected = strtoupper(hash_hmac('sha512', $timestamp . "\n" . $nonce . "\n" . $rawBody . "\n", $secretKey));
        if (!hash_equals($expected, strtoupper($sigHeader))) {
            Security::logSecurityEvent($pdo, null, 'binance_webhook_bad_sig', 'critical', 'Binance Pay webhook signature mismatch');
            Security::json(['returnCode' => 'FAIL', 'returnMessage' => 'Invalid signature'], 401);
        }

        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            Security::json(['returnCode' => 'FAIL', 'returnMessage' => 'Malformed JSON'], 400);
        }

        $data = is_string($payload['data'] ?? null) ? json_decode($payload['data'], true) : ($payload['data'] ?? []);
        $merchantTradeNo = (string) ($data['merchantTradeNo'] ?? '');
        $bizStatus = (string) ($payload['bizStatus'] ?? '');

        if ($merchantTradeNo === '' || $bizStatus !== 'PAY_SUCCESS') {
            return ['returnCode' => 'SUCCESS', 'returnMessage' => null];
        }

        $recStmt = $pdo->prepare('SELECT * FROM payment_records WHERE gateway = "binance_pay" AND gateway_order_id = ? LIMIT 1');
        $recStmt->execute([$merchantTradeNo]);
        $record = $recStmt->fetch();
        if ($record) {
            $pdo->prepare(
                'INSERT INTO payment_verification (payment_record_id, verification_source, signature_valid, payload_hash) VALUES (?, "binance_webhook", 1, ?)'
            )->execute([$record['id'], hash('sha256', $rawBody)]);
            $pdo->prepare('UPDATE payment_records SET gateway_status = "PAID", verified_at = UTC_TIMESTAMP() WHERE id = ?')
                ->execute([$record['id']]);
            WalletService::reviewDeposit($pdo, 1, (int) $record['deposit_request_id'], 'approve', 'Verified by Binance Pay webhook');
        }

        return ['returnCode' => 'SUCCESS', 'returnMessage' => null];
    }
}
