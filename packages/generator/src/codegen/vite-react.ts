import { escapeTsString } from './identifiers.js';
import { renderInterfaceFields, tsTypeFor, writableFields } from './ts-types.js';
import type { CodegenContract, CodegenEntity, CodegenField } from './types.js';

/**
 * Overlay entity/auth UI files onto a substituted vite-react template tree.
 * Mutates `files` in place.
 */
export function applyViteReactCodegen(
  files: Record<string, string>,
  contract: CodegenContract,
  app: { name: string; description: string },
): void {
  if (contract.crudEntities.length === 0 && !contract.hasAuth) {
    return;
  }

  for (const entity of contract.crudEntities) {
    files[`src/models/${entity.plural}.ts`] = renderModel(entity);
    files[`src/mock/${entity.plural}-store.ts`] = renderMockStore(entity);
    files[`src/pages/${entity.name}ListPage.tsx`] = renderListPage(entity);
    files[`src/pages/${entity.name}FormPage.tsx`] = renderFormPage(entity);
  }

  if (contract.hasAuth) {
    files['src/auth/session.ts'] = renderAuthSession();
    files['src/pages/LoginPage.tsx'] = renderLoginPage();
  }

  if (contract.hasApi) {
    files['src/api/client.ts'] = renderApiClient(contract);
  }

  files['src/App.tsx'] = renderApp(contract, app);
  files['src/index.css'] = renderCss();
}

function renderModel(entity: CodegenEntity): string {
  const createFields = writableFields(entity.fields);
  return [
    `/** ${entity.label} model (generated). */`,
    '',
    `export interface ${entity.name} {`,
    renderInterfaceFields(entity.fields),
    `}`,
    '',
    `export interface ${entity.name}Input {`,
    renderInterfaceFields(
      createFields.length > 0
        ? createFields
        : [{ name: 'title', type: 'string', required: true, label: 'title' }],
    ),
    `}`,
    '',
  ].join('\n');
}

function renderMockStore(entity: CodegenEntity): string {
  const createFields = writableFields(entity.fields);
  const hasUpdatedAt = entity.fields.some((f) => f.name === 'updatedAt');
  const hasCreatedAt = entity.fields.some((f) => f.name === 'createdAt');

  return [
    `import type { ${entity.name}, ${entity.name}Input } from '../models/${entity.plural}';`,
    '',
    `let items: ${entity.name}[] = [];`,
    `let seq = 1;`,
    '',
    `export function list${entity.name}(): ${entity.name}[] {`,
    `  return items.map((item) => ({ ...item }));`,
    `}`,
    '',
    `export function get${entity.name}(id: string): ${entity.name} | undefined {`,
    `  const found = items.find((item) => item.id === id);`,
    `  return found ? { ...found } : undefined;`,
    `}`,
    '',
    `export function create${entity.name}(input: ${entity.name}Input): ${entity.name} {`,
    `  const now = new Date().toISOString();`,
    `  const item: ${entity.name} = {`,
    `    id: String(seq++),`,
    ...createFields.map((f) => `    ${f.name}: input.${f.name},`),
    ...(hasCreatedAt ? [`    createdAt: now,`] : []),
    ...(hasUpdatedAt ? [`    updatedAt: now,`] : []),
    `  };`,
    `  items = [...items, item];`,
    `  return { ...item };`,
    `}`,
    '',
    `export function update${entity.name}(id: string, input: ${entity.name}Input): ${entity.name} | undefined {`,
    `  const index = items.findIndex((item) => item.id === id);`,
    `  if (index < 0) return undefined;`,
    `  const existing = items[index]!;`,
    `  const next: ${entity.name} = {`,
    `    ...existing,`,
    ...createFields.map((f) => `    ${f.name}: input.${f.name},`),
    ...(hasUpdatedAt ? [`    updatedAt: new Date().toISOString(),`] : []),
    `  };`,
    `  items = items.map((item, i) => (i === index ? next : item));`,
    `  return { ...next };`,
    `}`,
    '',
    `export function delete${entity.name}(id: string): boolean {`,
    `  const before = items.length;`,
    `  items = items.filter((item) => item.id !== id);`,
    `  return items.length < before;`,
    `}`,
    '',
  ].join('\n');
}

