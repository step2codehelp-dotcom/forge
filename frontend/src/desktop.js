// Forge desktop adapter: plain async functions around the Windows app's Tauri commands.
//
// Self-contained (no imports). In a normal browser `isDesktop` is false and nothing here
// is used; inside Forge for Windows (Tauri 2, withGlobalTauri) every function calls Rust.
// Errors are thrown as DesktopError with `code` and `message`, like the server's errors.
// The list of commands at the bottom is checked by `cargo test` in forge/desktop.

/** True inside the Forge Windows app. */
export function isTauri() {
  return typeof window !== 'undefined' && !!(window.__TAURI_INTERNALS__ || (window.__TAURI__ && window.__TAURI__.core));
}
export const isDesktop = isTauri();

export class DesktopError extends Error {
  constructor(code, message) { super(message || 'Something went wrong in Forge for Windows.'); this.name = 'DesktopError'; this.code = code || 'internal'; }
}

function core() {
  const t = typeof window !== 'undefined' && window.__TAURI__;
  if (!t || !t.core) throw new DesktopError('not_desktop', 'This only works in Forge for Windows.');
  return t.core;
}

/** Call a command. `args` keys are camelCase (Tauri turns them into Rust's snake_case). */
export async function call(command, args) {
  try {
    return await core().invoke(command, args || {});
  } catch (e) {
    if (e instanceof DesktopError) throw e;
    if (e && typeof e === 'object' && e.code) throw new DesktopError(e.code, e.message);
    throw new DesktopError('internal', typeof e === 'string' ? e : (e && e.message) || String(e));
  }
}

/** A channel for streamed events (command output, AI text). */
export function channel(onMessage) {
  const ch = new (core().Channel)();
  ch.onmessage = onMessage;
  return ch;
}

function uid() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ----------------------------------------------------------------------------------- app
export const app = {
  /** { name, version, tauri, platform, projectsRoot, dataDir, user, updaterConfigured } */
  info: () => call('app_info'),
  /** Keep local data per account: pass the signed-in user's id, or null for "no account". */
  useAccount: userId => call('account_use', { userId: userId || null }),
  /** Open an http(s) or mailto link in the default browser. */
  openExternal: url => call('open_external', { url })
};

export const updates = {
  /** { configured, available, currentVersion, version?, notes?, date? } */
  check: () => call('update_check'),
  /** Downloads, checks the signature, installs and restarts Forge. */
  install: () => call('update_install')
};

// ------------------------------------------------------------------------------ projects
// Projects live in Documents\Forge Projects\<name>, or in a folder the user opened.
// Every file command takes the project id and a path relative to the project folder.
export const projects = {
  root: () => call('projects_root'),
  /** New project folder. Returns { project, folder }. */
  create: (name, opts) => call('project_create', { name, id: (opts && opts.id) || null, template: (opts && opts.template) || null }),
  /** Native folder picker + import rules. Returns { project, folder, scan } or null if cancelled. */
  openFolder: () => call('project_open_folder'),
  /** Every folder Forge knows on this computer: [{ projectId, path, source, exists, createdAt, openedAt }] */
  folders: () => call('project_folders'),
  folder: projectId => call('project_folder', { projectId }),
  /** Unlink the folder from Forge (the files stay). */
  forget: projectId => call('project_forget', { projectId }),
  /** { root, files, fileCount, lineCount, skipped, warning, skippedDirs } */
  scan: projectId => call('project_scan', { projectId }),
  /** Show the folder (or one file) in File Explorer. */
  reveal: (projectId, path) => call('project_reveal', { projectId, path: path || null })
};

export const fs = {
  readText: (projectId, path) => call('fs_read_text', { projectId, path }),
  writeText: (projectId, path, content) => call('fs_write_text', { projectId, path, content }),
  /** Write { path: content } and move `deleted` paths to the Recycle Bin. */
  writeFiles: (projectId, files, deleted) => call('fs_write_files', { projectId, files: files || {}, deleted: deleted || [] }),
  /** Moves to the Recycle Bin. */
  delete: (projectId, path) => call('fs_delete', { projectId, path }),
  rename: (projectId, from, to) => call('fs_rename', { projectId, from, to }),
  /** { files: { path: content }, skipped, truncated, totalBytes } with the import rules. */
  snapshot: projectId => call('fs_snapshot', { projectId })
};

