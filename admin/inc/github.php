<?php
declare(strict_types=1);

/** Cliente mínimo de la API de GitHub. Lanza RuntimeException si algo falla. */
function gh(string $method, string $ruta, ?array $cuerpo = null): array {
    $cfg = config()['github'];
    $ch = curl_init('https://api.github.com' . $ruta);
    $headers = [
        'Accept: application/vnd.github+json',
        'Authorization: Bearer ' . $cfg['token'],
        'X-GitHub-Api-Version: 2022-11-28',
        'User-Agent: jmarting-admin',
    ];
    $opts = [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 45,
    ];
    if ($cuerpo !== null) {
        $headers[] = 'Content-Type: application/json';
        $opts[CURLOPT_POSTFIELDS] = json_encode($cuerpo, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    $opts[CURLOPT_HTTPHEADER] = $headers;
    curl_setopt_array($ch, $opts);
    $resp = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($resp === false) throw new RuntimeException('No se pudo contactar a GitHub: ' . $err);
    $data = json_decode((string)$resp, true);
    if ($code >= 400) {
        $msg = is_array($data) ? ($data['message'] ?? 'error') : 'error';
        throw new RuntimeException("GitHub respondió $code: $msg", $code);
    }
    return is_array($data) ? $data : [];
}

function repo(): string { return config()['github']['repo']; }
function rama(): string { return config()['github']['branch'] ?? 'main'; }

/** Lee lineas.json desde GitHub (fuente de la verdad). Devuelve [array, sha]. */
function leer_lineas(): array {
    $r = gh('GET', '/repos/' . repo() . '/contents/src/content/lineas.json?ref=' . rawurlencode(rama()));
    $json = base64_decode(str_replace("\n", '', (string)$r['content']), true);
    $lineas = json_decode((string)$json, true);
    if (!is_array($lineas)) throw new RuntimeException('lineas.json no es válido.');
    return [$lineas, (string)$r['sha']];
}

/**
 * Crea UN commit con los archivos dados: [ruta => ['texto'=>..] | ['binario'=>..] ].
 * Devuelve el sha del commit.
 */
function commit_archivos(array $archivos, string $mensaje): string {
    $r = repo(); $b = rama();
    $ref = gh('GET', "/repos/$r/git/ref/heads/" . rawurlencode($b));
    $parentSha = $ref['object']['sha'];
    $parent = gh('GET', "/repos/$r/git/commits/$parentSha");
    $entradas = [];
    foreach ($archivos as $ruta => $a) {
        $blob = gh('POST', "/repos/$r/git/blobs", isset($a['binario'])
            ? ['content' => base64_encode($a['binario']), 'encoding' => 'base64']
            : ['content' => $a['texto'], 'encoding' => 'utf-8']);
        $entradas[] = ['path' => $ruta, 'mode' => '100644', 'type' => 'blob', 'sha' => $blob['sha']];
    }
    $tree = gh('POST', "/repos/$r/git/trees", ['base_tree' => $parent['tree']['sha'], 'tree' => $entradas]);
    $commit = gh('POST', "/repos/$r/git/commits", [
        'message' => $mensaje, 'tree' => $tree['sha'], 'parents' => [$parentSha],
    ]);
    gh('PATCH', "/repos/$r/git/refs/heads/" . rawurlencode($b), ['sha' => $commit['sha']]);
    return $commit['sha'];
}

/** Estado del despliegue (GitHub Actions) para un commit. */
function estado_despliegue(string $sha): array {
    $wf = config()['github']['workflow'] ?? 'deploy.yml';
    $r = gh('GET', '/repos/' . repo() . "/actions/workflows/$wf/runs?head_sha=" . rawurlencode($sha) . '&per_page=1');
    $run = $r['workflow_runs'][0] ?? null;
    if (!$run) return ['estado' => 'en_cola'];
    if ($run['status'] !== 'completed') return ['estado' => 'publicando'];
    return $run['conclusion'] === 'success'
        ? ['estado' => 'publicado']
        : ['estado' => 'error', 'url' => $run['html_url']];
}