function renderListPage(entity: CodegenEntity): string {
  const titleField =
    entity.fields.find((f) => f.name === 'title') ??
    entity.fields.find((f) => f.type === 'string' || f.type === 'text') ??
    entity.fields[0]!;

  return [
    `import { useState } from 'react';`,
    '',
    `import {`,
    `  delete${entity.name},`,
    `  list${entity.name},`,
    `} from '../mock/${entity.plural}-store';`,
    `import type { ${entity.name} } from '../models/${entity.plural}';`,
    '',
    `export interface ${entity.name}ListPageProps {`,
    `  onCreate: () => void;`,
    `  onEdit: (id: string) => void;`,
    `}`,
    '',
    `export function ${entity.name}ListPage({ onCreate, onEdit }: ${entity.name}ListPageProps) {`,
    `  const [items, setItems] = useState<${entity.name}[]>(() => list${entity.name}());`,
    '',
    `  function refresh(): void {`,
    `    setItems(list${entity.name}());`,
    `  }`,
    '',
    `  function onDelete(id: string): void {`,
    `    delete${entity.name}(id);`,
    `    refresh();`,
    `  }`,
    '',
    `  return (`,
    `    <section>`,
    `      <header className="row">`,
    `        <h2>{${escapeTsString(entity.pluralLabel)}}</h2>`,
    `        <button type="button" onClick={onCreate}>`,
    `          New`,
    `        </button>`,
    `      </header>`,
    `      {items.length === 0 ? (`,
    `        <p className="muted">No {${escapeTsString(entity.pluralLabel)}} yet.</p>`,
    `      ) : (`,
    `        <ul className="list">`,
    `          {items.map((item) => (`,
    `            <li key={item.id} className="row">`,
    `              <button type="button" className="link" onClick={() => onEdit(item.id)}>`,
    `                {String(item.${titleField.name})}`,
    `              </button>`,
    `              <button type="button" onClick={() => onDelete(item.id)}>`,
    `                Delete`,
    `              </button>`,
    `            </li>`,
    `          ))}`,
    `        </ul>`,
    `      )}`,
    `    </section>`,
    `  );`,
    `}`,
    '',
  ].join('\n');
}

function renderFormPage(entity: CodegenEntity): string {
  const fields = writableFields(entity.fields);
  const formFields =
    fields.length > 0
      ? fields
      : [{ name: 'title', type: 'string' as const, required: true, label: 'title' }];

  const initialState = formFields.map((f) => `    ${f.name}: ${defaultInputValue(f)},`).join('\n');

  const inputs = formFields.map((f) => renderFormInput(f)).join('\n');

  return [
    `import { useState, type FormEvent } from 'react';`,
    '',
    `import {`,
    `  create${entity.name},`,
    `  get${entity.name},`,
    `  update${entity.name},`,
    `} from '../mock/${entity.plural}-store';`,
    `import type { ${entity.name}Input } from '../models/${entity.plural}';`,
    '',
    `export interface ${entity.name}FormPageProps {`,
    `  id: string | null;`,
    `  onDone: () => void;`,
    `  onCancel: () => void;`,
    `}`,
    '',
    `export function ${entity.name}FormPage({ id, onDone, onCancel }: ${entity.name}FormPageProps) {`,
    `  const existing = id !== null ? get${entity.name}(id) : undefined;`,
    `  const [form, setForm] = useState<${entity.name}Input>(() =>`,
    `    existing`,
    `      ? {`,
    ...formFields.map(
      (f) => `          ${f.name}: existing.${f.name}${f.required ? '' : ' ?? undefined'},`,
    ),
    `        }`,
    `      : {`,
    initialState,
    `        },`,
    `  );`,
    `  const [error, setError] = useState<string | null>(null);`,
    '',
    `  function onSubmit(event: FormEvent): void {`,
    `    event.preventDefault();`,
    ...formFields
      .filter((f) => f.required && tsTypeFor(f.type) === 'string')
      .map(
        (f) =>
          `    if (typeof form.${f.name} !== 'string' || form.${f.name}.trim() === '') {\n      setError(${escapeTsString(`${f.label} is required`)});\n      return;\n    }`,
      ),
    `    if (id === null) {`,
    `      create${entity.name}(form);`,
    `    } else if (!update${entity.name}(id, form)) {`,
    `      setError('Item not found');`,
    `      return;`,
    `    }`,
    `    onDone();`,
    `  }`,
    '',
    `  return (`,
    `    <section>`,
    `      <h2>`,
    `        {id === null ? 'Create' : 'Edit'} {${escapeTsString(entity.label)}}`,
    `      </h2>`,
    `      <form onSubmit={onSubmit} className="stack">`,
    inputs,
    `        {error !== null ? <p className="error">{error}</p> : null}`,
    `        <div className="row">`,
    `          <button type="submit">Save</button>`,
    `          <button type="button" onClick={onCancel}>`,
    `            Cancel`,
    `          </button>`,
    `        </div>`,
    `      </form>`,
    `    </section>`,
    `  );`,
    `}`,
    '',
  ].join('\n');
}