// ---------------------------------------------------------------- agent tools (section 10)
export const tools = {
  /** options: { regex, caseSensitive, maxResults, folder, extensions } */
  search: (projectId, query, options) => call('tool_search', { projectId, query, options: options || null }),
  readFile: (projectId, path, startLine, endLine) => call('tool_read_file', { projectId, path, startLine: startLine || null, endLine: endLine || null }),
  listFiles: (projectId, folder, recursive) => call('tool_list_files', { projectId, folder: folder || null, recursive: !!recursive })
};

export const codemap = {
  /** { files, otherFiles, text, truncated, approxTokens } */
  build: (projectId, maxChars) => call('codemap_build', { projectId, maxChars: maxChars || null })
};

export const forgemd = {
  /** Everything needed to draft FORGE.md, plus a ready `prompt` for the model. */
  context: projectId => call('forgemd_context', { projectId })
};

// ------------------------------------------------------------------- git checkpoints, undo
export const git = {
  ensure: projectId => call('git_ensure', { projectId }),
  /** Commit "forge: before step N" before the AI changes files. */
  checkpoint: (projectId, step, note) => call('git_checkpoint', { projectId, step, note: note || null }),
  /** Back to the last checkpoint (or commit `to`); created files go to the Recycle Bin. */
  undo: (projectId, to) => call('git_undo', { projectId, to: to || null }),
  history: (projectId, limit) => call('git_history', { projectId, limit: limit || null }),
  changes: (projectId, since) => call('git_changes', { projectId, since: since || null }),
  status: projectId => call('git_status', { projectId })
};

// --------------------------------------------------------- running commands (section 9.4)
// Flow: preview -> show the exact command and folder -> if verdict is "ask", ask
// Allow once / Always allow (when allowAlways) / Deny -> start with that answer.
// verdict "refuse" means blocked; start would throw code "blocked".
export const run = {
  /** { command, shell, display, cwd, kind, verdict: 'run'|'ask'|'refuse', allowAlways, reason, rule, stored } */
  preview: (projectId, command, cwd) => call('run_preview', { projectId, command, cwd: cwd || null }),
  /**
   * Start a command. opts: { cwd, approval: 'once'|'always'|'deny', onEvent }.
   * onEvent gets { type: 'start'|'output'|'exit'|'error', ... } (output: { stream, text };
   * exit: { code, durationMs }). Returns { runId, preview }.
   */
  start: (projectId, command, opts) => {
    const o = opts || {};
    return call('run_start', { projectId, command, cwd: o.cwd || null, approval: o.approval || null, onEvent: channel(o.onEvent || (() => {})) });
  },
  stop: runId => call('run_stop', { runId }),
  /** { runId, projectId, command, cwd, running, exitCode, startedAt, output } (last 200 KB). */
  status: runId => call('run_status', { runId }),
  list: projectId => call('run_list', { projectId: projectId || null })
};

// The agent's run-the-app check: one GET to the app on this computer (http://localhost only).
export const probe = {
  /** { status (null when nothing answered), contentType, body (the start of it), error, ms } */
  get: (url, timeoutMs) => call('app_probe', { url, timeoutMs: timeoutMs || null })
};

export const policy = {
  /** Record 'always' or 'deny' without running. Returns the new preview. */
  decide: (projectId, command, decision, cwd) => call('policy_decide', { projectId, command, decision, cwd: cwd || null }),
  /** { grants: [{ command, decision, createdAt }], log: [...] } */
  list: projectId => call('policy_list', { projectId }),
  /** Forget one command's decision, or all of them. */
  forget: (projectId, command) => call('policy_forget', { projectId, command: command || null })
};

