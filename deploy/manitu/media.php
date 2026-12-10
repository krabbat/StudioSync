<?php
// Deploy only this gateway in the HTTPS document root. Configuration and
// videos must be outside EVERY web-accessible directory.
declare(strict_types=1);
ini_set('display_errors', '0');
ini_set('zlib.output_compression', '0');
header('Cache-Control: private, no-store');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');

function deny(int $status): never {
    http_response_code($status);
    exit;
}
if (!in_array($_SERVER['REQUEST_METHOD'] ?? '', ['GET', 'HEAD'], true)) deny(405);
// Set the real absolute path on Manitu before deployment.
$configPath = '/ABSOLUTE/PRIVATE/PATH/studiosync-media-config.php';
if (!is_file($configPath)) deny(503);
$config = require $configPath;
$token = $_GET['p'] ?? '';
$exp = $_GET['exp'] ?? '';
$sig = $_GET['sig'] ?? '';
if (!is_string($token) || !is_string($exp) || !is_string($sig) ||
    !preg_match('/^[A-Za-z0-9_-]{1,1400}$/D', $token) ||
    !preg_match('/^[0-9]{1,12}$/D', $exp) ||
    !preg_match('/^[a-f0-9]{64}$/D', $sig)) deny(403);
if ((int)$exp < time() || (int)$exp > time() + 3700) deny(403);
if (!is_array($config) || !isset($config['secret'], $config['root']) ||
    !preg_match('/^[a-fA-F0-9]{64}$/D', $config['secret'])) deny(503);
if (!hash_equals(hash_hmac('sha256', $exp . '.' . $token, $config['secret']), $sig)) deny(403);
$path = base64_decode(strtr($token, '-_', '+/'), true);
if ($path === false || $path === '' || strlen($path) > 4000 ||
    preg_match('/[\x00-\x1f\x7f\\\\]/', $path)) deny(404);
foreach (explode('/', $path) as $part) {
    if ($part === '' || $part === '.' || $part === '..') deny(404);
}
$root = realpath($config['root']);
if ($root === false || $root === '/') deny(503);
$file = realpath($root . '/' . $path);
if ($file === false || !str_starts_with($file, $root . '/') || !is_file($file)) deny(404);
$types = ['mp4'=>'video/mp4', 'm4v'=>'video/mp4', 'mov'=>'video/quicktime', 'webm'=>'video/webm'];
$type = $types[strtolower(pathinfo($file, PATHINFO_EXTENSION))] ?? null;
if (!$type) deny(404);
$stream = @fopen($file, 'rb');
if (!$stream) deny(404);
$size = fstat($stream)['size'];
if ($size <= 0) { fclose($stream); deny(404); }
$start = 0;
$end = $size - 1;
$range = $_SERVER['HTTP_RANGE'] ?? '';
if ($range !== '') {
    if (!preg_match('/^bytes=(\d*)-(\d*)$/D', $range, $matches) ||
        ($matches[1] === '' && $matches[2] === '')) {
        header("Content-Range: bytes */$size"); fclose($stream); deny(416);
    }
    if ($matches[1] === '') {
        $suffix = (int)$matches[2];
        if ($suffix <= 0) { header("Content-Range: bytes */$size"); fclose($stream); deny(416); }
        $start = max(0, $size - $suffix);
    } else {
        $start = (int)$matches[1];
        if ($matches[2] !== '') $end = min($end, (int)$matches[2]);
    }
    if ($start >= $size || $start > $end) {
        header("Content-Range: bytes */$size"); fclose($stream); deny(416);
    }
    http_response_code(206);
    header("Content-Range: bytes $start-$end/$size");
}
header('Accept-Ranges: bytes');
header('Content-Type: ' . $type);
header('Content-Length: ' . ($end - $start + 1));
if ($_SERVER['REQUEST_METHOD'] === 'HEAD') { fclose($stream); exit; }
while (ob_get_level() > 0) {
    if (!@ob_end_clean()) break;
}
if (fseek($stream, $start) !== 0) { fclose($stream); exit; }
$remaining = $end - $start + 1;
while ($remaining > 0 && !feof($stream) && !connection_aborted()) {
    $chunk = fread($stream, min(65536, $remaining));
    if ($chunk === false || $chunk === '') break;
    echo $chunk;
    $remaining -= strlen($chunk);
    flush();
}
fclose($stream);