function defaultInputValue(field: CodegenField): string {
  switch (tsTypeFor(field.type)) {
    case 'number':
      return '0';
    case 'boolean':
      return 'false';
    default:
      return "''";
  }
}

function renderFormInput(field: CodegenField): string {
  if (field.type === 'boolean') {
    return [
      `        <label className="row">`,
      `          <input`,
      `            type="checkbox"`,
      `            checked={Boolean(form.${field.name})}`,
      `            onChange={(event) => setForm({ ...form, ${field.name}: event.target.checked })}`,
      `          />`,
      `          {${escapeTsString(field.label)}}`,
      `        </label>`,
    ].join('\n');
  }
  if (field.type === 'number') {
    return [
      `        <label>`,
      `          {${escapeTsString(field.label)}}`,
      `          <input`,
      `            type="number"`,
      `            value={Number(form.${field.name} ?? 0)}`,
      `            onChange={(event) => setForm({ ...form, ${field.name}: Number(event.target.value) })}`,
      `            required={${field.required}}`,
      `          />`,
      `        </label>`,
    ].join('\n');
  }
  if (field.type === 'text') {
    return [
      `        <label>`,
      `          {${escapeTsString(field.label)}}`,
      `          <textarea`,
      `            value={String(form.${field.name} ?? '')}`,
      `            onChange={(event) => setForm({ ...form, ${field.name}: event.target.value })}`,
      `            required={${field.required}}`,
      `            rows={4}`,
      `          />`,
      `        </label>`,
    ].join('\n');
  }
  return [
    `        <label>`,
    `          {${escapeTsString(field.label)}}`,
    `          <input`,
    `            type="text"`,
    `            value={String(form.${field.name} ?? '')}`,
    `            onChange={(event) => setForm({ ...form, ${field.name}: event.target.value })}`,
    `            required={${field.required}}`,
    `          />`,
    `        </label>`,
  ].join('\n');
}

function renderAuthSession(): string {
  return [
    `const TOKEN_KEY = 'aaf_auth_token';`,
    `const EMAIL_KEY = 'aaf_auth_email';`,
    '',
    `export interface AuthSession {`,
    `  token: string;`,
    `  email: string;`,
    `}`,
    '',
    `export function loadSession(): AuthSession | null {`,
    `  const token = localStorage.getItem(TOKEN_KEY);`,
    `  const email = localStorage.getItem(EMAIL_KEY);`,
    `  if (!token || !email) return null;`,
    `  return { token, email };`,
    `}`,
    '',
    `export function saveSession(session: AuthSession): void {`,
    `  localStorage.setItem(TOKEN_KEY, session.token);`,
    `  localStorage.setItem(EMAIL_KEY, session.email);`,
    `}`,
    '',
    `export function clearSession(): void {`,
    `  localStorage.removeItem(TOKEN_KEY);`,
    `  localStorage.removeItem(EMAIL_KEY);`,
    `}`,
    '',
    `/** Stub login — accepts any non-empty email/password and stores a fake token. */`,
    `export function stubLogin(email: string, password: string): AuthSession | { error: string } {`,
    `  if (email.trim() === '' || !email.includes('@')) {`,
    `    return { error: 'Valid email is required' };`,
    `  }`,
    `  if (password.trim() === '') {`,
    `    return { error: 'Password is required' };`,
    `  }`,
    `  const session = { token: \`stub-\${Date.now()}\`, email: email.trim().toLowerCase() };`,
    `  saveSession(session);`,
    `  return session;`,
    `}`,
    '',
  ].join('\n');
}

