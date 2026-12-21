<?php
/**
 * Copia este archivo como config.php y colócalo FUERA de public_html:
 *   <carpeta-del-dominio>/jmarting-admin/config.php
 * (el panel lo busca ahí primero; si no existe, usa admin/config.php solo para pruebas locales).
 * NUNCA subas config.php a GitHub.
 */
return [
    // Usuarios del panel. Genera cada hash con:
    //   php -r "echo password_hash('LA_CONTRASEÑA', PASSWORD_DEFAULT), PHP_EOL;"
    'usuarios' => [
        'cliente' => '$2y$10$REEMPLAZAR_CON_EL_HASH',
    ],

    'github' => [
        // Token "fine-grained" limitado SOLO a este repositorio, con permisos:
        //   Contents: Read and write   ·   Actions: Read-only   ·   Metadata: Read-only
        'token'    => 'github_pat_REEMPLAZAR',
        'repo'     => 'KeiviVeizan/Jmarting',
        'branch'   => 'main',
        'workflow' => 'deploy.yml',
    ],
];
