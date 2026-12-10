import { escapeTsString } from './identifiers.js';
import {
  clientWritableFields,
  renderInterfaceFields,
  renderSampleCreateObject,
  sampleCreateFields,
  sampleValueLiteral,
  tsTypeFor,
  writableFields,
} from './ts-types.js';
import type { CodegenBelongsTo, CodegenContract, CodegenEntity, CodegenField } from './types.js';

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
    files[`src/routes/${entity.plural}.ts`] = renderCrudRoutes(entity, contract);
  }

  if (contract.hasAuth) {
    files['src/auth/store.ts'] = renderAuthStore();
    files['src/auth/middleware.ts'] = renderAuthMiddleware();
    files['src/auth/routes.ts'] = renderAuthRoutes();
  }

  files['src/http.ts'] = renderHttpHelpers();
  files['src/server.ts'] = renderServer(contract, app);
  files['src/server.test.ts'] = renderServerTest(contract);

  if (files['README.md'] !== undefined) {
    files['README.md'] = enhanceNodeApiEndpoints(files['README.md'], contract);
  }
}

/** Replace or append the Endpoints section with generated CRUD / auth routes. */
export function enhanceNodeApiEndpoints(readme: string, contract: CodegenContract): string {
  const lines = [
    '## Endpoints',
    '',
    '- `GET /` — app name and greeting',
    '- `GET /health` — `{ "status": "ok" }`',
  ];
  if (contract.hasAuth) {
    lines.push(
      '- `POST /api/auth/register` — create account (stub; `409` if email already registered)',
      '- `POST /api/auth/login` — obtain Bearer token (stub)',
      '- `GET /api/auth/me` — current user (Bearer)',
    );
  }
  for (const entity of contract.crudEntities) {
    const base = `/api/${entity.plural}`;
    lines.push(
      `- \`GET ${base}\` — list ${entity.pluralLabel}`,
      `- \`POST ${base}\` — create ${entity.label}${contract.hasAuth ? ' (auth)' : ''}`,
      `- \`GET ${base}/:id\` — get ${entity.label}`,
      `- \`PATCH ${base}/:id\` — update ${entity.label}${contract.hasAuth ? ' (auth)' : ''}`,
      `- \`DELETE ${base}/:id\` — delete ${entity.label}${contract.hasAuth ? ' (auth)' : ''}`,
    );
    for (const child of entity.children) {
      const param = `${entity.varName}Id`;
      lines.push(
        `- \`GET ${base}/:${param}/${child.plural}\` — list ${child.pluralLabel} for a ${entity.label}`,
        `- \`POST ${base}/:${param}/${child.plural}\` — create ${child.label} under a ${entity.label}${contract.hasAuth ? ' (auth)' : ''}`,
      );
    }
  }
  lines.push(
    '',
    '## Relations (FK)',
    '',
    '- Belongs-to FK fields (e.g. `postId`) are required strings on create.',
    '- **400** — missing / wrong-type FK (same as other field validation).',
    '- **404** — FK points at a parent id that does not exist.',
    '- Parent **DELETE** uses **cascade** by default: child rows with that FK are removed.',
    '- If a relation is marked `restrict`, DELETE returns **409** while children exist.',
    '',
    '## CORS',
    '',
    'All responses (including errors) include CORS headers. `OPTIONS` preflight returns `204`.',
    '',
    '- `CORS_ORIGIN` — `Access-Control-Allow-Origin` (default `*`)',
    '- Allow-Methods: `GET,POST,PATCH,PUT,DELETE,OPTIONS`',
    '- Allow-Headers: `Content-Type, Authorization`',
    '',
  );

  const block = `${lines.join('\n')}\n`;
  const marker = '## Endpoints\n';
  const start = readme.indexOf(marker);
  if (start === -1) {
    const trimmed = readme.replace(/\s+$/, '');
    return `${trimmed}\n\n${block}`;
  }
  const after = readme.slice(start + marker.length);
  const nextHeading = after.search(/\n## /);
  const rest = nextHeading === -1 ? '' : after.slice(nextHeading);
  return `${readme.slice(0, start)}${block.replace(/\n$/, '')}${rest}`;
}

function ownershipField(entity: CodegenEntity): CodegenField | undefined {
  return entity.fields.find((field) => field.relation?.targetIsAuthUser === true);
}

function renderModel(entity: CodegenEntity): string {
  const repoCreateFields = effectiveWritableFields(entity.fields);
  const clientCreateFields = effectiveClientWritableFields(entity.fields);
  const updateFields = clientWritableFields(entity.fields);
  const owner = ownershipField(entity);
  const parseCreateReturn =
    owner !== undefined
      ? `Omit<${entity.name}CreateInput, ${escapeTsString(owner.name)}>`
      : `${entity.name}CreateInput`;
  const lines = [
    `/** ${entity.label} model (generated). */`,
    '',
    `export interface ${entity.name} {`,
    renderInterfaceFields(entity.fields),
    `}`,
    '',
    `export interface ${entity.name}CreateInput {`,
    renderInterfaceFields(repoCreateFields),
    `}`,
    '',
    `export interface ${entity.name}UpdateInput {`,
    ...updateFields.map((field) => `  ${field.name}?: ${tsTypeFor(field.type)};`),
    `}`,
    '',
    `export function parse${entity.name}Create(body: unknown): ${parseCreateReturn} | { error: string } {`,
    `  if (body === null || typeof body !== 'object') return { error: 'Body must be a JSON object' };`,
    `  const data = body as Record<string, unknown>;`,
    ...clientCreateFields.map((field) => renderParseField(field, 'create')),
    `  return {`,
    ...clientCreateFields.map(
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

function effectiveClientWritableFields(fields: CodegenField[]): CodegenField[] {
  const client = clientWritableFields(fields);
  if (client.length > 0) return client;
  return [{ name: 'title', type: 'string', required: true, label: 'title' }];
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
    `export function list${entity.name}By(field: string, value: string): ${entity.name}[] {`,
    `  return [...store.values()].filter(`,
    `    (item) => String((item as unknown as Record<string, unknown>)[field]) === value,`,
    `  );`,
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
    `export function delete${entity.name}By(field: string, value: string): number {`,
    `  let removed = 0;`,
    `  for (const [id, item] of store) {`,
    `    if (String((item as unknown as Record<string, unknown>)[field]) === value) {`,
    `      store.delete(id);`,
    `      removed += 1;`,
    `    }`,
    `  }`,
    `  return removed;`,
    `}`,
    '',
  ].join('\n');
}

function renderCrudRoutes(entity: CodegenEntity, contract: CodegenContract): string {
  const hasAuth = contract.hasAuth;
  const base = `/api/${entity.plural}`;
  const owner = ownershipField(entity);
  const authImport = hasAuth ? `import { requireAuthUser } from '../auth/middleware.ts';\n` : '';
  const authGuard = hasAuth
    ? [
        `    const auth = requireAuthUser(req);`,
        `    if ('status' in auth) {`,
        `      sendJson(res, auth.status, { error: auth.error });`,
        `      return true;`,
        `    }`,
        ``,
      ].join('\n')
    : '';

  const parentImports = entity.relations
    .filter((relation) => !relation.targetIsAuthUser)
    .map((relation) => {
      const parent = contract.crudEntities.find((item) => item.name === relation.target);
      if (!parent) return undefined;
      return `import { get${parent.name} } from '../repos/${parent.plural}-repo.ts';`;
    })
    .filter((line): line is string => line !== undefined);

  const childImportBlocks: string[] = [];
  for (const child of entity.children) {
    childImportBlocks.push(
      `import { parse${child.name}Create } from '../models/${child.plural}.ts';`,
      `import {`,
      `  create${child.name},`,
      `  delete${child.name}By,`,
      `  list${child.name}By,`,
      `} from '../repos/${child.plural}-repo.ts';`,
    );
  }

  const fkCreateCheck = renderFkChecks(entity, 'parsed', 'create');
  const fkUpdateCheck = renderFkChecks(entity, 'parsed', 'update');
  const spoofGuard = owner
    ? [
        `    {`,
        `      const rawOwner = (body.value as Record<string, unknown>).${owner.name};`,
        `      if (rawOwner !== undefined && rawOwner !== null && String(rawOwner) !== auth.user.id) {`,
        `        sendJson(res, 400, { error: ${escapeTsString(
          `${owner.name} must match the authenticated user`,
        )} });`,
        `        return true;`,
        `      }`,
        `    }`,
      ]
    : [];
  const ownerPatchGuard = owner
    ? [
        `    if (`,
        `      body.value !== null &&`,
        `      typeof body.value === 'object' &&`,
        `      Object.prototype.hasOwnProperty.call(body.value, ${escapeTsString(owner.name)})`,
        `    ) {`,
        `      sendJson(res, 400, { error: ${escapeTsString(`${owner.name} cannot be changed`)} });`,
        `      return true;`,
        `    }`,
      ]
    : [];
  const createCall = owner
    ? `    sendJson(res, 201, create${entity.name}({ ...parsed, ${owner.name}: auth.user.id }));`
    : `    sendJson(res, 201, create${entity.name}(parsed));`;

  const nestedHandlers = renderNestedChildHandlers(entity, contract, authGuard);

  return [
    `import type { IncomingMessage, ServerResponse } from 'node:http';`,
    '',
    authImport.trimEnd(),
    ...parentImports,
    ...childImportBlocks,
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
    `/** Handle CRUD (+ nested children) for ${entity.label}. Returns true when consumed. */`,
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
    `      sendJson(res, body.status, { error: body.error });`,
    `      return true;`,
    `    }`,
    `    const parsed = parse${entity.name}Create(body.value);`,
    `    if ('error' in parsed) {`,
    `      sendJson(res, 400, { error: parsed.error });`,
    `      return true;`,
    `    }`,
    ...spoofGuard,
    ...fkCreateCheck,
    createCall,
    `    return true;`,
    `  }`,
    '',
    ...nestedHandlers,
    '',
    `  const match = path.match(new RegExp(\`^\${BASE}/([^/]+)$\`));`,
    `  if (!match) return false;`,
    `  let id: string;`,
    `  try {`,
    `    id = decodeURIComponent(match[1]!);`,
    `  } catch {`,
    `    sendJson(res, 400, { error: 'Invalid path encoding' });`,
    `    return true;`,
    `  }`,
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
    `      sendJson(res, body.status, { error: body.error });`,
    `      return true;`,
    `    }`,
    ...ownerPatchGuard,
    `    const parsed = parse${entity.name}Update(body.value);`,
    `    if ('error' in parsed) {`,
    `      sendJson(res, 400, { error: parsed.error });`,
    `      return true;`,
    `    }`,
    ...fkUpdateCheck,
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
    ...renderCascadeOnDelete(entity),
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

function renderFkChecks(
  entity: CodegenEntity,
  parsedVar: string,
  mode: 'create' | 'update',
): string[] {
  const lines: string[] = [];
  for (const field of entity.fields) {
    const relation = field.relation;
    // Ownership FKs are set from the auth token, not the client body.
    if (!relation || relation.targetIsAuthUser) continue;
    const valueExpr =
      mode === 'update'
        ? `${parsedVar}.${field.name} !== undefined ? ${parsedVar}.${field.name} : undefined`
        : `${parsedVar}.${field.name}`;
    if (mode === 'update') {
      lines.push(`    if (${parsedVar}.${field.name} !== undefined) {`);
      lines.push(...renderParentLookup(relation, `${parsedVar}.${field.name}`, '      '));
      lines.push(`    }`);
    } else {
      lines.push(...renderParentLookup(relation, valueExpr, '    '));
    }
  }
  return lines;
}

function renderParentLookup(
  relation: CodegenBelongsTo,
  valueExpr: string,
  indent: string,
): string[] {
  const notFound = escapeTsString(`${relation.target} not found`);
  return [
    `${indent}if (!get${relation.target}(${valueExpr})) {`,
    `${indent}  sendJson(res, 404, { error: ${notFound} });`,
    `${indent}  return true;`,
    `${indent}}`,
  ];
}

function renderCascadeOnDelete(entity: CodegenEntity): string[] {
  if (entity.children.length === 0) return [];
  const lines: string[] = [
    `    if (!get${entity.name}(id)) {`,
    `      sendJson(res, 404, { error: 'Not Found' });`,
    `      return true;`,
    `    }`,
  ];
  for (const child of entity.children) {
    if (child.onDelete === 'restrict') {
      lines.push(
        `    if (list${child.name}By(${escapeTsString(child.foreignKey)}, id).length > 0) {`,
        `      sendJson(res, 409, { error: ${escapeTsString(
          `Cannot delete ${entity.label}: related ${child.pluralLabel} exist`,
        )} });`,
        `      return true;`,
        `    }`,
      );
    }
  }
  for (const child of entity.children) {
    if (child.onDelete === 'cascade') {
      lines.push(`    delete${child.name}By(${escapeTsString(child.foreignKey)}, id);`);
    }
  }
  return lines;
}

function renderNestedChildHandlers(
  entity: CodegenEntity,
  contract: CodegenContract,
  authGuard: string,
): string[] {
  const lines: string[] = [];
  for (const child of entity.children) {
    const childEntity = contract.crudEntities.find((item) => item.name === child.name);
    if (!childEntity) continue;
    const param = `${entity.varName}Id`;
    const postAuth = authGuard
      ? authGuard
          .split('\n')
          .map((line) => (line.trim() === '' ? '' : `      ${line.trim()}`))
          .join('\n') + '\n'
      : '';
    // Other non-ownership FKs on the child still need parent checks; path FK is injected.
    const otherFkChecks = renderFkChecks(
      {
        ...childEntity,
        fields: childEntity.fields.filter((field) => field.name !== child.foreignKey),
      },
      'parsed',
      'create',
    ).map((line) => `    ${line}`);
    const childOwner = ownershipField(childEntity);
    const nestedSpoofGuard = childOwner
      ? [
          `        {`,
          `          const rawOwner = (body.value as Record<string, unknown>).${childOwner.name};`,
          `          if (rawOwner !== undefined && rawOwner !== null && String(rawOwner) !== auth.user.id) {`,
          `            sendJson(res, 400, { error: ${escapeTsString(
            `${childOwner.name} must match the authenticated user`,
          )} });`,
          `            return true;`,
          `          }`,
          `        }`,
        ]
      : [];
    const nestedCreateCall = childOwner
      ? `        sendJson(res, 201, create${child.name}({ ...parsed, ${childOwner.name}: auth.user.id }));`
      : `        sendJson(res, 201, create${child.name}(parsed));`;

    lines.push(
      `  {`,
      `    const nested = path.match(new RegExp(\`^\${BASE}/([^/]+)/${child.plural}$\`));`,
      `    if (nested) {`,
      `      let ${param}: string;`,
      `      try {`,
      `        ${param} = decodeURIComponent(nested[1]!);`,
      `      } catch {`,
      `        sendJson(res, 400, { error: 'Invalid path encoding' });`,
      `        return true;`,
      `      }`,
      `      if (!get${entity.name}(${param})) {`,
      `        sendJson(res, 404, { error: ${escapeTsString(`${entity.label} not found`)} });`,
      `        return true;`,
      `      }`,
      `      if (method === 'GET') {`,
      `        sendJson(res, 200, list${child.name}By(${escapeTsString(child.foreignKey)}, ${param}));`,
      `        return true;`,
      `      }`,
      `      if (method === 'POST') {`,
      postAuth,
      `        const body = await readJsonBody(req);`,
      `        if ('error' in body) {`,
      `          sendJson(res, body.status, { error: body.error });`,
      `          return true;`,
      `        }`,
      `        const raw = (body.value ?? {}) as Record<string, unknown>;`,
      `        raw[${escapeTsString(child.foreignKey)}] = ${param};`,
      `        const parsed = parse${child.name}Create(raw);`,
      `        if ('error' in parsed) {`,
      `          sendJson(res, 400, { error: parsed.error });`,
      `          return true;`,
      `        }`,
      ...nestedSpoofGuard,
      ...otherFkChecks,
      nestedCreateCall,
      `        return true;`,
      `      }`,
      `      sendJson(res, 405, { error: 'Method Not Allowed' });`,
      `      return true;`,
      `    }`,
      `  }`,
      '',
    );
  }
  return lines;
}

function renderHttpHelpers(): string {
  return [
    `import type { IncomingMessage, ServerResponse } from 'node:http';`,
    '',
    `/** Max JSON body size accepted by the generated API (1 MiB). */`,
    `export const MAX_JSON_BODY_BYTES = 1_000_000;`,
    '',
    `/** CORS Allow-Origin; override with CORS_ORIGIN (default '*'). */`,
    `export const CORS_ORIGIN = process.env.CORS_ORIGIN?.trim() || '*';`,
    '',
    `export function corsHeaders(): Record<string, string> {`,
    `  return {`,
    `    'Access-Control-Allow-Origin': CORS_ORIGIN,`,
    `    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',`,
    `    'Access-Control-Allow-Headers': 'Content-Type, Authorization',`,
    `  };`,
    `}`,
    '',
    `export function sendJson(res: ServerResponse, status: number, body: unknown): void {`,
    `  const headers = { ...corsHeaders() };`,
    `  if (status === 204) {`,
    `    res.writeHead(204, headers);`,
    `    res.end();`,
    `    return;`,
    `  }`,
    `  res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' });`,
    `  res.end(JSON.stringify(body));`,
    `}`,
    '',
    `/** Respond to CORS preflight with 204 + Allow-* headers. */`,
    `export function handleCorsPreflight(req: IncomingMessage, res: ServerResponse): boolean {`,
    `  if ((req.method ?? 'GET') !== 'OPTIONS') return false;`,
    `  res.writeHead(204, corsHeaders());`,
    `  res.end();`,
    `  return true;`,
    `}`,
    '',
    `export async function readJsonBody(`,
    `  req: IncomingMessage,`,
    `): Promise<{ value: unknown } | { error: string; status: number }> {`,
    `  const chunks: Buffer[] = [];`,
    `  let total = 0;`,
    `  for await (const chunk of req) {`,
    `    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;`,
    `    total += buf.length;`,
    `    if (total > MAX_JSON_BODY_BYTES) {`,
    `      req.resume();`,
    `      return { error: 'Request body too large', status: 413 };`,
    `    }`,
    `    chunks.push(buf);`,
    `  }`,
    `  if (chunks.length === 0) return { value: {} };`,
    `  const raw = Buffer.concat(chunks).toString('utf8');`,
    `  try {`,
    `    return { value: JSON.parse(raw) as unknown };`,
    `  } catch {`,
    `    return { error: 'Invalid JSON body', status: 400 };`,
    `  }`,
    `}`,
    '',
  ].join('\n');
}

function renderAuthStore(): string {
  return [
    `/**`,
    ` * AUTH STUB — not for production.`,
    ` * Passwords are stored with a reversible stub prefix (not a real hash).`,
    ` * Session tokens are random UUIDs kept only in memory.`,
    ` * Replace this module before any real deployment.`,
    ` */`,
    `import { randomUUID } from 'node:crypto';`,
    '',
    `export interface AuthUser {`,
    `  id: string;`,
    `  email: string;`,
    `  passwordHash: string;`,
    `  createdAt: string;`,
    `}`,
    '',
    `const users = new Map<string, AuthUser>();`,
    `const tokens = new Map<string, string>();`,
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
    `    id: randomUUID(),`,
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
    `  const token = randomUUID();`,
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
    `/** Look up a registered user by id (for belongs-to userId FK checks). */`,
    `export function getUserById(id: string): Omit<AuthUser, 'passwordHash'> | undefined {`,
    `  const user = users.get(id);`,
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
    `import { userFromToken, type AuthUser } from './store.ts';`,
    '',
    `export function requireAuthUser(`,
    `  req: IncomingMessage,`,
    `): { user: Omit<AuthUser, 'passwordHash'> } | { status: number; error: string } {`,
    `  const header = req.headers.authorization;`,
    `  if (header === undefined || !header.startsWith('Bearer ')) {`,
    `    return { status: 401, error: 'Missing Bearer token' };`,
    `  }`,
    `  const token = header.slice('Bearer '.length).trim();`,
    `  const user = userFromToken(token);`,
    `  if (!user) {`,
    `    return { status: 401, error: 'Invalid token' };`,
    `  }`,
    `  return { user };`,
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
    `      sendJson(res, body.status, { error: body.error });`,
    `      return true;`,
    `    }`,
    `    const data = body.value as Record<string, unknown>;`,
    `    const email = typeof data.email === 'string' ? data.email : '';`,
    `    const password = typeof data.password === 'string' ? data.password : '';`,
    `    const result = registerUser(email, password);`,
    `    if ('error' in result) {`,
    `      const status = result.error === 'Email already registered' ? 409 : 400;`,
    `      sendJson(res, status, { error: result.error });`,
    `      return true;`,
    `    }`,
    `    sendJson(res, 201, { id: result.id, email: result.email, createdAt: result.createdAt });`,
    `    return true;`,
    `  }`,
    '',
    `  if (method === 'POST' && path === '/api/auth/login') {`,
    `    const body = await readJsonBody(req);`,
    `    if ('error' in body) {`,
    `      sendJson(res, body.status, { error: body.error });`,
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
    `import { handleCorsPreflight, sendJson } from './http.ts';`,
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
    `    if (handleCorsPreflight(req, res)) return;`,
    '',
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
  // Prefer a parent entity with children so nested/cascade tests are emitted.
  const entity =
    contract.crudEntities.find((item) => item.children.length > 0) ?? contract.crudEntities[0];
  const crudTests = entity
    ? contract.hasAuth
      ? renderAuthCrudTests(entity, contract)
      : renderOpenCrudTests(entity, contract)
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
    `  assert.equal(res.headers.get('access-control-allow-origin'), '*');`,
    `});`,
    '',
    `test('OPTIONS preflight returns 204 with CORS headers', async () => {`,
    `  const res = await fetch(\`\${baseUrl}/api/anything\`, {`,
    `    method: 'OPTIONS',`,
    `    headers: {`,
    `      'access-control-request-method': 'POST',`,
    `      'access-control-request-headers': 'content-type, authorization',`,
    `    },`,
    `  });`,
    `  assert.equal(res.status, 204);`,
    `  assert.equal(res.headers.get('access-control-allow-origin'), '*');`,
    `  assert.match(res.headers.get('access-control-allow-methods') ?? '', /GET/);`,
    `  assert.match(res.headers.get('access-control-allow-methods') ?? '', /OPTIONS/);`,
    `  assert.match(res.headers.get('access-control-allow-headers') ?? '', /Authorization/i);`,
    `});`,
    '',
    `test('unknown route returns 404', async () => {`,
    `  const res = await fetch(\`\${baseUrl}/nope\`);`,
    `  assert.equal(res.status, 404);`,
    `  assert.equal(res.headers.get('access-control-allow-origin'), '*');`,
    `});`,
    ...crudTests,
    '',
  ].join('\n');
}

function renderOpenCrudTests(entity: CodegenEntity, contract: CodegenContract): string[] {
  const base = `/api/${entity.plural}`;
  const setup = renderRelationTestSetup(entity, contract, false);
  const createObject = renderSampleCreateObject(entity.fields);
  const primary =
    sampleCreateFields(entity.fields).find((field) => field.relation === undefined) ??
    sampleCreateFields(entity.fields)[0]!;
  const createAssert = sampleValueLiteral(primary, 'create');
  const patchObject = `{\n    ${primary.name}: ${sampleValueLiteral(primary, 'patch')},\n  }`;
  const patchAssert = sampleValueLiteral(primary, 'patch');
  const relationTests = renderRelationExtraTests(entity, contract, false);
  return [
    '',
    `test('CRUD ${entity.plural} create/list/get/patch/delete', async () => {`,
    ...setup,
    `  const created = await fetch(\`\${baseUrl}${base}\`, {`,
    `    method: 'POST',`,
    `    headers: { 'content-type': 'application/json' },`,
    `    body: JSON.stringify(${createObject}),`,
    `  });`,
    `  assert.equal(created.status, 201);`,
    `  const item = (await created.json()) as { id: string; ${primary.name}: ${tsTypeFor(primary.type)} };`,
    `  assert.equal(item.${primary.name}, ${createAssert});`,
    '',
    `  const listed = await fetch(\`\${baseUrl}${base}\`);`,
    `  assert.equal(listed.status, 200);`,
    `  assert.equal(((await listed.json()) as unknown[]).length, 1);`,
    '',
    `  const got = await fetch(\`\${baseUrl}${base}/\${item.id}\`);`,
    `  assert.equal(got.status, 200);`,
    '',
    `  const patched = await fetch(\`\${baseUrl}${base}/\${item.id}\`, {`,
    `    method: 'PATCH',`,
    `    headers: { 'content-type': 'application/json' },`,
    `    body: JSON.stringify(${patchObject}),`,
    `  });`,
    `  assert.equal(patched.status, 200);`,
    `  assert.equal(((await patched.json()) as { ${primary.name}: ${tsTypeFor(primary.type)} }).${primary.name}, ${patchAssert});`,
    '',
    `  const deleted = await fetch(\`\${baseUrl}${base}/\${item.id}\`, { method: 'DELETE' });`,
    `  assert.equal(deleted.status, 204);`,
    `});`,
    '',
    `test('malformed percent-encoding returns 400', async () => {`,
    `  const res = await fetch(\`\${baseUrl}${base}/%E0%A4%A\`);`,
    `  assert.equal(res.status, 400);`,
    `});`,
    ...relationTests,
  ];
}

/** Ensure parent rows (and auth user) exist so FK samples of `'1'` resolve. */
function renderRelationTestSetup(
  entity: CodegenEntity,
  contract: CodegenContract,
  withAuthHeader: boolean,
): string[] {
  const lines: string[] = [];
  const authHeader = withAuthHeader ? `,\n      authorization: \`Bearer \${token}\`` : '';
  for (const field of entity.fields) {
    const relation = field.relation;
    if (!relation || relation.targetIsAuthUser) continue;
    const parent = contract.crudEntities.find((item) => item.name === relation.target);
    if (!parent) continue;
    // Parents of the parent (e.g. none for Post) — only one level for tests.
    // Ownership FKs are set from the auth token, not the sample body.
    const parentBody = renderSampleCreateObject(
      parent.fields.filter((item) => item.relation === undefined),
    );
    lines.push(
      `  const parentRes = await fetch(\`\${baseUrl}/api/${parent.plural}\`, {`,
      `    method: 'POST',`,
      `    headers: { 'content-type': 'application/json'${authHeader} },`,
      `    body: JSON.stringify(${parentBody}),`,
      `  });`,
      `  assert.equal(parentRes.status, 201);`,
      `  const parentItem = (await parentRes.json()) as { id: string };`,
      `  assert.equal(parentItem.id, '1');`,
    );
  }
  return lines;
}

function renderRelationExtraTests(
  entity: CodegenEntity,
  contract: CodegenContract,
  withAuth: boolean,
): string[] {
  const lines: string[] = [];
  const fkField = entity.fields.find((field) => field.relation && !field.relation.targetIsAuthUser);
  if (!fkField?.relation) {
    // Still test children nested routes when this entity is a parent.
  } else {
    const parent = contract.crudEntities.find((item) => item.name === fkField.relation!.target);
    if (parent) {
      const base = `/api/${entity.plural}`;
      // Force invalid parent id for 404 test by replacing sample — build manually.
      const createFields = sampleCreateFields(entity.fields);
      const body404Lines = createFields.map((field) =>
        field.name === fkField.name
          ? `    ${field.name}: 'missing-parent',`
          : `    ${field.name}: ${sampleValueLiteral(field, 'create')},`,
      );
      const body400Lines = createFields
        .filter((field) => field.name !== fkField.name)
        .map((field) => `    ${field.name}: ${sampleValueLiteral(field, 'create')},`);

      const authHeaders = withAuth
        ? [
            `    headers: {`,
            `      'content-type': 'application/json',`,
            `      authorization: \`Bearer \${token}\`,`,
            `    },`,
          ]
        : [`    headers: { 'content-type': 'application/json' },`];

      const authSetup = withAuth
        ? [
            `  const registered = await fetch(\`\${baseUrl}/api/auth/register\`, {`,
            `    method: 'POST',`,
            `    headers: { 'content-type': 'application/json' },`,
            `    body: JSON.stringify({ email: 'fk@example.com', password: 'secret' }),`,
            `  });`,
            `  assert.ok(registered.status === 201 || registered.status === 409);`,
            `  const login = await fetch(\`\${baseUrl}/api/auth/login\`, {`,
            `    method: 'POST',`,
            `    headers: { 'content-type': 'application/json' },`,
            `    body: JSON.stringify({ email: 'fk@example.com', password: 'secret' }),`,
            `  });`,
            `  const { token } = (await login.json()) as { token: string };`,
          ]
        : [];

      lines.push(
        '',
        `test('FK ${fkField.name} missing returns 400; unknown parent returns 404', async () => {`,
        ...authSetup,
        ...renderRelationTestSetup(entity, contract, withAuth),
        `  const missing = await fetch(\`\${baseUrl}${base}\`, {`,
        `    method: 'POST',`,
        ...authHeaders,
        `    body: JSON.stringify({`,
        ...body400Lines,
        `    }),`,
        `  });`,
        `  assert.equal(missing.status, 400);`,
        '',
        `  const unknown = await fetch(\`\${baseUrl}${base}\`, {`,
        `    method: 'POST',`,
        ...authHeaders,
        `    body: JSON.stringify({`,
        ...body404Lines,
        `    }),`,
        `  });`,
        `  assert.equal(unknown.status, 404);`,
        `});`,
      );
    }
  }

  if (entity.children.length > 0) {
    const child = entity.children[0]!;
    const childEntity = contract.crudEntities.find((item) => item.name === child.name);
    if (childEntity) {
      const nested = `/api/${entity.plural}`;
      // Skip path FK and auth-user ownership FK — ownership comes from the token.
      const childWritable = sampleCreateFields(
        childEntity.fields.filter(
          (field) => field.name !== child.foreignKey && field.relation?.targetIsAuthUser !== true,
        ),
      );
      const childBodyLines = childWritable.map(
        (field) => `    ${field.name}: ${sampleValueLiteral(field, 'create')},`,
      );
      const authHeaders = withAuth
        ? [
            `    headers: {`,
            `      'content-type': 'application/json',`,
            `      authorization: \`Bearer \${token}\`,`,
            `    },`,
          ]
        : [`    headers: { 'content-type': 'application/json' },`];
      const authSetup = withAuth
        ? [
            `  const registered = await fetch(\`\${baseUrl}/api/auth/register\`, {`,
            `    method: 'POST',`,
            `    headers: { 'content-type': 'application/json' },`,
            `    body: JSON.stringify({ email: 'nest@example.com', password: 'secret' }),`,
            `  });`,
            `  assert.equal(registered.status, 201);`,
            `  const nestUser = (await registered.json()) as { id: string };`,
            `  const login = await fetch(\`\${baseUrl}/api/auth/login\`, {`,
            `    method: 'POST',`,
            `    headers: { 'content-type': 'application/json' },`,
            `    body: JSON.stringify({ email: 'nest@example.com', password: 'secret' }),`,
            `  });`,
            `  const { token } = (await login.json()) as { token: string };`,
          ]
        : [];

      const parentBodyLines = sampleCreateFields(entity.fields)
        .filter((field) => field.relation?.targetIsAuthUser !== true)
        .map((field) => `    ${field.name}: ${sampleValueLiteral(field, 'create')},`);

      const childOwner = ownershipField(childEntity);
      const childFk404Lines = sampleCreateFields(childEntity.fields).map((field) =>
        field.name === child.foreignKey
          ? `    ${field.name}: 'missing-parent',`
          : `    ${field.name}: ${sampleValueLiteral(field, 'create')},`,
      );
      const childFk400Lines = sampleCreateFields(childEntity.fields)
        .filter((field) => field.name !== child.foreignKey)
        .map((field) => `    ${field.name}: ${sampleValueLiteral(field, 'create')},`);

      const nestedOwnershipAssert =
        childOwner && withAuth
          ? [
              `  assert.equal(`,
              `    (childItem as { ${childOwner.name}?: string }).${childOwner.name},`,
              `    nestUser.id,`,
              `  );`,
            ]
          : [];

      lines.push(
        '',
        `test('nested /api/${entity.plural}/:id/${child.plural} list/create and cascade delete', async () => {`,
        ...authSetup,
        `  const parentBody: Record<string, unknown> = {`,
        ...parentBodyLines,
        `  };`,
        `  const parentCreated = await fetch(\`\${baseUrl}${nested}\`, {`,
        `    method: 'POST',`,
        ...authHeaders,
        `    body: JSON.stringify(parentBody),`,
        `  });`,
        `  assert.equal(parentCreated.status, 201);`,
        `  const parent = (await parentCreated.json()) as { id: string };`,
        '',
        `  const nestedCreate = await fetch(\`\${baseUrl}${nested}/\${parent.id}/${child.plural}\`, {`,
        `    method: 'POST',`,
        ...authHeaders,
        `    body: JSON.stringify({`,
        ...childBodyLines,
        `    }),`,
        `  });`,
        `  assert.equal(nestedCreate.status, 201);`,
        `  const childItem = (await nestedCreate.json()) as { id: string; ${child.foreignKey}: string };`,
        `  assert.equal(childItem.${child.foreignKey}, parent.id);`,
        ...nestedOwnershipAssert,
        '',
        `  const nestedList = await fetch(\`\${baseUrl}${nested}/\${parent.id}/${child.plural}\`);`,
        `  assert.equal(nestedList.status, 200);`,
        `  assert.equal(((await nestedList.json()) as unknown[]).length, 1);`,
        '',
        `  const missingFk = await fetch(\`\${baseUrl}/api/${child.plural}\`, {`,
        `    method: 'POST',`,
        ...authHeaders,
        `    body: JSON.stringify({`,
        ...childFk400Lines,
        `    }),`,
        `  });`,
        `  assert.equal(missingFk.status, 400);`,
        '',
        `  const unknownParent = await fetch(\`\${baseUrl}/api/${child.plural}\`, {`,
        `    method: 'POST',`,
        ...authHeaders,
        `    body: JSON.stringify({`,
        ...childFk404Lines,
        `    }),`,
        `  });`,
        `  assert.equal(unknownParent.status, 404);`,
        '',
        `  const deleted = await fetch(\`\${baseUrl}${nested}/\${parent.id}\`, {`,
        `    method: 'DELETE',`,
        ...(withAuth ? [`    headers: { authorization: \`Bearer \${token}\` },`] : []),
        `  });`,
        `  assert.equal(deleted.status, 204);`,
        '',
        `  const childrenAfter = await fetch(\`\${baseUrl}/api/${child.plural}\`);`,
        `  assert.equal(childrenAfter.status, 200);`,
        `  assert.equal(((await childrenAfter.json()) as unknown[]).length, 0);`,
        `});`,
      );
    }
  }

  return lines;
}

function renderAuthCrudTests(entity: CodegenEntity, contract: CodegenContract): string[] {
  const base = `/api/${entity.plural}`;
  const createObject = renderSampleCreateObject(entity.fields);
  const owner = ownershipField(entity);
  const relationTests = renderRelationExtraTests(entity, contract, true);
  const ownershipAssert = owner
    ? [
        `  assert.equal(`,
        `    (item as { ${owner.name}?: string }).${owner.name},`,
        `    registeredUser.id,`,
        `  );`,
      ]
    : [];
  const spoofTests = owner
    ? [
        '',
        `test('POST ${entity.plural} rejects spoofed ${owner.name}', async () => {`,
        `  const registered = await fetch(\`\${baseUrl}/api/auth/register\`, {`,
        `    method: 'POST',`,
        `    headers: { 'content-type': 'application/json' },`,
        `    body: JSON.stringify({ email: 'owner@example.com', password: 'secret' }),`,
        `  });`,
        `  assert.equal(registered.status, 201);`,
        `  const login = await fetch(\`\${baseUrl}/api/auth/login\`, {`,
        `    method: 'POST',`,
        `    headers: { 'content-type': 'application/json' },`,
        `    body: JSON.stringify({ email: 'owner@example.com', password: 'secret' }),`,
        `  });`,
        `  const { token } = (await login.json()) as { token: string };`,
        ...renderRelationTestSetup(entity, contract, true),
        `  const spoofBody = { ...(${createObject}), ${owner.name}: 'spoofed-user' };`,
        `  const spoofed = await fetch(\`\${baseUrl}${base}\`, {`,
        `    method: 'POST',`,
        `    headers: {`,
        `      'content-type': 'application/json',`,
        `      authorization: \`Bearer \${token}\`,`,
        `    },`,
        `    body: JSON.stringify(spoofBody),`,
        `  });`,
        `  assert.equal(spoofed.status, 400);`,
        `});`,
        '',
        `test('PATCH ${entity.plural} cannot change ${owner.name}', async () => {`,
        `  const registered = await fetch(\`\${baseUrl}/api/auth/register\`, {`,
        `    method: 'POST',`,
        `    headers: { 'content-type': 'application/json' },`,
        `    body: JSON.stringify({ email: 'patch-owner@example.com', password: 'secret' }),`,
        `  });`,
        `  assert.equal(registered.status, 201);`,
        `  const login = await fetch(\`\${baseUrl}/api/auth/login\`, {`,
        `    method: 'POST',`,
        `    headers: { 'content-type': 'application/json' },`,
        `    body: JSON.stringify({ email: 'patch-owner@example.com', password: 'secret' }),`,
        `  });`,
        `  const loginBody = (await login.json()) as { token: string; user: { id: string } };`,
        `  const token = loginBody.token;`,
        `  const registeredUser = loginBody.user;`,
        ...renderRelationTestSetup(entity, contract, true),
        `  const created = await fetch(\`\${baseUrl}${base}\`, {`,
        `    method: 'POST',`,
        `    headers: {`,
        `      'content-type': 'application/json',`,
        `      authorization: \`Bearer \${token}\`,`,
        `    },`,
        `    body: JSON.stringify(${createObject}),`,
        `  });`,
        `  assert.equal(created.status, 201);`,
        `  const item = (await created.json()) as { id: string; ${owner.name}: string };`,
        `  assert.equal(item.${owner.name}, registeredUser.id);`,
        `  const patched = await fetch(\`\${baseUrl}${base}/\${item.id}\`, {`,
        `    method: 'PATCH',`,
        `    headers: {`,
        `      'content-type': 'application/json',`,
        `      authorization: \`Bearer \${token}\`,`,
        `    },`,
        `    body: JSON.stringify({ ${owner.name}: 'other-user' }),`,
        `  });`,
        `  assert.equal(patched.status, 400);`,
        `  const got = await fetch(\`\${baseUrl}${base}/\${item.id}\`);`,
        `  assert.equal(((await got.json()) as { ${owner.name}: string }).${owner.name}, registeredUser.id);`,
        `});`,
      ]
    : [];
  return [
    '',
    `test('POST ${entity.plural} without token returns 401', async () => {`,
    `  const res = await fetch(\`\${baseUrl}${base}\`, {`,
    `    method: 'POST',`,
    `    headers: { 'content-type': 'application/json' },`,
    `    body: JSON.stringify(${createObject}),`,
    `  });`,
    `  assert.equal(res.status, 401);`,
    `});`,
    '',
    `test('CRUD ${entity.plural} with register/login token', async () => {`,
    `  const registered = await fetch(\`\${baseUrl}/api/auth/register\`, {`,
    `    method: 'POST',`,
    `    headers: { 'content-type': 'application/json' },`,
    `    body: JSON.stringify({ email: 'user@example.com', password: 'secret' }),`,
    `  });`,
    `  assert.equal(registered.status, 201);`,
    `  const registeredUser = (await registered.json()) as { id: string };`,
    '',
    `  const login = await fetch(\`\${baseUrl}/api/auth/login\`, {`,
    `    method: 'POST',`,
    `    headers: { 'content-type': 'application/json' },`,
    `    body: JSON.stringify({ email: 'user@example.com', password: 'secret' }),`,
    `  });`,
    `  assert.equal(login.status, 200);`,
    `  const { token } = (await login.json()) as { token: string };`,
    `  assert.ok(token.length > 0);`,
    '',
    ...renderRelationTestSetup(entity, contract, true),
    `  const createBody: Record<string, unknown> = ${createObject};`,
    `  const created = await fetch(\`\${baseUrl}${base}\`, {`,
    `    method: 'POST',`,
    `    headers: {`,
    `      'content-type': 'application/json',`,
    `      authorization: \`Bearer \${token}\`,`,
    `    },`,
    `    body: JSON.stringify(createBody),`,
    `  });`,
    `  assert.equal(created.status, 201);`,
    `  const item = (await created.json()) as { id: string };`,
    ...ownershipAssert,
    '',
    `  const deleted = await fetch(\`\${baseUrl}${base}/\${item.id}\`, {`,
    `    method: 'DELETE',`,
    `    headers: { authorization: \`Bearer \${token}\` },`,
    `  });`,
    `  assert.equal(deleted.status, 204);`,
    `});`,
    ...spoofTests,
    '',
    `test('malformed percent-encoding returns 400', async () => {`,
    `  const res = await fetch(\`\${baseUrl}${base}/%E0%A4%A\`);`,
    `  assert.equal(res.status, 400);`,
    `});`,
    ...relationTests,
  ];
}