function renderLoginPage(): string {
  return [
    `import { useState, type FormEvent } from 'react';`,
    '',
    `import { stubLogin, type AuthSession } from '../auth/session';`,
    '',
    `export interface LoginPageProps {`,
    `  onSuccess: (session: AuthSession) => void;`,
    `}`,
    '',
    `export function LoginPage({ onSuccess }: LoginPageProps) {`,
    `  const [email, setEmail] = useState('');`,
    `  const [password, setPassword] = useState('');`,
    `  const [error, setError] = useState<string | null>(null);`,
    '',
    `  function onSubmit(event: FormEvent): void {`,
    `    event.preventDefault();`,
    `    const result = stubLogin(email, password);`,
    `    if ('error' in result) {`,
    `      setError(result.error);`,
    `      return;`,
    `    }`,
    `    onSuccess(result);`,
    `  }`,
    '',
    `  return (`,
    `    <section>`,
    `      <h2>Login</h2>`,
    `      <form onSubmit={onSubmit} className="stack">`,
    `        <label>`,
    `          Email`,
    `          <input`,
    `            type="email"`,
    `            value={email}`,
    `            onChange={(event) => setEmail(event.target.value)}`,
    `            required`,
    `          />`,
    `        </label>`,
    `        <label>`,
    `          Password`,
    `          <input`,
    `            type="password"`,
    `            value={password}`,
    `            onChange={(event) => setPassword(event.target.value)}`,
    `            required`,
    `          />`,
    `        </label>`,
    `        {error !== null ? <p className="error">{error}</p> : null}`,
    `        <button type="submit">Sign in</button>`,
    `      </form>`,
    `      <p className="muted">Auth stub — any email/password works locally.</p>`,
    `    </section>`,
    `  );`,
    `}`,
    '',
  ].join('\n');
}

function renderApiClient(contract: CodegenContract): string {
  const entityTypes = contract.crudEntities
    .map((e) => `import type { ${e.name} } from '../models/${e.plural}';`)
    .join('\n');

  const methods = contract.crudEntities.flatMap((entity) => [
    `export async function list${entity.name}(): Promise<${entity.name}[]> {`,
    `  return apiFetch<${entity.name}[]>(\`/api/${entity.plural}\`);`,
    `}`,
    '',
    `export async function get${entity.name}(id: string): Promise<${entity.name}> {`,
    `  return apiFetch<${entity.name}>(\`/api/${entity.plural}/\${encodeURIComponent(id)}\`);`,
    `}`,
    '',
    `export async function create${entity.name}(body: unknown): Promise<${entity.name}> {`,
    `  return apiFetch<${entity.name}>(\`/api/${entity.plural}\`, { method: 'POST', body });`,
    `}`,
    '',
    `export async function update${entity.name}(id: string, body: unknown): Promise<${entity.name}> {`,
    `  return apiFetch<${entity.name}>(\`/api/${entity.plural}/\${encodeURIComponent(id)}\`, {`,
    `    method: 'PATCH',`,
    `    body,`,
    `  });`,
    `}`,
    '',
    `export async function delete${entity.name}(id: string): Promise<void> {`,
    `  await apiFetch<null>(\`/api/${entity.plural}/\${encodeURIComponent(id)}\`, { method: 'DELETE' });`,
    `}`,
    '',
  ]);

  const authMethods = contract.hasAuth
    ? [
        `export async function login(email: string, password: string): Promise<{ token: string }> {`,
        `  return apiFetch<{ token: string }>('/api/auth/login', {`,
        `    method: 'POST',`,
        `    body: { email, password },`,
        `  });`,
        `}`,
        '',
        `export async function register(email: string, password: string): Promise<unknown> {`,
        `  return apiFetch('/api/auth/register', {`,
        `    method: 'POST',`,
        `    body: { email, password },`,
        `  });`,
        `}`,
        '',
      ]
    : [];

  return [
    `/** Typed HTTP client for the companion API (generated). */`,
    '',
    entityTypes,
    '',
    `const DEFAULT_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? 'http://localhost:3000';`,
    '',
    `export type ApiClientOptions = {`,
    `  baseUrl?: string;`,
    `  token?: string | null;`,
    `};`,
    '',
    `let clientOptions: ApiClientOptions = {};`,
    '',
    `export function configureApiClient(options: ApiClientOptions): void {`,
    `  clientOptions = { ...clientOptions, ...options };`,
    `}`,
    '',
    `async function apiFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {`,
    `  const headers: Record<string, string> = { Accept: 'application/json' };`,
    `  if (init.body !== undefined) headers['Content-Type'] = 'application/json';`,
    `  if (clientOptions.token) headers.Authorization = \`Bearer \${clientOptions.token}\`;`,
    `  const res = await fetch(\`\${clientOptions.baseUrl ?? DEFAULT_BASE}\${path}\`, {`,
    `    method: init.method ?? 'GET',`,
    `    headers,`,
    `    body: init.body === undefined ? undefined : JSON.stringify(init.body),`,
    `  });`,
    `  if (!res.ok) {`,
    `    const text = await res.text();`,
    `    throw new Error(text || \`HTTP \${res.status}\`);`,
    `  }`,
    `  if (res.status === 204) return undefined as T;`,
    `  return (await res.json()) as T;`,
    `}`,
    '',
    ...authMethods,
    ...methods,
  ].join('\n');
}

