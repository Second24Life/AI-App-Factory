import { escapeTsString } from './identifiers.js';
import { renderInterfaceFields, tsTypeFor, writableFields } from './ts-types.js';
import type { CodegenContract, CodegenEntity, CodegenField } from './types.js';

/**
 * Overlay entity/auth source files onto a substituted node-api template tree.
 * Mutates `files` in place (adds / replaces keys).
 */
export function applyNodeApiCodegen(
  files: Record<string, string>,
  contract: CodegenContract,
  app: { name: string; slug: string },
): void {
  if (contract.crudEntities.length === 0 && !contract.hasAuth) {
    return;
  }

  for (const entity of contract.crudEntities) {
    files[`src/models/${entity.plural}.ts`] = renderModel(entity);
    files[`src/repos/${entity.plural}-repo.ts`] = renderRepo(entity);
    files[`src/routes/${entity.plural}.ts`] = renderCrudRoutes(entity, contract.hasAuth);
  }

  if (contract.hasAuth) {
    files['src/auth/store.ts'] = renderAuthStore();
    files['src/auth/middleware.ts'] = renderAuthMiddleware();
    files['src/auth/routes.ts'] = renderAuthRoutes();
  }

  files['src/http.ts'] = renderHttpHelpers();
  files['src/server.ts'] = renderServer(contract, app);
  files['src/server.test.ts'] = renderServerTest(contract);
}

function renderModel(entity: CodegenEntity): string {
  const createFields = effectiveWritableFields(entity.fields);
  const updateFields = writableFields(entity.fields);
  const lines = [
    `/** ${entity.label} model (generated). */`,
    '',
    `export interface ${entity.name} {`,
    renderInterfaceFields(entity.fields),
    `}`,
    '',
    `export interface ${entity.name}CreateInput {`,
    renderInterfaceFields(createFields),
    `}`,
    '',
    `export interface ${entity.name}UpdateInput {`,
    ...updateFields.map((field) => `  ${field.name}?: ${tsTypeFor(field.type)};`),
    `}`,
    '',
    `export function parse${entity.name}Create(body: unknown): ${entity.name}CreateInput | { error: string } {`,
    `  if (body === null || typeof body !== 'object') return { error: 'Body must be a JSON object' };`,
    `  const data = body as Record<string, unknown>;`,
    ...createFields.map((field) => renderParseField(field, 'create')),
    `  return {`,
    ...createFields.map(
      (field) => `    ${field.name}: data.${field.name} as ${tsTypeFor(field.type)},`,
    ),
    `  };`,
    `}`,
    '',
    `export function parse${entity.name}Update(body: unknown): ${entity.name}UpdateInput | { error: string } {`,
    `  if (body === null || typeof body !== 'object') return { error: 'Body must be a JSON object' };`,
    `  const data = body as Record<string, unknown>;`,
    `  const out: ${entity.name}UpdateInput = {};`,
    ...updateFields.map((field) => renderParseField(field, 'update')),
    `  return out;`,
    `}`,
    '',
  ];
  return lines.join('\n');
}

function effectiveWritableFields(fields: CodegenField[]): CodegenField[] {
  const writable = writableFields(fields);
  if (writable.length > 0) return writable;
  return [{ name: 'title', type: 'string', required: true, label: 'title' }];
}

function renderParseField(field: CodegenField, mode: 'create' | 'update'): string {
  const key = field.name;
  if (mode === 'update') {
    return [
      `  if (data.${key} !== undefined) {`,
      ...fieldTypeCheck(field, `    `),
      `    out.${key} = data.${key} as ${tsTypeFor(field.type)};`,
      `  }`,
    ].join('\n');
  }
  if (field.required) {
    return [...fieldTypeCheck(field, '  ', true)].join('\n');
  }
  return [
    `  if (data.${key} !== undefined && data.${key} !== null) {`,
    ...fieldTypeCheck(field, '    '),
    `  }`,
  ].join('\n');
}

