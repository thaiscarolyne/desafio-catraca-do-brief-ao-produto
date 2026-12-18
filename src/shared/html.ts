import type { AuthUser } from '../context.js';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderLayout(options: {
  title: string;
  user: AuthUser | null;
  body: string;
  flashError?: string;
  flashSuccess?: string;
}): string {
  const { title, user, body, flashError, flashSuccess } = options;

  let nav = `<a href="/">Vitrine</a>`;
  if (!user) {
    nav += `
      <a href="/login">Entrar</a>
      <a href="/register">Criar conta</a>
    `;
  } else if (user.role === 'participant') {
    nav += `
      <a href="/my-tickets">Meus ingressos</a>
      <span class="nav-user">${escapeHtml(user.name)}</span>
      <form method="post" action="/logout" class="inline-form">
        <button type="submit" class="link-btn">Sair</button>
      </form>
    `;
  } else {
    nav += `
      <a href="/organizer/events">Meus eventos</a>
      <span class="nav-user">${escapeHtml(user.name)} (Organizador)</span>
      <form method="post" action="/logout" class="inline-form">
        <button type="submit" class="link-btn">Sair</button>
      </form>
    `;
  }

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Catraca</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f6f7f9;
      --surface: #ffffff;
      --text: #18202c;
      --muted: #5a6577;
      --border: #d9dfe8;
      --primary: #1a56db;
      --primary-hover: #1443ad;
      --danger: #b42318;
      --danger-bg: #fef3f2;
      --success: #067647;
      --success-bg: #ecfdf3;
      --warn-bg: #fffaeb;
      --warn: #b54708;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 0.75rem 1.25rem;
    }
    .header-inner {
      max-width: 960px;
      margin: 0 auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .brand { font-weight: 800; font-size: 1.2rem; color: var(--text); text-decoration: none; }
    nav { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
    nav a { color: var(--primary); text-decoration: none; font-weight: 500; }
    .nav-user { color: var(--muted); font-size: 0.9rem; }
    .inline-form { display: inline; margin: 0; }
    .link-btn {
      background: none;
      border: none;
      color: var(--danger);
      cursor: pointer;
      font: inherit;
      padding: 0;
      font-weight: 500;
    }
    main { max-width: 960px; margin: 1.5rem auto; padding: 0 1.25rem 3rem; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 1.25rem;
      margin-bottom: 1.25rem;
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; }
    .stat-card {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 0.85rem 1rem;
    }
    .stat-label { font-size: 0.85rem; color: var(--muted); }
    .stat-value { font-size: 1.4rem; font-weight: 700; margin-top: 0.2rem; }
    label { display: block; font-weight: 600; margin-bottom: 0.25rem; font-size: 0.92rem; }
    input, select, textarea {
      width: 100%;
      max-width: 420px;
      padding: 0.55rem 0.65rem;
      border: 1px solid var(--border);
      border-radius: 6px;
      font: inherit;
      margin-bottom: 0.85rem;
    }
    button, .btn {
      display: inline-block;
      background: var(--primary);
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 0.55rem 1rem;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    button:hover, .btn:hover { background: var(--primary-hover); }
    .btn-danger { background: var(--danger); }
    .btn-danger:hover { background: #912018; }
    .btn-secondary { background: #475467; }
    .alert {
      padding: 0.75rem 1rem;
      border-radius: 6px;
      margin-bottom: 1rem;
      border: 1px solid transparent;
    }
    .alert-error { background: var(--danger-bg); color: var(--danger); border-color: #fecdca; }
    .alert-success { background: var(--success-bg); color: var(--success); border-color: #abefc6; }
    .alert-warn { background: var(--warn-bg); color: var(--warn); border-color: #fedf89; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); }
    th { font-size: 0.85rem; color: var(--muted); }
    .badge {
      display: inline-block;
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 600;
      background: #eaecf0;
      color: #344054;
    }
    .badge-confirmed, .badge-published { background: var(--success-bg); color: var(--success); }
    .badge-pending, .badge-draft { background: var(--warn-bg); color: var(--warn); }
    .badge-declined, .badge-cancelled, .badge-refunded { background: var(--danger-bg); color: var(--danger); }
    .muted { color: var(--muted); }
    code { background: #eaecf0; padding: 0.1rem 0.35rem; border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  </style>
</head>
<body>
  <header>
    <div class="header-inner">
      <a href="/" class="brand">Catraca</a>
      <nav>${nav}</nav>
    </div>
  </header>
  <main>
    ${flashError ? `<div class="alert alert-error" role="alert">${escapeHtml(flashError)}</div>` : ''}
    ${flashSuccess ? `<div class="alert alert-success" role="status">${escapeHtml(flashSuccess)}</div>` : ''}
    ${body}
  </main>
</body>
</html>`;
}