function renderApp(contract: CodegenContract, app: { name: string; description: string }): string {
  const imports: string[] = [`import { useState } from 'react';`];
  if (contract.hasAuth) {
    imports.push(
      `import { clearSession, loadSession, type AuthSession } from './auth/session';`,
      `import { LoginPage } from './pages/LoginPage';`,
    );
  }
  for (const entity of contract.crudEntities) {
    imports.push(`import { ${entity.name}FormPage } from './pages/${entity.name}FormPage';`);
    imports.push(`import { ${entity.name}ListPage } from './pages/${entity.name}ListPage';`);
  }

  const viewUnion = [
    "'home'",
    ...(contract.hasAuth ? ["'login'"] : []),
    ...contract.crudEntities.flatMap((e) => [
      `'${e.plural}'`,
      `'${e.plural}-create'`,
      `'${e.plural}-edit'`,
    ]),
  ].join(' | ');

  const navButtons = contract.crudEntities
    .map(
      (e) =>
        `        <button type="button" className={view === '${e.plural}' || view.startsWith('${e.plural}-') ? 'active' : undefined} onClick={() => setView('${e.plural}')}>\n          {${escapeTsString(e.pluralLabel)}}\n        </button>`,
    )
    .join('\n');

  const viewBodies = contract.crudEntities
    .map((e) =>
      [
        `      {view === '${e.plural}' ? (`,
        `        <${e.name}ListPage`,
        `          onCreate={() => {`,
        `            setEditId(null);`,
        `            setView('${e.plural}-create');`,
        `          }}`,
        `          onEdit={(id) => {`,
        `            setEditId(id);`,
        `            setView('${e.plural}-edit');`,
        `          }}`,
        `        />`,
        `      ) : null}`,
        `      {view === '${e.plural}-create' || view === '${e.plural}-edit' ? (`,
        `        <${e.name}FormPage`,
        `          id={view === '${e.plural}-edit' ? editId : null}`,
        `          onDone={() => setView('${e.plural}')}`,
        `          onCancel={() => setView('${e.plural}')}`,
        `        />`,
        `      ) : null}`,
      ].join('\n'),
    )
    .join('\n');

  const authBlock = contract.hasAuth
    ? [
        `  const [session, setSession] = useState<AuthSession | null>(() => loadSession());`,
        '',
        `  if (view === 'login') {`,
        `    return (`,
        `      <main>`,
        `        <h1>{${escapeTsString(app.name)}}</h1>`,
        `        <LoginPage`,
        `          onSuccess={(next) => {`,
        `            setSession(next);`,
        `            setView('home');`,
        `          }}`,
        `        />`,
        `      </main>`,
        `    );`,
        `  }`,
      ].join('\n')
    : '';

  const authNav = contract.hasAuth
    ? [
        `        {session ? (`,
        `          <button`,
        `            type="button"`,
        `            onClick={() => {`,
        `              clearSession();`,
        `              setSession(null);`,
        `              setView('home');`,
        `            }}`,
        `          >`,
        `            Log out ({session.email})`,
        `          </button>`,
        `        ) : (`,
        `          <button type="button" onClick={() => setView('login')}>`,
        `            Login`,
        `          </button>`,
        `        )}`,
      ].join('\n')
    : '';

  return [
    ...imports,
    '',
    `type View = ${viewUnion};`,
    '',
    `export function App() {`,
    `  const [view, setView] = useState<View>('home');`,
    `  const [editId, setEditId] = useState<string | null>(null);`,
    authBlock,
    '',
    `  return (`,
    `    <main>`,
    `      <h1>{${escapeTsString(app.name)}}</h1>`,
    `      <p>{${escapeTsString(app.description)}}</p>`,
    `      <nav className="row">`,
    `        <button type="button" className={view === 'home' ? 'active' : undefined} onClick={() => setView('home')}>`,
    `          Home`,
    `        </button>`,
    navButtons,
    authNav,
    `      </nav>`,
    `      {view === 'home' ? (`,
    `        <p className="muted">Choose an entity above to manage records (local mock store).</p>`,
    `      ) : null}`,
    viewBodies,
    `    </main>`,
    `  );`,
    `}`,
    '',
  ].join('\n');
}