function fieldTypeCheck(field: CodegenField, indent: string, required = false): string[] {
  const key = field.name;
  const ts = tsTypeFor(field.type);
  if (ts === 'string') {
    if (required) {
      return [
        `${indent}if (typeof data.${key} !== 'string' || data.${key}.trim() === '') {`,
        `${indent}  return { error: ${escapeTsString(`${field.label} must be a non-empty string`)} };`,
        `${indent}}`,
      ];
    }
    return [
      `${indent}if (typeof data.${key} !== 'string') {`,
      `${indent}  return { error: ${escapeTsString(`${field.label} must be a string`)} };`,
      `${indent}}`,
    ];
  }
  if (ts === 'number') {
    const check = required
      ? `typeof data.${key} !== 'number' || Number.isNaN(data.${key})`
      : `typeof data.${key} !== 'number' || Number.isNaN(data.${key})`;
    return [
      `${indent}if (${check}) {`,
      `${indent}  return { error: ${escapeTsString(`${field.label} must be a number`)} };`,
      `${indent}}`,
    ];
  }
  return [
    `${indent}if (typeof data.${key} !== 'boolean') {`,
    `${indent}  return { error: ${escapeTsString(`${field.label} must be a boolean`)} };`,
    `${indent}}`,
  ];
}

function renderRepo(entity: CodegenEntity): string {
  const createFields = effectiveWritableFields(entity.fields);
  const hasUpdatedAt = entity.fields.some((f) => f.name === 'updatedAt');
  const hasCreatedAt = entity.fields.some((f) => f.name === 'createdAt');

  const createBody = [
    `    id: nextId(),`,
    ...createFields.map((f) => `    ${f.name}: input.${f.name},`),
    hasCreatedAt ? `    createdAt: now,` : undefined,
    hasUpdatedAt ? `    updatedAt: now,` : undefined,
  ].filter((line): line is string => line !== undefined);

  return [
    `import type { ${entity.name}, ${entity.name}CreateInput, ${entity.name}UpdateInput } from '../models/${entity.plural}.ts';`,
    '',
    `const store = new Map<string, ${entity.name}>();`,
    `let seq = 1;`,
    '',
    `function nextId(): string {`,
    `  const id = String(seq);`,
    `  seq += 1;`,
    `  return id;`,
    `}`,
    '',
    `export function list${entity.name}(): ${entity.name}[] {`,
    `  return [...store.values()];`,
    `}`,
    '',
    `export function get${entity.name}(id: string): ${entity.name} | undefined {`,
    `  return store.get(id);`,
    `}`,
    '',
    `export function create${entity.name}(input: ${entity.name}CreateInput): ${entity.name} {`,
    `  const now = new Date().toISOString();`,
    `  const item: ${entity.name} = {`,
    ...createBody,
    `  };`,
    `  store.set(item.id, item);`,
    `  return item;`,
    `}`,
    '',
    `export function update${entity.name}(id: string, input: ${entity.name}UpdateInput): ${entity.name} | undefined {`,
    `  const existing = store.get(id);`,
    `  if (!existing) return undefined;`,
    `  const next: ${entity.name} = {`,
    `    ...existing,`,
    `    ...input,`,
    ...(hasUpdatedAt ? [`    updatedAt: new Date().toISOString(),`] : []),
    `  };`,
    `  store.set(id, next);`,
    `  return next;`,
    `}`,
    '',
    `export function delete${entity.name}(id: string): boolean {`,
    `  return store.delete(id);`,
    `}`,
    '',
  ].join('\n');
}

