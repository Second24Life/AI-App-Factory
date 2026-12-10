import { escapeTsString } from './identifiers.js';
import { clientWritableFields, renderInterfaceFields, tsTypeFor } from './ts-types.js';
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
    files[`src/mock/${entity.plural}-store.ts`] = renderMockStore(entity, contract);
    files[`src/data/${entity.plural}.ts`] = renderDataModule(entity, contract);
    files[`src/pages/${entity.name}ListPage.tsx`] = renderListPage(entity);
    files[`src/pages/${entity.name}FormPage.tsx`] = renderFormPage(entity, contract);
    if (entity.children.length > 0) {
      files[`src/pages/${entity.name}DetailPage.tsx`] = renderDetailPage(entity, contract);
    }
  }

  if (contract.hasAuth) {
    files['src/auth/session.ts'] = renderAuthSession();
    files['src/pages/LoginPage.tsx'] = renderLoginPage(contract.hasApi);
  }

  if (contract.hasApi) {
    files['src/api/client.ts'] = renderApiClient(contract);
    if (files['vite.config.ts'] !== undefined) {
      files['vite.config.ts'] = renderViteConfig();
    }
  }

  files['src/App.tsx'] = renderApp(contract, app);
  files['src/index.css'] = renderCss();

  if (files['README.md'] !== undefined) {
    files['README.md'] = enhanceViteReactReadme(files['README.md'], contract);
  }
}

function ownershipField(entity: CodegenEntity): CodegenField | undefined {
  return entity.fields.find((field) => field.relation?.targetIsAuthUser === true);
}