function renderCss(): string {
  return [
    `:root {`,
    `  font-family: "Segoe UI", "Helvetica Neue", sans-serif;`,
    `  line-height: 1.5;`,
    `  color: #14213d;`,
    `  background: linear-gradient(160deg, #f7f3ea 0%, #e7eef7 55%, #f3ebe3 100%);`,
    `  min-height: 100%;`,
    `}`,
    '',
    `body {`,
    `  margin: 0;`,
    `}`,
    '',
    `main {`,
    `  max-width: 42rem;`,
    `  margin: 3rem auto;`,
    `  padding: 0 1rem 3rem;`,
    `}`,
    '',
    `h1,`,
    `h2 {`,
    `  font-family: "Iowan Old Style", "Palatino Linotype", Palatino, serif;`,
    `  letter-spacing: -0.02em;`,
    `}`,
    '',
    `.row {`,
    `  display: flex;`,
    `  flex-wrap: wrap;`,
    `  gap: 0.5rem;`,
    `  align-items: center;`,
    `  justify-content: space-between;`,
    `}`,
    '',
    `nav.row {`,
    `  margin: 1rem 0 1.5rem;`,
    `  justify-content: flex-start;`,
    `}`,
    '',
    `.stack {`,
    `  display: grid;`,
    `  gap: 0.75rem;`,
    `}`,
    '',
    `label {`,
    `  display: grid;`,
    `  gap: 0.25rem;`,
    `}`,
    '',
    `input,`,
    `textarea,`,
    `button {`,
    `  font: inherit;`,
    `}`,
    '',
    `button {`,
    `  cursor: pointer;`,
    `}`,
    '',
    `button.active {`,
    `  font-weight: 700;`,
    `}`,
    '',
    `.list {`,
    `  list-style: none;`,
    `  padding: 0;`,
    `  margin: 0;`,
    `  display: grid;`,
    `  gap: 0.5rem;`,
    `}`,
    '',
    `button.link {`,
    `  background: none;`,
    `  border: none;`,
    `  padding: 0;`,
    `  color: #0b3d91;`,
    `  text-decoration: underline;`,
    `}`,
    '',
    `.muted {`,
    `  opacity: 0.75;`,
    `}`,
    '',
    `.error {`,
    `  color: #8b1e1e;`,
    `}`,
    '',
  ].join('\n');
}