// ------------------------------------------------------------------------------ local AI
// Ollama (or an OpenAI-compatible local server) called from Rust: no CORS and no
// OLLAMA_ORIGINS needed.
export const ai = {
  /** { ok, baseUrl, version, models: [{ name, size, family, parameters, quantization }], error } */
  status: (opts) => {
    const o = opts || {};
    return call('local_ai_status', { kind: o.kind || null, baseUrl: o.baseUrl || null, keyName: o.keyName || null });
  },
  cancel: streamId => call('local_ai_cancel', { streamId }),
  /**
   * Drop-in for app.js `ollamaStream(o)`: yields text pieces.
   * o: { apiId, system, messages, signal, onOpen, onModel, onStop, onUsage,
   *      baseUrl, kind ('ollama'|'openai'), keyName, options, maxTokens, source (e.g. 'OpenAI'),
   *      makeError(code, message) -> Error (pass app.js's Paused) }
   * Errors use the gateway's codes: model_not_found, auth_failed, rate_limited,
   * context_too_long, provider_down, network.
   */
  localStream: async function* (o) {
    const makeError = o.makeError || ((code, message) => { const e = new Error(message); e.name = 'Paused'; e.code = code; return e; });
    const kind = o.kind || 'ollama';
    const messages = (o.system ? [{ role: 'system', content: o.system }] : []).concat(o.messages || []);
    let options = o.options || null;
    if (!options && kind === 'ollama') {
      const chars = messages.reduce((n, m) => n + (m.content || '').length, 0);
      options = { num_ctx: Math.min(32768, Math.max(4096, Math.ceil(chars / 3) + 2048)) };
    }
    const streamId = uid();
    const queue = [];
    let wake = null;
    const push = ev => { queue.push(ev); if (wake) { wake(); wake = null; } };
    const onAbort = () => { call('local_ai_cancel', { streamId }).catch(() => {}); push({ type: '_abort' }); };
    if (o.signal) {
      if (o.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      o.signal.addEventListener('abort', onAbort, { once: true });
    }
    const req = { streamId, kind, baseUrl: o.baseUrl || null, model: o.apiId || o.model, messages, options, keyName: o.keyName || null, maxTokens: o.maxTokens || null, source: o.source || null };
    call('local_ai_chat', { req, onEvent: channel(push) })
      .then(() => push({ type: '_end' }), e => push({ type: 'error', code: e.code === 'invalid' ? 'provider_down' : e.code, message: e.message }));
    let finished = false;
    try {
      for (;;) {
        if (!queue.length) await new Promise(r => { wake = r; });
        const d = queue.shift();
        if (d.type === '_abort') throw new DOMException('Aborted', 'AbortError');
        if (d.type === 'start') { if (o.onOpen) o.onOpen(); if (o.onModel) o.onModel(d.label); }
        else if (d.type === 'delta') yield d.text;
        else if (d.type === 'done') {
          finished = true;
          if (o.onUsage && d.usage) o.onUsage(d.usage);
          if (o.onStop) o.onStop(d.stop_reason === 'length' ? 'max_tokens' : d.stop_reason);
        } else if (d.type === 'error') throw makeError(d.code, d.message);
        else if (d.type === '_end') {
          if (!finished) throw makeError('network', (o.source || 'The local AI server') + ' stopped before the answer finished.');
          return;
        }
      }
    } finally {
      if (o.signal) o.signal.removeEventListener('abort', onAbort);
      if (!finished) call('local_ai_cancel', { streamId }).catch(() => {});
    }
  }
};

// --------------------------------------------------------- keys (Windows Credential Manager)
// Names: 'session:<name>' (readable here, e.g. 'session:refresh' for the login token) or
// 'provider:<id>' (write-only from the page: Rust reads it when it calls that server).
export const secrets = {
  /** Returns { name, last4 }. */
  set: (name, value) => call('secret_set', { name, value }),
  /** Only session: names. null when not saved. */
  get: name => call('secret_get', { name }),
  delete: name => call('secret_delete', { name }),
  /** [{ name, last4, updatedAt }] - never the values. */
  list: () => call('secret_list')
};

// ----------------------------------------------- local database (same names as api.js)
// SQLite copy of the backend's tables, per account (see app.useAccount). Bodies and results
// use the API's snake_case shapes, so app.js can swap `api` for `db` when offline.
export const db = {
  listChats: () => call('db_list_chats'),
  upsertChat: chat => call('db_upsert_chat', { chat }),
  patchChat: (chatId, patch) => call('db_patch_chat', { chatId, patch }),
  deleteChat: chatId => call('db_delete_chat', { chatId }),
  listMessages: chatId => call('db_list_messages', { chatId }),
  saveMessage: (chatId, message) => call('db_save_message', { chatId, message }),
  listProjects: () => call('db_list_projects'),
  getProject: projectId => call('db_get_project', { projectId }),
  upsertProject: project => call('db_upsert_project', { project }),
  patchProject: (projectId, patch) => call('db_patch_project', { projectId, patch }),
  deleteProject: projectId => call('db_delete_project', { projectId }),
  getFiles: (projectId, version) => call('db_get_files', { projectId, version: version == null ? null : version }),
  saveVersion: (projectId, body) => call('db_save_version', { projectId, body }),
  listVersions: projectId => call('db_list_versions', { projectId }),
  restore: (projectId, versionNo) => call('db_restore', { projectId, versionNo }),
  createRun: run => call('db_create_run', { run }),
  getRun: runId => call('db_get_run', { runId }),
  listRuns: (chatId, status) => call('db_list_runs', { chatId: chatId || null, status: status || null }),
  patchRun: (runId, patch) => call('db_patch_run', { runId, patch }),
  patchStep: (runId, idx, patch) => call('db_patch_step', { runId, idx, patch }),
  addUsage: (mode, provider, model, tokensIn, tokensOut) => call('db_add_usage', { mode, provider, model, tokensIn: tokensIn || 0, tokensOut: tokensOut || 0 })
};

export const settings = {
  get: key => call('settings_get', { key }),
  set: (key, value) => call('settings_set', { key, value }),
  all: () => call('settings_all')
};

export const desktop = { isDesktop, isTauri, call, channel, app, updates, projects, fs, tools, codemap, forgemd, git, run, policy, ai, secrets, db, settings };
export default desktop;

// Every Rust command, by name (checked against src-tauri/src/lib.rs by `cargo test`).
export const COMMANDS = [
  'app_info', 'account_use', 'open_external', 'update_check', 'update_install',
  'projects_root', 'project_create', 'project_open_folder', 'project_folders', 'project_folder',
  'project_forget', 'project_scan', 'project_reveal',
  'fs_read_text', 'fs_write_text', 'fs_write_files', 'fs_delete', 'fs_rename', 'fs_snapshot',
  'tool_search', 'tool_read_file', 'tool_list_files', 'codemap_build', 'forgemd_context',
  'git_ensure', 'git_checkpoint', 'git_undo', 'git_history', 'git_changes', 'git_status',
  'run_preview', 'run_start', 'run_stop', 'run_status', 'run_list',
  'policy_decide', 'policy_list', 'policy_forget',
  'local_ai_status', 'local_ai_chat', 'local_ai_cancel', 'app_probe',
  'secret_set', 'secret_get', 'secret_delete', 'secret_list',
  'db_list_chats', 'db_upsert_chat', 'db_patch_chat', 'db_delete_chat', 'db_list_messages', 'db_save_message',
  'db_list_projects', 'db_get_project', 'db_upsert_project', 'db_patch_project', 'db_delete_project',
  'db_get_files', 'db_save_version', 'db_list_versions', 'db_restore',
  'db_create_run', 'db_list_runs', 'db_get_run', 'db_patch_run', 'db_patch_step', 'db_add_usage',
  'settings_get', 'settings_set', 'settings_all'
];