function renderCrudRoutes(entity: CodegenEntity, hasAuth: boolean): string {
  const base = `/api/${entity.plural}`;
  const authImport = hasAuth ? `import { requireAuth } from '../auth/middleware.ts';\n` : '';
  const authGuard = hasAuth
    ? [
        `    const authError = requireAuth(req);`,
        `    if (authError) {`,
        `      sendJson(res, authError.status, { error: authError.error });`,
        `      return true;`,
        `    }`,
        ``,
      ].join('\n')
    : '';

  return [
    `import type { IncomingMessage, ServerResponse } from 'node:http';`,
    '',
    authImport.trimEnd(),
    `import {`,
    `  parse${entity.name}Create,`,
    `  parse${entity.name}Update,`,
    `} from '../models/${entity.plural}.ts';`,
    `import {`,
    `  create${entity.name},`,
    `  delete${entity.name},`,
    `  get${entity.name},`,
    `  list${entity.name},`,
    `  update${entity.name},`,
    `} from '../repos/${entity.plural}-repo.ts';`,
    `import { readJsonBody, sendJson } from '../http.ts';`,
    '',
    `const BASE = ${escapeTsString(base)};`,
    '',
    `/** Handle CRUD for ${entity.label}. Returns true when the request was consumed. */`,
    `export async function handle${entity.name}Routes(`,
    `  req: IncomingMessage,`,
    `  res: ServerResponse,`,
    `  url: URL,`,
    `): Promise<boolean> {`,
    `  const path = url.pathname;`,
    `  const method = req.method ?? 'GET';`,
    '',
    `  if (method === 'GET' && path === BASE) {`,
    `    sendJson(res, 200, list${entity.name}());`,
    `    return true;`,
    `  }`,
    '',
    `  if (method === 'POST' && path === BASE) {`,
    authGuard,
    `    const body = await readJsonBody(req);`,
    `    if ('error' in body) {`,
    `      sendJson(res, 400, { error: body.error });`,
    `      return true;`,
    `    }`,
    `    const parsed = parse${entity.name}Create(body.value);`,
    `    if ('error' in parsed) {`,
    `      sendJson(res, 400, { error: parsed.error });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 201, create${entity.name}(parsed));`,
    `    return true;`,
    `  }`,
    '',
    `  const match = path.match(new RegExp(\`^\${BASE}/([^/]+)$\`));`,
    `  if (!match) return false;`,
    `  const id = decodeURIComponent(match[1]!);`,
    '',
    `  if (method === 'GET') {`,
    `    const item = get${entity.name}(id);`,
    `    if (!item) {`,
    `      sendJson(res, 404, { error: 'Not Found' });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 200, item);`,
    `    return true;`,
    `  }`,
    '',
    `  if (method === 'PATCH' || method === 'PUT') {`,
    authGuard,
    `    const body = await readJsonBody(req);`,
    `    if ('error' in body) {`,
    `      sendJson(res, 400, { error: body.error });`,
    `      return true;`,
    `    }`,
    `    const parsed = parse${entity.name}Update(body.value);`,
    `    if ('error' in parsed) {`,
    `      sendJson(res, 400, { error: parsed.error });`,
    `      return true;`,
    `    }`,
    `    const updated = update${entity.name}(id, parsed);`,
    `    if (!updated) {`,
    `      sendJson(res, 404, { error: 'Not Found' });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 200, updated);`,
    `    return true;`,
    `  }`,
    '',
    `  if (method === 'DELETE') {`,
    authGuard,
    `    if (!delete${entity.name}(id)) {`,
    `      sendJson(res, 404, { error: 'Not Found' });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 204, null);`,
    `    return true;`,
    `  }`,
    '',
    `  return false;`,
    `}`,
    '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

function renderHttpHelpers(): string {
  return [
    `import type { IncomingMessage, ServerResponse } from 'node:http';`,
    '',
    `export function sendJson(res: ServerResponse, status: number, body: unknown): void {`,
    `  if (status === 204) {`,
    `    res.writeHead(204);`,
    `    res.end();`,
    `    return;`,
    `  }`,
    `  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });`,
    `  res.end(JSON.stringify(body));`,
    `}`,
    '',
    `export async function readJsonBody(`,
    `  req: IncomingMessage,`,
    `): Promise<{ value: unknown } | { error: string }> {`,
    `  const chunks: Buffer[] = [];`,
    `  for await (const chunk of req) {`,
    `    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);`,
    `  }`,
    `  if (chunks.length === 0) return { value: {} };`,
    `  const raw = Buffer.concat(chunks).toString('utf8');`,
    `  try {`,
    `    return { value: JSON.parse(raw) as unknown };`,
    `  } catch {`,
    `    return { error: 'Invalid JSON body' };`,
    `  }`,
    `}`,
    '',
  ].join('\n');
}

function renderAuthStore(): string {
  return [
    `export interface AuthUser {`,
    `  id: string;`,
    `  email: string;`,
    `  passwordHash: string;`,
    `  createdAt: string;`,
    `}`,
    '',
    `const users = new Map<string, AuthUser>();`,
    `const tokens = new Map<string, string>();`,
    `let seq = 1;`,
    '',
    `function hashPassword(password: string): string {`,
    `  // Stub only — replace with a real password hash before production.`,
    `  return \`stub:\${password}\`;`,
    `}`,
    '',
    `export function registerUser(email: string, password: string): AuthUser | { error: string } {`,
    `  const normalized = email.trim().toLowerCase();`,
    `  if (normalized === '' || !normalized.includes('@')) {`,
    `    return { error: 'Valid email is required' };`,
    `  }`,
    `  if (password.length < 4) {`,
    `    return { error: 'Password must be at least 4 characters' };`,
    `  }`,
    `  for (const user of users.values()) {`,
    `    if (user.email === normalized) return { error: 'Email already registered' };`,
    `  }`,
    `  const user: AuthUser = {`,
    `    id: String(seq++),`,
    `    email: normalized,`,
    `    passwordHash: hashPassword(password),`,
    `    createdAt: new Date().toISOString(),`,
    `  };`,
    `  users.set(user.id, user);`,
    `  return user;`,
    `}`,
    '',
    `export function loginUser(`,
    `  email: string,`,
    `  password: string,`,
    `): { token: string; user: Omit<AuthUser, 'passwordHash'> } | { error: string } {`,
    `  const normalized = email.trim().toLowerCase();`,
    `  const user = [...users.values()].find((entry) => entry.email === normalized);`,
    `  if (!user || user.passwordHash !== hashPassword(password)) {`,
    `    return { error: 'Invalid email or password' };`,
    `  }`,
    `  const token = \`tok_\${user.id}_\${Date.now()}\`;`,
    `  tokens.set(token, user.id);`,
    `  return { token, user: publicUser(user) };`,
    `}`,
    '',
    `export function userFromToken(token: string): Omit<AuthUser, 'passwordHash'> | undefined {`,
    `  const userId = tokens.get(token);`,
    `  if (!userId) return undefined;`,
    `  const user = users.get(userId);`,
    `  return user ? publicUser(user) : undefined;`,
    `}`,
    '',
    `function publicUser(user: AuthUser): Omit<AuthUser, 'passwordHash'> {`,
    `  return { id: user.id, email: user.email, createdAt: user.createdAt };`,
    `}`,
    '',
  ].join('\n');
}

function renderAuthMiddleware(): string {
  return [
    `import type { IncomingMessage } from 'node:http';`,
    '',
    `import { userFromToken } from './store.ts';`,
    '',
    `export function requireAuth(`,
    `  req: IncomingMessage,`,
    `): { status: number; error: string } | null {`,
    `  const header = req.headers.authorization;`,
    `  if (header === undefined || !header.startsWith('Bearer ')) {`,
    `    return { status: 401, error: 'Missing Bearer token' };`,
    `  }`,
    `  const token = header.slice('Bearer '.length).trim();`,
    `  if (!userFromToken(token)) {`,
    `    return { status: 401, error: 'Invalid token' };`,
    `  }`,
    `  return null;`,
    `}`,
    '',
  ].join('\n');
}

function renderAuthRoutes(): string {
  return [
    `import type { IncomingMessage, ServerResponse } from 'node:http';`,
    '',
    `import { readJsonBody, sendJson } from '../http.ts';`,
    `import { loginUser, registerUser, userFromToken } from './store.ts';`,
    '',
    `export async function handleAuthRoutes(`,
    `  req: IncomingMessage,`,
    `  res: ServerResponse,`,
    `  url: URL,`,
    `): Promise<boolean> {`,
    `  const path = url.pathname;`,
    `  const method = req.method ?? 'GET';`,
    '',
    `  if (method === 'POST' && path === '/api/auth/register') {`,
    `    const body = await readJsonBody(req);`,
    `    if ('error' in body) {`,
    `      sendJson(res, 400, { error: body.error });`,
    `      return true;`,
    `    }`,
    `    const data = body.value as Record<string, unknown>;`,
    `    const email = typeof data.email === 'string' ? data.email : '';`,
    `    const password = typeof data.password === 'string' ? data.password : '';`,
    `    const result = registerUser(email, password);`,
    `    if ('error' in result) {`,
    `      sendJson(res, 400, { error: result.error });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 201, { id: result.id, email: result.email, createdAt: result.createdAt });`,
    `    return true;`,
    `  }`,
    '',
    `  if (method === 'POST' && path === '/api/auth/login') {`,
    `    const body = await readJsonBody(req);`,
    `    if ('error' in body) {`,
    `      sendJson(res, 400, { error: body.error });`,
    `      return true;`,
    `    }`,
    `    const data = body.value as Record<string, unknown>;`,
    `    const email = typeof data.email === 'string' ? data.email : '';`,
    `    const password = typeof data.password === 'string' ? data.password : '';`,
    `    const result = loginUser(email, password);`,
    `    if ('error' in result) {`,
    `      sendJson(res, 401, { error: result.error });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 200, result);`,
    `    return true;`,
    `  }`,
    '',
    `  if (method === 'GET' && path === '/api/auth/me') {`,
    `    const header = req.headers.authorization;`,
    `    const token =`,
    `      header !== undefined && header.startsWith('Bearer ')`,
    `        ? header.slice('Bearer '.length).trim()`,
    `        : '';`,
    `    const user = userFromToken(token);`,
    `    if (!user) {`,
    `      sendJson(res, 401, { error: 'Unauthorized' });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 200, user);`,
    `    return true;`,
    `  }`,
    '',
    `  return false;`,
    `}`,
    '',
  ].join('\n');
}

function renderServer(contract: CodegenContract, app: { name: string; slug: string }): string {
  const imports: string[] = [
    `import { createServer, type Server, type ServerResponse } from 'node:http';`,
    '',
    `import { sendJson } from './http.ts';`,
  ];

  if (contract.hasAuth) {
    imports.push(`import { handleAuthRoutes } from './auth/routes.ts';`);
  }
  for (const entity of contract.crudEntities) {
    imports.push(`import { handle${entity.name}Routes } from './routes/${entity.plural}.ts';`);
  }

  const handlers: string[] = [];
  if (contract.hasAuth) {
    handlers.push(`    if (await handleAuthRoutes(req, res, url)) return;`);
  }
  for (const entity of contract.crudEntities) {
    handlers.push(`    if (await handle${entity.name}Routes(req, res, url)) return;`);
  }

  return [
    ...imports,
    '',
    `export const APP_NAME = ${escapeTsString(app.slug)};`,
    '',
    `export function createAppServer(): Server {`,
    `  return createServer((req, res) => {`,
    `    void handleRequest(req, res);`,
    `  });`,
    `}`,
    '',
    `async function handleRequest(`,
    `  req: import('node:http').IncomingMessage,`,
    `  res: ServerResponse,`,
    `): Promise<void> {`,
    `  try {`,
    `    const url = new URL(req.url ?? '/', 'http://localhost');`,
    '',
    `    if (req.method === 'GET' && url.pathname === '/health') {`,
    `      sendJson(res, 200, { status: 'ok' });`,
    `      return;`,
    `    }`,
    '',
    `    if (req.method === 'GET' && url.pathname === '/') {`,
    `      sendJson(res, 200, { name: APP_NAME, message: ${escapeTsString(`Hello from ${app.name}`)} });`,
    `      return;`,
    `    }`,
    '',
    ...handlers,
    '',
    `    sendJson(res, 404, { error: 'Not Found' });`,
    `  } catch (error) {`,
    `    const message = error instanceof Error ? error.message : 'Internal Server Error';`,
    `    sendJson(res, 500, { error: message });`,
    `  }`,
    `}`,
    '',
  ].join('\n');
}

function renderServerTest(contract: CodegenContract): string {
  const entity = contract.crudEntities[0];
  const extra = entity
    ? [
        '',
        `test('CRUD ${entity.plural} list starts empty', async () => {`,
        `  const res = await fetch(\`\${baseUrl}/api/${entity.plural}\`);`,
        `  assert.equal(res.status, 200);`,
        `  assert.deepEqual(await res.json(), []);`,
        `});`,
      ]
    : [];

  return [
    `import assert from 'node:assert/strict';`,
    `import type { AddressInfo } from 'node:net';`,
    `import { after, before, test } from 'node:test';`,
    `import { createAppServer } from './server.ts';`,
    '',
    `const server = createAppServer();`,
    `let baseUrl = '';`,
    '',
    `before(async () => {`,
    `  await new Promise<void>((resolve) => server.listen(0, resolve));`,
    `  const { port } = server.address() as AddressInfo;`,
    `  baseUrl = \`http://localhost:\${port}\`;`,
    `});`,
    '',
    `after(() => {`,
    `  server.close();`,
    `});`,
    '',
    `test('GET /health returns ok', async () => {`,
    `  const res = await fetch(\`\${baseUrl}/health\`);`,
    `  assert.equal(res.status, 200);`,
    `  assert.deepEqual(await res.json(), { status: 'ok' });`,
    `});`,
    '',
    `test('unknown route returns 404', async () => {`,
    `  const res = await fetch(\`\${baseUrl}/nope\`);`,
    `  assert.equal(res.status, 404);`,
    `});`,
    ...extra,
    '',
  ].join('\n');
}