function renderModel(entity: CodegenEntity): string {
  const createFields = clientWritableFields(entity.fields);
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

function renderMockStore(entity: CodegenEntity, contract: CodegenContract): string {
  const createFields = clientWritableFields(entity.fields);
  const owner = ownershipField(entity);
  const hasUpdatedAt = entity.fields.some((f) => f.name === 'updatedAt');
  const hasCreatedAt = entity.fields.some((f) => f.name === 'createdAt');
  const seed = renderMockSeed(entity, contract);
  const sessionImport =
    owner !== undefined ? `import { loadSession } from '../auth/session';\n` : '';

  return [
    `import type { ${entity.name}, ${entity.name}Input } from '../models/${entity.plural}';`,
    sessionImport.trimEnd(),
    '',
    `let items: ${entity.name}[] = ${seed};`,
    `let seq = ${seed === '[]' ? '1' : '3'};`,
    '',
    `export function list${entity.name}(): ${entity.name}[] {`,
    `  return items.map((item) => ({ ...item }));`,
    `}`,
    '',
    `export function list${entity.name}By(field: string, value: string): ${entity.name}[] {`,
    `  return items`,
    `    .filter((item) => String((item as unknown as Record<string, unknown>)[field]) === value)`,
    `    .map((item) => ({ ...item }));`,
    `}`,
    '',
    `export function get${entity.name}(id: string): ${entity.name} | undefined {`,
    `  const found = items.find((item) => item.id === id);`,
    `  return found ? { ...found } : undefined;`,
    `}`,
    '',
    `export function create${entity.name}(input: ${entity.name}Input): ${entity.name} {`,
    `  const now = new Date().toISOString();`,
    ...(owner
      ? [`  const session = loadSession();`, `  const ${owner.name} = session?.userId ?? '1';`]
      : []),
    `  const item: ${entity.name} = {`,
    `    id: String(seq++),`,
    ...createFields.map((f) => `    ${f.name}: input.${f.name},`),
    ...(owner ? [`    ${owner.name},`] : []),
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

/** Seed a couple of related records so mock mode is not empty. */
function renderMockSeed(entity: CodegenEntity, _contract: CodegenContract): string {
  const now = '2020-01-01T00:00:00.000Z';
  const crudFk = entity.fields.find((field) => field.relation && !field.relation.targetIsAuthUser);
  const shouldSeed = Boolean(crudFk) || entity.children.length > 0;
  if (!shouldSeed) return '[]';

  const contentField =
    entity.fields.find((field) => field.name === 'body') ??
    entity.fields.find((field) => field.name === 'title') ??
    entity.fields.find((field) => field.type === 'string' || field.type === 'text');
  if (!contentField) return '[]';

  function row(id: string, content: string, parentId?: string): string {
    const parts = [`id: '${id}'`, `${contentField!.name}: '${content}'`];
    for (const field of entity.fields) {
      if (field.name === 'id' || field.name === contentField!.name) continue;
      if (field.name === 'createdAt' || field.name === 'updatedAt') {
        parts.push(`${field.name}: '${now}'`);
        continue;
      }
      if (field.relation && !field.relation.targetIsAuthUser && parentId) {
        parts.push(`${field.name}: '${parentId}'`);
        continue;
      }
      if (field.relation?.targetIsAuthUser) {
        parts.push(`${field.name}: '1'`);
        continue;
      }
      if (field.required && (field.type === 'string' || field.type === 'text')) {
        parts.push(`${field.name}: ''`);
      }
    }
    return `{ ${parts.join(', ')} }`;
  }

  if (crudFk) {
    return `[
  ${row('1', `Sample ${entity.label} on parent 1`, '1')},
  ${row('2', `Sample ${entity.label} on parent 2`, '2')},
]`;
  }
  return `[
  ${row('1', `Sample ${entity.label} 1`)},
  ${row('2', `Sample ${entity.label} 2`)},
]`;
}

function renderDataModule(entity: CodegenEntity, contract: CodegenContract): string {
  const apiImports = contract.hasApi
    ? [
        `import * as api from '../api/client';`,
        contract.hasAuth ? `import { loadSession } from '../auth/session';` : undefined,
      ].filter((line): line is string => line !== undefined)
    : [];

  return [
    `import type { ${entity.name}, ${entity.name}Input } from '../models/${entity.plural}';`,
    `import * as mock from '../mock/${entity.plural}-store';`,
    ...apiImports,
    '',
    `function useRemoteApi(): boolean {`,
    contract.hasApi
      ? [
          `  const base = (import.meta.env.VITE_API_BASE as string | undefined)?.trim().toLowerCase();`,
          `  // node-api companion emitted → relative /api (Vite proxy) by default.`,
          `  // VITE_API_BASE=mock forces the local store; absolute URL uses CORS.`,
          `  return base !== 'mock';`,
        ].join('\n')
      : [
          `  // vite-react only (no node-api companion) → always mock so \`npm run dev\` works offline.`,
          `  return false;`,
        ].join('\n'),
    `}`,
    '',
    `export async function list${entity.name}(): Promise<${entity.name}[]> {`,
    ...(contract.hasApi
      ? [
          `  if (useRemoteApi()) {`,
          ...(contract.hasAuth
            ? [
                `    const session = loadSession();`,
                `    api.configureApiClient({ token: session?.token ?? null });`,
              ]
            : []),
          `    return api.list${entity.name}();`,
          `  }`,
        ]
      : []),
    `  return mock.list${entity.name}();`,
    `}`,
    '',
    `export async function get${entity.name}(id: string): Promise<${entity.name} | undefined> {`,
    ...(contract.hasApi
      ? [
          `  if (useRemoteApi()) {`,
          ...(contract.hasAuth
            ? [
                `    const session = loadSession();`,
                `    api.configureApiClient({ token: session?.token ?? null });`,
              ]
            : []),
          `    return api.get${entity.name}(id);`,
          `  }`,
        ]
      : []),
    `  return mock.get${entity.name}(id);`,
    `}`,
    '',
    `export async function create${entity.name}(input: ${entity.name}Input): Promise<${entity.name}> {`,
    ...(contract.hasApi
      ? [
          `  if (useRemoteApi()) {`,
          ...(contract.hasAuth
            ? [
                `    const session = loadSession();`,
                `    api.configureApiClient({ token: session?.token ?? null });`,
              ]
            : []),
          `    return api.create${entity.name}(input);`,
          `  }`,
        ]
      : []),
    `  return mock.create${entity.name}(input);`,
    `}`,
    '',
    `export async function update${entity.name}(`,
    `  id: string,`,
    `  input: ${entity.name}Input,`,
    `): Promise<${entity.name} | undefined> {`,
    ...(contract.hasApi
      ? [
          `  if (useRemoteApi()) {`,
          ...(contract.hasAuth
            ? [
                `    const session = loadSession();`,
                `    api.configureApiClient({ token: session?.token ?? null });`,
              ]
            : []),
          `    return api.update${entity.name}(id, input);`,
          `  }`,
        ]
      : []),
    `  return mock.update${entity.name}(id, input);`,
    `}`,
    '',
    `export async function delete${entity.name}(id: string): Promise<boolean> {`,
    ...(contract.hasApi
      ? [
          `  if (useRemoteApi()) {`,
          ...(contract.hasAuth
            ? [
                `    const session = loadSession();`,
                `    api.configureApiClient({ token: session?.token ?? null });`,
              ]
            : []),
          `    await api.delete${entity.name}(id);`,
          `    return true;`,
          `  }`,
        ]
      : []),
    `  return mock.delete${entity.name}(id);`,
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
    `import { useEffect, useState } from 'react';`,
    '',
    `import {`,
    `  delete${entity.name},`,
    `  list${entity.name},`,
    `} from '../data/${entity.plural}';`,
    `import type { ${entity.name} } from '../models/${entity.plural}';`,
    '',
    `export interface ${entity.name}ListPageProps {`,
    `  onCreate: () => void;`,
    `  onEdit: (id: string) => void;`,
    `}`,
    '',
    `export function ${entity.name}ListPage({ onCreate, onEdit }: ${entity.name}ListPageProps) {`,
    `  const [items, setItems] = useState<${entity.name}[]>([]);`,
    `  const [error, setError] = useState<string | null>(null);`,
    '',
    `  async function refresh(): Promise<void> {`,
    `    try {`,
    `      setItems(await list${entity.name}());`,
    `      setError(null);`,
    `    } catch (err) {`,
    `      setError(err instanceof Error ? err.message : 'Failed to load');`,
    `    }`,
    `  }`,
    '',
    `  useEffect(() => {`,
    `    void refresh();`,
    `  }, []);`,
    '',
    `  async function onDelete(id: string): Promise<void> {`,
    `    await delete${entity.name}(id);`,
    `    await refresh();`,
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
    `      {error !== null ? <p className="error">{error}</p> : null}`,
    `      {items.length === 0 ? (`,
    `        <p className="muted">No {${escapeTsString(entity.pluralLabel)}} yet.</p>`,
    `      ) : (`,
    `        <ul className="list">`,
    `          {items.map((item) => (`,
    `            <li key={item.id} className="row">`,
    `              <button type="button" className="link" onClick={() => onEdit(item.id)}>`,
    `                {String(item.${titleField.name})}`,
    `              </button>`,
    `              <button type="button" onClick={() => void onDelete(item.id)}>`,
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

function renderFormPage(entity: CodegenEntity, contract: CodegenContract): string {
  const fields = clientWritableFields(entity.fields);
  const formFields =
    fields.length > 0
      ? fields
      : [{ name: 'title', type: 'string' as const, required: true, label: 'title' }];

  const existingFields = formFields
    .map((f) => `        ${f.name}: existing.${f.name}${f.required ? '' : ' ?? undefined'},`)
    .join('\n');

  const parentImports: string[] = [];
  for (const f of formFields) {
    if (!f.relation || f.relation.targetIsAuthUser) continue;
    const parent = contract.crudEntities.find((item) => item.name === f.relation!.target);
    if (!parent) continue;
    parentImports.push(
      `import { list${parent.name} } from '../data/${parent.plural}';`,
      `import type { ${parent.name} } from '../models/${parent.plural}';`,
    );
  }

  const parentState: string[] = [];
  const parentLoad: string[] = [];
  for (const f of formFields) {
    if (!f.relation || f.relation.targetIsAuthUser) continue;
    const parent = contract.crudEntities.find((item) => item.name === f.relation!.target);
    if (!parent) continue;
    parentState.push(
      `  const [${parent.pluralVar}, set${parent.name}Options] = useState<${parent.name}[]>([]);`,
    );
    parentLoad.push(
      `    void list${parent.name}()`,
      `      .then((rows) => set${parent.name}Options(rows))`,
      `      .catch(() => set${parent.name}Options([]));`,
    );
  }

  const inputs = formFields.map((f) => renderFormInput(f, contract)).join('\n');

  return [
    `import { useEffect, useState, type FormEvent } from 'react';`,
    '',
    ...parentImports,
    `import {`,
    `  create${entity.name},`,
    `  get${entity.name},`,
    `  update${entity.name},`,
    `} from '../data/${entity.plural}';`,
    `import type { ${entity.name}Input } from '../models/${entity.plural}';`,
    '',
    `export interface ${entity.name}FormPageProps {`,
    `  id: string | null;`,
    `  onDone: () => void;`,
    `  onCancel: () => void;`,
    `  initialValues?: Partial<${entity.name}Input>;`,
    `}`,
    '',
    `function blank${entity.name}Input(): ${entity.name}Input {`,
    `  return {`,
    ...formFields.map((f) => `    ${f.name}: ${defaultInputValue(f)},`),
    `  };`,
    `}`,
    '',
    `export function ${entity.name}FormPage({ id, onDone, onCancel, initialValues }: ${entity.name}FormPageProps) {`,
    `  const [form, setForm] = useState<${entity.name}Input>(() => ({ ...blank${entity.name}Input(), ...initialValues }));`,
    `  const [error, setError] = useState<string | null>(null);`,
    `  const [ready, setReady] = useState(id === null);`,
    ...parentState,
    '',
    `  useEffect(() => {`,
    ...parentLoad,
    `  }, []);`,
    '',
    `  useEffect(() => {`,
    `    if (id === null) {`,
    `      setForm({ ...blank${entity.name}Input(), ...initialValues });`,
    `      setReady(true);`,
    `      return;`,
    `    }`,
    `    void get${entity.name}(id)`,
    `      .then((existing) => {`,
    `        if (!existing) {`,
    `          setError('Item not found');`,
    `          setReady(true);`,
    `          return;`,
    `        }`,
    `        setForm({`,
    existingFields,
    `        });`,
    `        setReady(true);`,
    `      })`,
    `      .catch((err: unknown) => {`,
    `        setError(err instanceof Error ? err.message : 'Failed to load');`,
    `        setReady(true);`,
    `      });`,
    `  }, [id]);`,
    '',
    `  async function onSubmit(event: FormEvent): Promise<void> {`,
    `    event.preventDefault();`,
    ...formFields
      .filter((f) => f.required && tsTypeFor(f.type) === 'string')
      .map(
        (f) =>
          `    if (typeof form.${f.name} !== 'string' || form.${f.name}.trim() === '') {\n      setError(${escapeTsString(`${f.label} is required`)});\n      return;\n    }`,
      ),
    `    try {`,
    `      if (id === null) {`,
    `        await create${entity.name}(form);`,
    `      } else {`,
    `        const updated = await update${entity.name}(id, form);`,
    `        if (!updated) {`,
    `          setError('Item not found');`,
    `          return;`,
    `        }`,
    `      }`,
    `      onDone();`,
    `    } catch (err) {`,
    `      setError(err instanceof Error ? err.message : 'Save failed');`,
    `    }`,
    `  }`,
    '',
    `  if (!ready) {`,
    `    return (`,
    `      <section>`,
    `        <p className="muted">Loading…</p>`,
    `      </section>`,
    `    );`,
    `  }`,
    '',
    `  return (`,
    `    <section>`,
    `      <h2>`,
    `        {id === null ? 'Create' : 'Edit'} {${escapeTsString(entity.label)}}`,
    `      </h2>`,
    `      <form onSubmit={(event) => void onSubmit(event)} className="stack">`,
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

function renderDetailPage(entity: CodegenEntity, contract: CodegenContract): string {
  const titleField =
    entity.fields.find((f) => f.name === 'title') ??
    entity.fields.find((f) => f.type === 'string' || f.type === 'text') ??
    entity.fields[0]!;
  const child = entity.children[0]!;
  const childEntity = contract.crudEntities.find((item) => item.name === child.name)!;
  const childTitle =
    childEntity.fields.find((f) => f.name === 'body' || f.name === 'title') ??
    childEntity.fields.find((f) => f.type === 'string' || f.type === 'text') ??
    childEntity.fields[0]!;

  return [
    `import { useEffect, useState } from 'react';`,
    '',
    `import { get${entity.name} } from '../data/${entity.plural}';`,
    `import { list${child.name} } from '../data/${child.plural}';`,
    `import type { ${entity.name} } from '../models/${entity.plural}';`,
    `import type { ${child.name}, ${child.name}Input } from '../models/${child.plural}';`,
    `import { ${child.name}FormPage } from './${child.name}FormPage';`,
    '',
    `export interface ${entity.name}DetailPageProps {`,
    `  id: string;`,
    `  onBack: () => void;`,
    `  onEdit: () => void;`,
    `}`,
    '',
    `export function ${entity.name}DetailPage({ id, onBack, onEdit }: ${entity.name}DetailPageProps) {`,
    `  const [item, setItem] = useState<${entity.name} | null>(null);`,
    `  const [children, setChildren] = useState<${child.name}[]>([]);`,
    `  const [error, setError] = useState<string | null>(null);`,
    `  const [adding, setAdding] = useState(false);`,
    '',
    `  async function refresh(): Promise<void> {`,
    `    try {`,
    `      const row = await get${entity.name}(id);`,
    `      if (!row) {`,
    `        setError('Not found');`,
    `        return;`,
    `      }`,
    `      setItem(row);`,
    `      const all = await list${child.name}();`,
    `      setChildren(all.filter((childRow) => String(childRow.${child.foreignKey}) === id));`,
    `      setError(null);`,
    `    } catch (err) {`,
    `      setError(err instanceof Error ? err.message : 'Failed to load');`,
    `    }`,
    `  }`,
    '',
    `  useEffect(() => {`,
    `    void refresh();`,
    `  }, [id]);`,
    '',
    `  if (adding) {`,
    `    return (`,
    `      <${child.name}FormPage`,
    `        id={null}`,
    `        initialValues={{ ${child.foreignKey}: id } as Partial<${child.name}Input>}`,
    `        onDone={() => {`,
    `          setAdding(false);`,
    `          void refresh();`,
    `        }}`,
    `        onCancel={() => setAdding(false)}`,
    `      />`,
    `    );`,
    `  }`,
    '',
    `  return (`,
    `    <section className="stack">`,
    `      <div className="row">`,
    `        <button type="button" onClick={onBack}>`,
    `          Back`,
    `        </button>`,
    `        <button type="button" onClick={onEdit}>`,
    `          Edit`,
    `        </button>`,
    `      </div>`,
    `      {error !== null ? <p className="error">{error}</p> : null}`,
    `      {item ? (`,
    `        <>`,
    `          <h2>{String(item.${titleField.name})}</h2>`,
    `          <p className="muted">id: {item.id}</p>`,
    `        </>`,
    `      ) : (`,
    `        <p className="muted">Loading…</p>`,
    `      )}`,
    `      <header className="row">`,
    `        <h3>{${escapeTsString(child.pluralLabel)}}</h3>`,
    `        <button type="button" onClick={() => setAdding(true)}>`,
    `          Add {${escapeTsString(child.label)}}`,
    `        </button>`,
    `      </header>`,
    `      {children.length === 0 ? (`,
    `        <p className="muted">No {${escapeTsString(child.pluralLabel)}} yet.</p>`,
    `      ) : (`,
    `        <ul className="list">`,
    `          {children.map((childRow) => (`,
    `            <li key={childRow.id}>{String(childRow.${childTitle.name})}</li>`,
    `          ))}`,
    `        </ul>`,
    `      )}`,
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

function renderFormInput(field: CodegenField, contract: CodegenContract): string {
  if (field.relation && !field.relation.targetIsAuthUser) {
    const parent = contract.crudEntities.find((item) => item.name === field.relation!.target);
    if (parent) {
      const labelField =
        parent.fields.find((f) => f.name === 'title') ??
        parent.fields.find((f) => f.name === 'name') ??
        parent.fields.find((f) => f.type === 'string' || f.type === 'text') ??
        parent.fields.find((f) => f.name === 'id') ??
        parent.fields[0]!;
      return [
        `        <label>`,
        `          {${escapeTsString(parent.label)}}`,
        `          <select`,
        `            value={String(form.${field.name} ?? '')}`,
        `            onChange={(event) => setForm({ ...form, ${field.name}: event.target.value })}`,
        `            required={${field.required}}`,
        `          >`,
        `            <option value="">Select {${escapeTsString(parent.label)}}…</option>`,
        `            {${parent.pluralVar}.map((row) => (`,
        `              <option key={row.id} value={row.id}>`,
        `                {String(row.${labelField.name})}`,
        `              </option>`,
        `            ))}`,
        `          </select>`,
        `        </label>`,
      ].join('\n');
    }
  }
  if (field.relation?.targetIsAuthUser) {
    // Ownership comes from the stub login session — never collect userId in the form.
    return '';
  }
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
    `  userId: string;`,
    `}`,
    '',
    `const USER_ID_KEY = 'aaf_auth_user_id';`,
    '',
    `export function loadSession(): AuthSession | null {`,
    `  const token = localStorage.getItem(TOKEN_KEY);`,
    `  const email = localStorage.getItem(EMAIL_KEY);`,
    `  const userId = localStorage.getItem(USER_ID_KEY);`,
    `  if (!token || !email || !userId) return null;`,
    `  return { token, email, userId };`,
    `}`,
    '',
    `export function saveSession(session: AuthSession): void {`,
    `  localStorage.setItem(TOKEN_KEY, session.token);`,
    `  localStorage.setItem(EMAIL_KEY, session.email);`,
    `  localStorage.setItem(USER_ID_KEY, session.userId);`,
    `}`,
    '',
    `export function clearSession(): void {`,
    `  localStorage.removeItem(TOKEN_KEY);`,
    `  localStorage.removeItem(EMAIL_KEY);`,
    `  localStorage.removeItem(USER_ID_KEY);`,
    `}`,
    '',
    `/** Stub login — accepts any non-empty email/password and stores a fake token + user id. */`,
    `export function stubLogin(email: string, password: string): AuthSession | { error: string } {`,
    `  if (email.trim() === '' || !email.includes('@')) {`,
    `    return { error: 'Valid email is required' };`,
    `  }`,
    `  if (password.trim() === '') {`,
    `    return { error: 'Password is required' };`,
    `  }`,
    `  const session = {`,
    `    token: \`stub-\${Date.now()}\`,`,
    `    email: email.trim().toLowerCase(),`,
    `    userId: '1',`,
    `  };`,
    `  saveSession(session);`,
    `  return session;`,
    `}`,
    '',
  ].join('\n');
}

function renderLoginPage(hasApi: boolean): string {
  const imports = [
    `import { useState, type FormEvent } from 'react';`,
    '',
    `import { saveSession, stubLogin, type AuthSession } from '../auth/session';`,
  ];
  if (hasApi) {
    imports.push(`import * as api from '../api/client';`);
  }

  const remoteSubmit = hasApi
    ? [
        `  async function onSubmit(event: FormEvent): Promise<void> {`,
        `    event.preventDefault();`,
        `    setError(null);`,
        `    const mode = (import.meta.env.VITE_API_BASE as string | undefined)?.trim().toLowerCase();`,
        `    if (mode !== 'mock') {`,
        `      try {`,
        `        try {`,
        `          await api.register(email, password);`,
        `        } catch (err) {`,
        `          if (!api.isAlreadyRegisteredError(err)) throw err;`,
        `          // 409 / already registered — continue with login.`,
        `        }`,
        `        const { token, user } = await api.login(email, password);`,
        `        const session = {`,
        `          token,`,
        `          email: email.trim().toLowerCase(),`,
        `          userId: user.id,`,
        `        };`,
        `        saveSession(session);`,
        `        api.configureApiClient({ token });`,
        `        onSuccess(session);`,
        `      } catch (err) {`,
        `        setError(api.apiErrorMessage(err));`,
        `      }`,
        `      return;`,
        `    }`,
        `    const result = stubLogin(email, password);`,
        `    if ('error' in result) {`,
        `      setError(result.error);`,
        `      return;`,
        `    }`,
        `    onSuccess(result);`,
        `  }`,
      ]
    : [
        `  function onSubmit(event: FormEvent): void {`,
        `    event.preventDefault();`,
        `    const result = stubLogin(email, password);`,
        `    if ('error' in result) {`,
        `      setError(result.error);`,
        `      return;`,
        `    }`,
        `    onSuccess(result);`,
        `  }`,
      ];

  const hint = hasApi
    ? `Auth: API login by default (Vite /api proxy or VITE_API_BASE URL). Set VITE_API_BASE=mock for the local stub.`
    : `Auth stub — any email/password works locally.`;

  return [
    ...imports,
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
    ...remoteSubmit,
    '',
    `  return (`,
    `    <section>`,
    `      <h2>Login</h2>`,
    `      <form onSubmit={(event) => void onSubmit(event)} className="stack">`,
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
    `      <p className="muted">${hint}</p>`,
    `    </section>`,
    `  );`,
    `}`,
    '',
  ].join('\n');
}

function renderApiClient(contract: CodegenContract): string {
  const entityTypes = contract.crudEntities
    .map((e) => `import type { ${e.name}, ${e.name}Input } from '../models/${e.plural}';`)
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
    `export async function create${entity.name}(body: ${entity.name}Input): Promise<${entity.name}> {`,
    `  return apiFetch<${entity.name}>(\`/api/${entity.plural}\`, { method: 'POST', body });`,
    `}`,
    '',
    `export async function update${entity.name}(id: string, body: ${entity.name}Input): Promise<${entity.name}> {`,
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
        `export async function login(`,
        `  email: string,`,
        `  password: string,`,
        `): Promise<{ token: string; user: { id: string; email: string } }> {`,
        `  return apiFetch<{ token: string; user: { id: string; email: string } }>('/api/auth/login', {`,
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
    `/**`,
    ` * Empty string → same-origin relative URLs (\`/api/...\`) via the Vite dev proxy.`,
    ` * Absolute URL → direct fetch (needs CORS on the API).`,
    ` * \`mock\` is handled by data modules / LoginPage (never reaches fetch).`,
    ` */`,
    `function resolveApiBase(): string {`,
    `  const raw = (import.meta.env.VITE_API_BASE as string | undefined)?.trim();`,
    `  if (raw === undefined || raw === '' || raw.toLowerCase() === 'mock') return '';`,
    `  return raw.replace(/\\/$/, '');`,
    `}`,
    '',
    `const DEFAULT_BASE = resolveApiBase();`,
    '',
    `export type ApiClientOptions = {`,
    `  baseUrl?: string;`,
    `  token?: string | null;`,
    `};`,
    '',
    `export class ApiError extends Error {`,
    `  readonly status: number;`,
    `  constructor(status: number, message: string) {`,
    `    super(message);`,
    `    this.name = 'ApiError';`,
    `    this.status = status;`,
    `  }`,
    `}`,
    '',
    `/** True for register conflicts (HTTP 409 or "already registered" body). */`,
    `export function isAlreadyRegisteredError(err: unknown): boolean {`,
    `  if (err instanceof ApiError) {`,
    `    if (err.status === 409) return true;`,
    `    return /already registered/i.test(apiErrorMessage(err));`,
    `  }`,
    `  if (err instanceof Error) return /already registered/i.test(apiErrorMessage(err));`,
    `  return false;`,
    `}`,
    '',
    `/** Prefer \`{ "error": "..." }\` from API JSON bodies over the raw response text. */`,
    `export function apiErrorMessage(err: unknown): string {`,
    `  if (!(err instanceof Error)) return 'Request failed';`,
    `  const raw = err.message.trim();`,
    `  if (raw === '') return 'Request failed';`,
    `  try {`,
    `    const parsed = JSON.parse(raw) as { error?: unknown };`,
    `    if (typeof parsed.error === 'string' && parsed.error.trim() !== '') {`,
    `      return parsed.error.trim();`,
    `    }`,
    `  } catch {`,
    `    // not JSON`,
    `  }`,
    `  return raw;`,
    `}`,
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
    `    throw new ApiError(res.status, text || \`HTTP \${res.status}\`);`,
    `  }`,
    `  if (res.status === 204) return undefined as T;`,
    `  return (await res.json()) as T;`,
    `}`,
    '',
    ...authMethods,
    ...methods,
  ].join('\n');
}

function renderViteConfig(): string {
  return [
    `import react from '@vitejs/plugin-react';`,
    `import { defineConfig, loadEnv } from 'vite';`,
    '',
    `export default defineConfig(({ mode }) => {`,
    `  const env = loadEnv(mode, '.', '');`,
    `  const proxyTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:3000';`,
    `  return {`,
    `    plugins: [react()],`,
    `    server: {`,
    `      proxy: {`,
    `        '/api': { target: proxyTarget, changeOrigin: true },`,
    `        '/health': { target: proxyTarget, changeOrigin: true },`,
    `      },`,
    `    },`,
    `  };`,
    `});`,
    '',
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
    if (entity.children.length > 0) {
      imports.push(`import { ${entity.name}DetailPage } from './pages/${entity.name}DetailPage';`);
    }
  }

  const viewUnion = [
    "'home'",
    ...(contract.hasAuth ? ["'login'"] : []),
    ...contract.crudEntities.flatMap((e) => [
      `'${e.plural}'`,
      `'${e.plural}-create'`,
      `'${e.plural}-edit'`,
      ...(e.children.length > 0 ? [`'${e.plural}-detail'`] : []),
    ]),
  ].join(' | ');

  const navButtons = contract.crudEntities
    .map(
      (e) =>
        `        <button type="button" className={view === '${e.plural}' || view.startsWith('${e.plural}-') ? 'active' : undefined} onClick={() => setView('${e.plural}')}>\n          {${escapeTsString(e.pluralLabel)}}\n        </button>`,
    )
    .join('\n');

  const viewBodies = contract.crudEntities
    .map((e) => {
      const openToDetail = e.children.length > 0;
      return [
        `      {view === '${e.plural}' ? (`,
        `        <${e.name}ListPage`,
        `          onCreate={() => {`,
        `            setEditId(null);`,
        `            setView('${e.plural}-create');`,
        `          }}`,
        `          onEdit={(id) => {`,
        `            setEditId(id);`,
        `            setView('${openToDetail ? `${e.plural}-detail` : `${e.plural}-edit`}');`,
        `          }}`,
        `        />`,
        `      ) : null}`,
        ...(openToDetail
          ? [
              `      {view === '${e.plural}-detail' && editId !== null ? (`,
              `        <${e.name}DetailPage`,
              `          id={editId}`,
              `          onBack={() => setView('${e.plural}')}`,
              `          onEdit={() => setView('${e.plural}-edit')}`,
              `        />`,
              `      ) : null}`,
            ]
          : []),
        `      {view === '${e.plural}-create' || view === '${e.plural}-edit' ? (`,
        `        <${e.name}FormPage`,
        `          id={view === '${e.plural}-edit' ? editId : null}`,
        `          onDone={() =>`,
        openToDetail
          ? `            setView(view === '${e.plural}-edit' ? '${e.plural}-detail' : '${e.plural}')`
          : `            setView('${e.plural}')`,
        `          }`,
        `          onCancel={() => setView('${e.plural}')}`,
        `        />`,
        `      ) : null}`,
      ].join('\n');
    })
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
    `        <p className="muted">`,
    contract.hasApi
      ? `          Choose an entity above. API calls use the Vite /api proxy by default; set VITE_API_BASE=mock for the local store.`
      : `          Choose an entity above to manage records (local mock store).`,
    `        </p>`,
    `      ) : null}`,
    viewBodies,
    `    </main>`,
    `  );`,
    `}`,
    '',
  ].join('\n');
}

/** Document opt-in remote API usage for vite-react outputs. */
export function enhanceViteReactReadme(readme: string, contract: CodegenContract): string {
  if (!contract.hasApi && contract.crudEntities.length === 0) return readme;
  const lines = ['## Data layer', ''];
  if (contract.hasApi) {
    lines.push(
      'A **node-api companion** was emitted with this UI: pages use `src/api/client.ts` with a',
      '**relative** `/api/...` base by default (Vite proxies to `VITE_API_PROXY_TARGET`, default',
      '`http://localhost:3000`).',
      '',
      '- **Unset / empty `VITE_API_BASE`:** relative `/api` via the dev proxy.',
      '- **`VITE_API_BASE=mock`:** local mock store + stub login (no HTTP).',
      '- **`VITE_API_BASE=http://host:port`:** direct cross-origin calls (API `CORS_ORIGIN`, default `*`).',
      '',
      'Login calls `register` then `login`. Only HTTP **409** / "already registered" is ignored;',
      'other register errors show the API `error` string (not raw JSON).',
      '',
    );
  } else {
    lines.push(
      '**vite-react only** (no node-api companion in this output): pages use the local mock store',
      'under `src/mock/` so `npm run dev` works out of the box without anything on `:3000`.',
      'Re-generate with an API companion (or pass `apiCompanion`) for relative `/api` + proxy.',
      '',
    );
  }
  const block = `${lines.join('\n')}\n`;
  const marker = '\n## Requirements\n';
  if (readme.includes(marker)) {
    return readme.replace(marker, `\n${block}${marker.slice(1)}`);
  }
  const trimmed = readme.replace(/\s+$/, '');
  return `${trimmed}\n\n${block}`;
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
    `select,`,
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
