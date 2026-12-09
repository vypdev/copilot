import { createHash } from 'node:crypto';
import { builtinModules } from 'node:module';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as shellQuote from 'shell-quote';
import { JSON_SCHEMA, load } from 'js-yaml';
import { parse as parseJavaScript } from 'acorn';
import { analyze as analyzeJavaScriptScopes } from 'eslint-scope';
import type { SetupBatchTarget } from '../domain/setup_batch';
import type { SetupPublisherInspection, SetupPublisherObservedFile, SetupPublisherProposal } from '../domain/setup_publisher_installation';
import { SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH, SETUP_PUBLISHER_INVENTORY_PATH, SETUP_PUBLISHER_INVENTORY_LIMITS, SetupPublisherInventoryError,
  type SetupPublisherInventoryDocument, type SetupPublisherInventoryInput, type SetupPublisherInventoryInputOrigin,
  type SetupPublisherInventoryReviewFact, type SetupPublisherInventoryReviewRecord,
  type SetupPublisherInventoryReviewer, type SetupPublisherInventoryUnit,
  type SetupPublisherHumanReviewPolicyFact } from '../domain/setup_publisher_inventory_review';
import { advanceSetupPublisherInventoryWork, assertSetupPublisherInventoryBindings, canonicalPublisherInventoryJson, decideSetupPublisherInventoryReview,
  parseSetupPublisherHumanReviewPolicy, parseSetupPublisherInventoryDocument, publisherInventoryActorLogin, publisherInventoryConditionReferences,
  publisherInventoryContractSha256, publisherInventorySha256 } from '../application/policies/setup_publisher_inventory_review_policy';
import { setupInstallationTreeLevel } from '../application/policies/setup_installation_tree_policy';
import { setupPublisherWorkflow } from '../application/policies/setup_publisher_installation_policy';
import type { SetupInstallationTree, SetupInstallationSubtree } from '../application/contracts/setup_installation_delivery';
import { batchObject, batchPositive, batchSha, SetupBatchGithubTransport } from './setup_batch_github_read_adapter';
import { createSetupPublisherGitTreeBudget, SetupPublisherGitReader, type SetupPublisherGitTreeBudget } from './setup_publisher_git_reader';
import { inspectSetupPublisherWorkflows } from './setup_publisher_workflow_inventory';

type Data = Record<string, unknown>;
type Coordinate = { owner: string; repo: string };
interface UnitSource {
  unit: SetupPublisherInventoryUnit; content: string; reader: SetupPublisherGitReader; coordinate: Coordinate;
  checkoutSafe: boolean;
}
interface WorkspaceSource { repositoryId: number; repository: string; commit: string; prefix: string }
type ConsumeInventoryWork = (source?: string | number) => void;
interface ExecutionContext {
  readonly consumeWork: ConsumeInventoryWork;
  workflow: string; route: string; inputs: Data; environment: Data;
  workspace: WorkspaceSource[];
  sourceWorkspace?: WorkspaceSource;
  postFiles: { unit: SetupPublisherInventoryUnit; origin: WorkspaceSource }[];
  post?: boolean;
}
interface VariableWitness {
  readonly fingerprint: Readonly<{ effectiveVariablesSha256?: string }>;
  readonly origins: ReadonlyMap<string, 'repository-variable' | 'organization-variable'>;
  readonly values: ReadonlyMap<string, string>;
}
class VariableWitnessRequired extends Error {}
interface InventoryObservation {
  readonly target: SetupBatchTarget;
  readonly source: SetupPublisherInspection['source'];
  readonly tree: string;
  readonly workflows: readonly SetupPublisherObservedFile[];
}
const sha256 = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const unresolved = (): never => { throw new SetupPublisherInventoryError('unresolved-closure'); };
const unavailable = (): never => { throw new SetupPublisherInventoryError('review-unavailable'); };
const mismatch = (): never => { throw new SetupPublisherInventoryError('binding-mismatch'); };
const safePath = (v: unknown): v is string => typeof v === 'string' && v.length <= 512 && !/[\\\p{Cc}]/u.test(v)
  && !/(?![\u200c\u200d])\p{Cf}/u.test(v)
  && v.split('/').every(p => p !== '' && p !== '.' && p !== '..' && p.toLowerCase() !== '.git');
/** Require identical bindings under exact and case-insensitive checkout resolution. */
const workspaceFile = (workspace: readonly WorkspaceSource[], file: string): { source: WorkspaceSource; path: string } => {
  if (!safePath(file)) return unresolved();
  const resolve = (fold: boolean): { source: WorkspaceSource; path: string } | undefined => {
    const key = fold ? file.toLowerCase() : file;
    const source = [...workspace].reverse().find(value => {
      const prefix = fold ? value.prefix.toLowerCase() : value.prefix;
      return prefix === '' || key === prefix || key.startsWith(prefix + '/');
    });
    if (!source) return undefined;
    const path = file.split('/').slice(source.prefix === '' ? 0 : source.prefix.split('/').length).join('/');
    return safePath(path) ? { source, path } : undefined;
  };
  const exact = resolve(false), folded = resolve(true);
  if (!exact || !folded || exact.source.repository.toLowerCase() !== folded.source.repository.toLowerCase()
    || exact.source.commit !== folded.source.commit || exact.path !== folded.path) return unresolved();
  return exact;
};
const sibling = (file: string, relative: string) => {
  if (!relative || relative.startsWith('/') || /[\\\p{Cc}]/u.test(relative)
    || /(?![\u200c\u200d])\p{Cf}/u.test(relative)) return unresolved();
  const path = posix.normalize(posix.join(posix.dirname(file), relative));
  if (!safePath(path)) return unresolved(); return path;
};
type NodeImport = Readonly<{ specifier: string; kind: 'import' | 'require' }>;
const nodeImportPath = (file: string, dependency: NodeImport): string => {
  if (dependency.kind === 'require') return sibling(file, dependency.specifier);
  try {
    // ESM uses URLs, including percent decoding and query/fragment metadata.
    // Two distinct roots prevent an escape from being disguised by spelling
    // one synthetic root back into the untrusted relative specifier.
    const paths = ['/__copilot_inventory_left__/', '/__copilot_inventory_right__/'].map(root => {
      const base = new URL(root + file.split('/').map(encodeURIComponent).join('/'), 'file:///');
      const resolved = posix.normalize(fileURLToPath(new URL(dependency.specifier, base), { windows: false }));
      if (!resolved.startsWith(root)) return unresolved();
      return resolved.slice(root.length);
    });
    if (paths[0] !== paths[1] || !safePath(paths[0])) return unresolved();
    return paths[0];
  } catch { return unresolved(); }
};
const scope = (v: unknown): Data => {
  if (v === undefined) return {};
  const result = batchObject(v); if (!result) return unresolved(); return result;
};
const environment = (...values: readonly Data[]): Data => {
  const result: Data = {}, names = new Map<string, string>();
  for (const value of values) for (const [name, definition] of Object.entries(value)) {
    const folded = name.toUpperCase(), prior = names.get(folded);
    if (prior !== undefined && prior !== name) return unresolved();
    names.set(folded, name); result[name] = definition;
  }
  return result;
};
const hasRuntimeOverride = (values: Data): boolean => Object.keys(values)
  .some(key => /^(?:PATH|NODE_OPTIONS|NODE_PATH|BASH_ENV|ENV|SHELLOPTS|GITHUB_ACTION_PATH|LD_.*|DYLD_.*)$/iu.test(key)
    || key.toUpperCase() === 'ACTIONS_ALLOW_UNSECURE_COMMANDS' && values[key] !== false
      && !(typeof values[key] === 'string' && values[key].toLowerCase() === 'false'));
const providerEnvironment = (name: string): boolean => /^(?:GITHUB_|RUNNER_|ACTIONS_|STATE_|NODE_ICU_DATA$)/iu.test(name)
  && name !== 'GITHUB_TOKEN';
const nodeCryptoLoadingEnvironment = new Set(['OPENSSL_CONF', 'OPENSSL_CONF_INCLUDE', 'OPENSSL_MODULES', 'OPENSSL_ENGINES']);
/** Only source-literal runner selectors are modeled; labels do not prove runtime availability or trust. */
function literalRunnerSelector(value: unknown): boolean {
  const label = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && !v.includes('${{');
  const labels = (v: unknown): boolean => label(v) || Array.isArray(v) && v.length > 0 && v.every(label);
  // An absent selector is source-only evidence; it does not assert runner availability.
  if (value === undefined) return true;
  if (labels(value)) return true;
  const selector = batchObject(value);
  return !!selector && Object.keys(selector).length > 0 && Object.keys(selector).every(k => k === 'group' || k === 'labels')
    && (selector.group === undefined || label(selector.group)) && (selector.labels === undefined || labels(selector.labels));
}
// These names are initialized or changed by the interpreter. A same-named
// YAML declaration cannot establish their value inside, or after, that shell.
const shellManagedEnvironment = new Set(['_', 'UID', 'EUID', 'PPID', 'SHLVL', 'PWD', 'RANDOM', 'SRANDOM', 'SECONDS',
  'LINENO', 'OPTIND', 'PIPESTATUS', 'FUNCNAME', 'DIRSTACK', 'GROUPS', 'BASHPID', 'BASH', 'BASH_VERSION', 'BASH_VERSINFO',
  'BASH_ARGC', 'BASH_ARGV', 'BASH_ARGV0', 'BASH_SOURCE', 'BASH_LINENO', 'BASH_SUBSHELL', 'BASH_COMMAND',
  'BASH_EXECUTION_STRING', 'BASH_REMATCH', 'BASH_ALIASES', 'BASH_CMDS', 'EPOCHSECONDS', 'EPOCHREALTIME']);
type ShellWord = Readonly<{ value: string; actionPath: boolean }>;
/** Accept output formats, never printf's variable-assignment forms. */
function outputOnlyPrintf(args: readonly ShellWord[]): boolean {
  const terminated = args[0]?.value === '--', format = args[terminated ? 1 : 0];
  if (!format || format.actionPath || !terminated && format.value.startsWith('-')) return false;
  for (let index = 0; index < format.value.length; index++) {
    if (format.value[index] !== '%') continue;
    index++;
    if (format.value[index] === '%') continue;
    while (/[#0 +'-]/u.test(format.value[index] ?? '') && index < format.value.length) index++;
    if (format.value[index] === '*') index++;
    else while (/[0-9]/u.test(format.value[index] ?? '') && index < format.value.length) index++;
    if (format.value[index] === '.') {
      index++;
      if (format.value[index] === '*') index++;
      else while (/[0-9]/u.test(format.value[index] ?? '') && index < format.value.length) index++;
    }
    if (format.value[index] === '(') {
      // strftime's %n emits a newline; it is not printf's assignment %n.
      const end = format.value.indexOf(')', index + 1);
      if (end < 0 || format.value[end + 1] !== 'T') return false;
      index = end + 1; continue;
    }
    while (/[hlLjzt]/u.test(format.value[index] ?? '') && index < format.value.length) index++;
    if (!/[cCsSdiouxXeEfFgGaAbqQ]/u.test(format.value[index] ?? '')) return false;
  }
  return true;
}
/** Pure finite test forms; -v/-R can interpret variable/array names. */
function nonmutatingTest(executable: string, args: readonly ShellWord[]): boolean {
  if (executable === '[') {
    if (args[args.length - 1]?.value !== ']') return false;
    args = args.slice(0, -1);
  }
  if (args[0]?.value === '!') args = args.slice(1);
  if (args.length <= 1) return true;
  if (args.length === 2) return ['-a', '-b', '-c', '-d', '-e', '-f', '-g', '-h', '-k', '-L', '-n', '-N', '-O', '-G',
    '-p', '-r', '-s', '-S', '-u', '-w', '-x', '-z'].includes(args[0].value)
    || args[0].value === '-t' && !args[1].actionPath && /^\d+$/u.test(args[1].value);
  if (args.length !== 3) return false;
  if (['=', '==', '!=', '<', '>', '-ef', '-nt', '-ot'].includes(args[1].value)) return true;
  return ['-eq', '-ne', '-lt', '-le', '-gt', '-ge'].includes(args[1].value)
    && [args[0], args[2]].every(word => !word.actionPath && /^[+-]?\d+$/u.test(word.value));
}

/** Fence expansion forms that shell-quote cannot bind to one reviewed program. */
function shellTokens(line: string, values: Data, actionDirectory?: string): ReturnType<typeof shellQuote.parse> {
  const value = (name: string): string => {
    if (name === '') return '$'; // A bare dollar before punctuation is literal.
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) return unresolved();
    if (name === 'GITHUB_ACTION_PATH' && actionDirectory !== undefined) return actionDirectory;
    if (providerEnvironment(name) || shellManagedEnvironment.has(name)) return unresolved();
    const bound = values[name];
    if (typeof bound !== 'string' || bound.includes('${{')) return unresolved();
    return bound;
  };
  let quote: "'" | '"' | undefined, word = false;
  for (let index = 0; index < line.length; index++) {
    const character = line[index], next = line[index + 1];
    if (quote === "'") { if (character === "'") quote = undefined; continue; }
    if (character === '\\') {
      if (next === undefined) return unresolved();
      if (quote === undefined || /["\\$`]/u.test(next)) index++;
      word = true; continue;
    }
    if (character === '"') { quote = quote === '"' ? undefined : '"'; word = true; continue; }
    if (quote === undefined && character === "'") { quote = "'"; word = true; continue; }
    if (quote === undefined && character === '#') {
      // Bash treats an embedded # as a filename byte; the parser treats it as
      // a comment. Require quoting rather than inspect a truncated decoy.
      if (word) return unresolved();
      break;
    }
    if (quote === undefined && /[ \t;&|]/u.test(character)) { word = false; continue; }
    if (character === '$') {
      const name = /^[A-Za-z_][A-Za-z0-9_]*/u.exec(line.slice(index + 1))?.[0];
      if (name === undefined) {
        // Positional/special, ANSI-C/locale and substitution forms need a
        // separately modeled runtime context, never an empty default value.
        if (next !== undefined && (/[0-9*@#?$!\-{(]/u.test(next)
          || quote === undefined && /['"]/u.test(next))) return unresolved();
      } else {
        const bound = value(name);
        if (quote === undefined && /[*?[]/u.test(bound)) return unresolved();
        index += name.length;
      }
      word = true; continue;
    }
    if (quote === undefined && (/[*?{}~]/u.test(character)
      || character === '[' && (word || next !== undefined && !/[ \t]/u.test(next))
      || /\s/u.test(character))) return unresolved();
    word = true;
  }
  if (quote !== undefined) return unresolved();
  // The installed parser's explicit split mode preserves actual unquoted
  // argv selection, including empty words. Its default joins these words.
  return shellQuote.parse(line, value, { splitUnquoted: true });
}

/** A finite source profile, not proof of arbitrary JavaScript behavior. */
function nodeImports(content: string, boundEnvironment: ReadonlyMap<string, unknown>): readonly NodeImport[] {
  let root: Data, globals: ReadonlySet<unknown>, unreadBindings: ReadonlySet<unknown>;
  const bindingReads = new Map<unknown, readonly { identifier: Data; write: boolean; initial: boolean }[]>();
  try { root = parseJavaScript(content, { ecmaVersion: 'latest', sourceType: 'module',
    ranges: true, allowHashBang: true, allowReturnOutsideFunction: true }) as unknown as Data;
    const scopes = analyzeJavaScriptScopes(root as unknown as Parameters<typeof analyzeJavaScriptScopes>[0],
      { ecmaVersion: 2026, sourceType: 'module', optimistic: false, ignoreEval: false });
    if (!scopes.globalScope) return unresolved();
    globals = new Set(scopes.globalScope.through.map(reference => reference.identifier));
    for (const scope of scopes.scopes) for (const variable of scope.variables) {
      const references = variable.references.map(reference => ({ identifier: reference.identifier as unknown as Data,
        write: reference.isWrite(), initial: reference.init === true }));
      for (const identifier of variable.identifiers) bindingReads.set(identifier, references);
    }
    unreadBindings = new Set(scopes.scopes.flatMap(scope => scope.variables)
      .filter(variable => variable.defs.length === 1 && !variable.references.some(reference => reference.isRead()))
      .flatMap(variable => variable.defs.filter(definition => definition.type === 'Variable'
        && definition.node.id.type === 'Identifier').map(definition => definition.node)));
  } catch { return unresolved(); }
  const forbidden = new Set(['eval', 'Function', 'AsyncFunction', 'GeneratorFunction', 'AsyncGeneratorFunction',
    'WebAssembly', 'importScripts', 'globalThis', 'global', 'window', 'self', 'Reflect', 'Proxy',
    'fetch', 'WebSocket', 'XMLHttpRequest', 'Worker', 'SharedWorker', 'arguments', 'createRequire']);
  const opaqueMembers = new Set(['constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__',
    '__lookupGetter__', '__lookupSetter__', 'prepareStackTrace', 'getThis', 'getFunction', 'caller', 'callee', 'arguments']);
  const objectOperations = new Set(['keys', 'values', 'entries', 'fromEntries', 'assign', 'freeze', 'seal',
    'preventExtensions', 'is', 'isFrozen', 'isSealed', 'isExtensible', 'hasOwn', 'create']);
  const memberName = (node: Data): string => {
    const property = batchObject(node.property);
    if (!property) return unresolved();
    if (node.computed) {
      if (property.type !== 'Literal' || !['string', 'number'].includes(typeof property.value)) return unresolved();
      return String(property.value);
    }
    if (!['Identifier', 'PrivateIdentifier'].includes(String(property.type)) || typeof property.name !== 'string') return unresolved();
    return property.type === 'PrivateIdentifier' ? `#${property.name}` : property.name;
  };
  const literal = (node: unknown): string => {
    const value = batchObject(node);
    if (value?.type !== 'Literal' || typeof value.value !== 'string') return unresolved();
    return value.value;
  };
  const strictBody = (value: Data): boolean => {
    if (!Array.isArray(value.body)) return false;
    for (const item of value.body) {
      const statement = batchObject(item);
      if (typeof statement?.directive !== 'string') break;
      if (statement.directive === 'use strict') return true;
    }
    return false;
  };
  const module = Array.isArray(root.body) && root.body.some(value => /^(?:Import|Export)/u.test(String(batchObject(value)?.type)));
  const parents = new Map<Data, Data>();
  const imports = new Map<number, NodeImport>(), importNodes = new Map<number, Data>();
  const pending: { node: Data; parent?: Data; depth: number; strict: boolean; thisSafe: boolean }[] = [
    { node: root, depth: 0, strict: module || strictBody(root), thisSafe: true },
  ];
  let count = 0;
  while (pending.length) {
    const { node, parent, depth, strict, thisSafe } = pending.pop()!;
    if (++count > 10_000 || depth > 64 || node.type === 'ThisExpression' && !thisSafe || node.type === 'WithStatement') return unresolved();
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' && node.source
      || node.type === 'ExportAllDeclaration') imports.set(Number(node.start), { specifier: literal(node.source), kind: 'import' });
    if (node.type === 'ImportExpression') {
      if (node.options !== undefined && node.options !== null) return unresolved();
      imports.set(Number(node.start), { specifier: literal(node.source), kind: 'import' });
    }
    if (node.type === 'CallExpression' && batchObject(node.callee)?.type === 'Identifier'
      && batchObject(node.callee)?.name === 'require' && globals.has(node.callee)) {
      if (!Array.isArray(node.arguments) || node.arguments.length !== 1) return unresolved();
      imports.set(Number(node.start), { specifier: literal(node.arguments[0]), kind: 'require' });
    }
    if (node.type === 'MemberExpression') {
      const name = memberName(node), owner = batchObject(node.object);
      if (opaqueMembers.has(name) || owner?.type === 'Identifier' && owner.name === 'Object' && globals.has(owner) && !objectOperations.has(name)) return unresolved();
      if (owner?.type === 'Identifier' && owner.name === 'process' && globals.has(owner) && name === 'env') {
        // The complete environment also contains provider/runner inputs that
        // cannot be inferred from YAML. Only a literal, source-bound key may
        // escape this member; aliases, enumeration and computed reads stay open.
        if (parent?.type !== 'MemberExpression' || parent.object !== node
          || !boundEnvironment.has(memberName(parent))) return unresolved();
        const definition = boundEnvironment.get(memberName(parent));
        if (typeof definition === 'string' && /\$\{\{\s*secrets\b/iu.test(definition)) {
          // A symbolic source does not bind its value. Only a discarded read
          // or an unread private binding proves independence in this finite
          // profile; calls, aliases, exports and other consumers stay open.
          const use = parents.get(parent), declaration = use && parents.get(use);
          const discarded = use?.type === 'ExpressionStatement' && use.expression === parent
            || use?.type === 'UnaryExpression' && use.operator === 'void' && use.argument === parent;
          const unread = use?.type === 'VariableDeclarator' && use.init === parent && unreadBindings.has(use)
            && declaration?.type === 'VariableDeclaration' && !String(parents.get(declaration)?.type).startsWith('Export');
          if (!discarded && !unread) return unresolved();
        }
      }
    }
    if (node.type === 'Property' || node.type === 'MethodDefinition' || node.type === 'PropertyDefinition') {
      const key = batchObject(node.key);
      if (node.computed && key?.type !== 'Literal' || key?.type === 'Identifier' && opaqueMembers.has(String(key.name))
        && !(node.type === 'MethodDefinition' && node.kind === 'constructor' && !node.computed)
        || key?.type === 'Literal' && opaqueMembers.has(String(key.value))) return unresolved();
    }
    if (node.type === 'Identifier' && globals.has(node)) {
      const name = String(node.name);
        if (forbidden.has(name)) return unresolved();
        if (name === 'require' && !(parent?.type === 'CallExpression' && parent.callee === node)) return unresolved();
        if (name === 'Object' && !(parent?.type === 'MemberExpression' && parent.object === node)) return unresolved();
        if (name === 'process' && !(parent?.type === 'MemberExpression' && parent.object === node && memberName(parent) === 'env')) return unresolved();
        if (name === 'module' && !(parent?.type === 'MemberExpression' && parent.object === node && memberName(parent) === 'exports')) return unresolved();
    }
    for (const value of Object.values(node)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        const child = batchObject(item);
        if (child && typeof child.type === 'string') {
          parents.set(child, node);
          const body = batchObject(child.body), functionScope = ['FunctionDeclaration', 'FunctionExpression'].includes(String(child.type));
          const childStrict = strict || child.type === 'ClassBody' || functionScope && !!body && strictBody(body);
          pending.push({ node: child, parent: node, depth: depth + 1, strict: childStrict,
            thisSafe: functionScope ? childStrict : child.type === 'ClassBody' || thisSafe });
        }
      }
    }
    if (imports.has(Number(node.start)) && !importNodes.has(Number(node.start))) importNodes.set(Number(node.start), node);
  }
  // A built-in module can expose program loading as well as data utilities.
  // Bind the actual imported capability, including aliases and namespaces;
  // a module-name allowlist alone cannot close native loading or opaque escape.
  const cryptoUtilities = new Set(['createHash', 'createHmac', 'hash', 'randomBytes', 'randomFill', 'randomFillSync',
    'randomInt', 'randomUUID', 'timingSafeEqual', 'getHashes', 'getCiphers', 'getCurves', 'getFips',
    'pbkdf2', 'pbkdf2Sync', 'scrypt', 'scryptSync', 'hkdf', 'hkdfSync', 'checkPrime', 'checkPrimeSync',
    'generatePrime', 'generatePrimeSync', 'createSecretKey']);
  const exportName = (node: unknown): string => {
    const value = batchObject(node);
    if (value?.type === 'Identifier' && typeof value.name === 'string') return value.name;
    return literal(node);
  };
  const checkExport = (name: string): void => { if (!cryptoUtilities.has(name)) return unresolved(); };
  const checkPattern = (pattern: Data): void => {
    if (pattern.type !== 'ObjectPattern' || !Array.isArray(pattern.properties)) return unresolved();
    for (const raw of pattern.properties) {
      const property = batchObject(raw), value = batchObject(property?.value);
      if (property?.type !== 'Property' || property.computed && batchObject(property.key)?.type !== 'Literal' || !value
        || value.type !== 'Identifier' && !(value.type === 'AssignmentPattern'
          && batchObject(value.left)?.type === 'Identifier')) return unresolved();
      checkExport(exportName(property.key));
    }
  };
  const checkBinding = (identifier: Data, active: ReadonlySet<Data> = new Set()): void => {
    if (active.has(identifier) || active.size >= 64) return unresolved();
    const references = bindingReads.get(identifier);
    if (!references) return unresolved();
    const next = new Set([...active, identifier]);
    for (const reference of references) {
      if (reference.identifier === identifier && reference.initial) continue;
      const parent = parents.get(reference.identifier);
      if (reference.write) return unresolved();
      if (parent?.type === 'MemberExpression' && parent.object === reference.identifier) checkExport(memberName(parent));
      else if (parent?.type === 'VariableDeclarator' && parent.init === reference.identifier) {
        const declaration = parents.get(parent), pattern = batchObject(parent.id);
        if (!pattern || declaration && String(parents.get(declaration)?.type).startsWith('Export')) return unresolved();
        if (pattern.type === 'Identifier') checkBinding(pattern, next);
        else checkPattern(pattern);
      } else return unresolved();
    }
  };
  const checkNamespace = (node: Data): void => {
    let parent = parents.get(node);
    if (parent?.type === 'AwaitExpression' && parent.argument === node) { node = parent; parent = parents.get(node); }
    if (parent?.type === 'MemberExpression' && parent.object === node) { checkExport(memberName(parent)); return; }
    if (parent?.type === 'ExpressionStatement' || parent?.type === 'UnaryExpression' && parent.operator === 'void') return;
    if (parent?.type !== 'VariableDeclarator' || parent.init !== node) return unresolved();
    const declaration = parents.get(parent), pattern = batchObject(parent.id);
    if (!pattern || declaration && String(parents.get(declaration)?.type).startsWith('Export')) return unresolved();
    if (pattern.type === 'Identifier') checkBinding(pattern);
    else checkPattern(pattern);
  };
  for (const [start, dependency] of imports) {
    if (dependency.specifier.replace(/^node:/u, '') !== 'crypto') continue;
    const node = importNodes.get(start);
    if (!node) return unresolved();
    if (node.type === 'ImportDeclaration') {
      if (!Array.isArray(node.specifiers)) return unresolved();
      for (const raw of node.specifiers) {
        const specifier = batchObject(raw), local = batchObject(specifier?.local);
        if (!specifier || !local) return unresolved();
        if (specifier.type === 'ImportSpecifier' && exportName(specifier.imported) !== 'default') checkExport(exportName(specifier.imported));
        else checkBinding(local);
      }
    } else if (node.type === 'ExportNamedDeclaration') {
      if (!Array.isArray(node.specifiers)) return unresolved();
      for (const raw of node.specifiers) checkExport(exportName(batchObject(raw)?.local));
    } else if (node.type === 'ExportAllDeclaration') return unresolved();
    else checkNamespace(node);
  }
  return [...imports].sort((a, b) => a[0] - b[0]).map(([, specifier]) => specifier);
}

/** Authenticated GETs and source bindings only. No repository program is executed and no review is submitted. */
export class SetupPublisherInventoryReviewAdapter {
  constructor(private readonly transport: SetupBatchGithubTransport) {}

  async inspect(proposal: SetupPublisherProposal, observed: InventoryObservation,
  token: string, treeBudget: SetupPublisherGitTreeBudget = createSetupPublisherGitTreeBudget()): Promise<SetupPublisherInventoryReviewFact> {
    if (proposal.schemaVersion !== 2) throw new SetupPublisherInventoryError('review-required');
    try { return await this.inspectBound(proposal, observed, token, treeBudget); }
    catch (error) {
      if (error instanceof SetupPublisherInventoryError) throw error;
      return unavailable();
    }
  }

  private async inspectBound(proposal: SetupPublisherProposal & { readonly schemaVersion: 2 }, observed: InventoryObservation,
    token: string, treeBudget: SetupPublisherGitTreeBudget): Promise<SetupPublisherInventoryReviewFact> {
    const { target, source, tree, workflows } = observed, locator = proposal.inventoryReview;
    const coordinate = { owner: target.owner, repo: target.name };
    const pull = batchObject(await this.transport.call(token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}',
      { ...coordinate, pull_number: locator.pullRequest }));
    const head = batchObject(pull?.head), base = batchObject(pull?.base), author = batchObject(pull?.user);
    const belongs = (v: unknown): boolean => {
      const repository = batchObject(v);
      return repository?.id === target.id && typeof repository.full_name === 'string'
        && repository.full_name.toLowerCase() === `${target.owner}/${target.name}`.toLowerCase();
    };
    if (pull?.number !== locator.pullRequest || pull.state !== 'open' || pull.merged !== false
      || head?.sha !== locator.head || !belongs(head.repo) || !belongs(base?.repo) || !batchSha(base?.sha)
      || !batchPositive(author?.id) || !['User', 'Bot'].includes(String(author.type))) return unavailable();
    const reader = new SetupPublisherGitReader(this.transport, token, coordinate, treeBudget);
    const reviewTree = await reader.commitTree(locator.head), baseTree = await reader.commitTree(base.sha);
    const documentEntry = await reader.find(reviewTree, SETUP_PUBLISHER_INVENTORY_PATH);
    if (!documentEntry || documentEntry.mode !== '100644') return unavailable();
    await this.assertReviewOnlyTree(reader, baseTree, reviewTree, documentEntry.sha);
    const bytes = await reader.text(documentEntry, SETUP_PUBLISHER_INVENTORY_LIMITS.bytes);
    if (sha256(bytes) !== locator.documentSha256) return mismatch();
    const document = parseSetupPublisherInventoryDocument(bytes);
    const publisher = { repositoryId: source.repositoryId, commit: source.commit, workflowSha256: sha256(source.workflow),
      actionManifestSha256: source.actionManifestSha256, actionBundleSha256: source.actionBundleSha256 };
    assertSetupPublisherInventoryBindings(document, {
      destination: { repositoryId: target.id, repository: `${target.owner}/${target.name}`, defaultBranch: target.defaultBranch,
        head: target.baseSha, tree }, publisher: { ...publisher, contractSha256: publisherInventoryContractSha256(publisher) },
      workflows: workflows.map(file => ({ path: file.path, mode: file.mode as '100644' | '100755', contentSha256: sha256(file.content),
        blob: createHash('sha1').update(`blob ${Buffer.byteLength(file.content, 'utf8')}\0`).update(file.content, 'utf8').digest('hex') })),
    });
    if (inspectSetupPublisherWorkflows(workflows, setupPublisherWorkflow(source.workflow, source.commit)).kind === 'foreign') {
      throw new SetupPublisherInventoryError('incompatible-producer');
    }
    let units: ReadonlyMap<string, UnitSource>;
    let work: Readonly<{ visits: number; bytes: number }> = { visits: 0, bytes: 0 };
    const consumeWork: ConsumeInventoryWork = (content = '') => {
      work = advanceSetupPublisherInventoryWork(work, typeof content === 'number' ? content : Buffer.byteLength(content, 'utf8'));
    };
    let variableWitness: VariableWitness | undefined;
    try {
      units = await this.readUnits(document, token, treeBudget);
      variableWitness = await this.verifyClosure(document, units, target, token, consumeWork);
    } catch (error) {
      if (error instanceof SetupPublisherInventoryError) throw error;
      return unresolved();
    }
    this.verifyProducerMeaning(document, units, consumeWork, variableWitness);
    if (typeof head.ref !== 'string' || !head.ref || head.ref.length > 240 || /[\p{Cc}\p{Cf}]/u.test(head.ref)) return unavailable();
    const humanReviewPolicy = await this.humanReviewPolicy(reader, target, tree);
    const preparingActorIds = await this.preparingActors(coordinate, locator.pullRequest, locator.head, head.ref, pull.commits, author.id, token);
    const reviews = await this.reviews(coordinate, locator.pullRequest, token);
    const reviewers: SetupPublisherInventoryReviewer[] = [];
    const actors = new Map(reviews.filter(r => !['PENDING', 'COMMENTED'].includes(r.state) && r.actorType === 'User'
      && !preparingActorIds.includes(r.actorId)).map(r => [r.actorId, r.actorLogin]));
    for (const [id, login] of actors) {
      try {
        const permission = batchObject(await this.transport.call(token, 'GET /repos/{owner}/{repo}/collaborators/{username}/permission',
          { ...coordinate, username: login })), user = batchObject(permission?.user);
        if (user?.id !== id || typeof user.login !== 'string' || user.login.toLowerCase() !== login.toLowerCase()
          || !['admin', 'write', 'read', 'none'].includes(String(permission?.permission))) return unavailable();
        reviewers.push({ id, login: user.login, permission: permission!.permission as SetupPublisherInventoryReviewer['permission'] });
      } catch { return unavailable(); }
    }
    const decision = decideSetupPublisherInventoryReview(document, locator, { authorId: author.id,
      preparingActorIds, reviews, reviewers, complete: true, humanReviewPolicy });
    if (document.workflows.some(w => w.disposition === 'incompatible')) throw new SetupPublisherInventoryError('incompatible-producer');
    if (document.workflows.some(w => w.disposition === 'unresolved')) return unresolved();
    return Object.freeze({ ...locator, base: base.sha, workflowSetSha256: document.workflowSetSha256,
      closureSha256: publisherInventorySha256({ units: document.units, edges: document.edges, inputs: document.inputs }),
      contractSha256: document.publisher.contractSha256, ...decision,
      workflows: Object.freeze(document.workflows.map(w => Object.freeze({ path: w.path, disposition: w.disposition }))) });
  }

  private async humanReviewPolicy(reader: SetupPublisherGitReader, target: SetupBatchTarget,
    observedTree: string): Promise<SetupPublisherHumanReviewPolicyFact> {
    try {
      const tree = await reader.commitTree(target.baseSha);
      if (tree !== observedTree) return mismatch();
      const entry = await reader.find(tree, SETUP_PUBLISHER_HUMAN_REVIEW_POLICY_PATH);
      if (!entry || entry.type !== 'blob' || entry.mode !== '100644') return unavailable();
      const bytes = await reader.text(entry, SETUP_PUBLISHER_INVENTORY_LIMITS.humanPolicyBytes);
      const policy = parseSetupPublisherHumanReviewPolicy(bytes);
      return Object.freeze({ repositoryId: target.id, commit: target.baseSha, contentSha256: sha256(bytes), policy });
    } catch (error) {
      if (error instanceof SetupPublisherInventoryError
        && (error.reason === 'binding-mismatch' || error.reason === 'unresolved-closure')) throw error;
      return unavailable();
    }
  }

  private async assertReviewOnlyTree(reader: SetupPublisherGitReader, base: string, prepared: string, blob: string): Promise<void> {
    const pending: SetupInstallationSubtree[] = [{ path: '', baseSha: base, preparedSha: prepared }];
    while (pending.length) {
      const item = pending.pop()!;
      const tree = async (sha: string | undefined): Promise<SetupInstallationTree> => ({ truncated: false,
        entries: sha === undefined ? [] : (await reader.tree(sha)).map(entry => ({ path: entry.path, mode: entry.mode,
          type: entry.type, sha: entry.sha })) as SetupInstallationTree['entries'] });
      try { pending.push(...setupInstallationTreeLevel(item.path, await tree(item.baseSha), await tree(item.preparedSha),
        [{ path: SETUP_PUBLISHER_INVENTORY_PATH, sha: blob, mode: '100644' }])); }
      catch (error) {
        if (error instanceof SetupPublisherInventoryError && error.reason === 'unresolved-closure') throw error;
        return unavailable();
      }
    }
  }

  private async reviews(coordinate: Coordinate, pullRequest: number, token: string): Promise<readonly SetupPublisherInventoryReviewRecord[]> {
    const result: SetupPublisherInventoryReviewRecord[] = [];
    for (let page = 1; page <= 10; page++) {
      const values = await this.transport.call(token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews',
        { ...coordinate, pull_number: pullRequest, per_page: 100, page });
      if (!Array.isArray(values) || values.length > 100) return unavailable();
      for (const raw of values) {
        const v = batchObject(raw), user = batchObject(v?.user);
        if (!batchPositive(v?.id) || !batchPositive(user?.id) || !publisherInventoryActorLogin(user.type, user.login)
          || !['User', 'Bot'].includes(String(user.type)) || !['PENDING', 'COMMENTED', 'APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(String(v.state))
          || typeof v.body !== 'string' && v.body !== null || typeof v.submitted_at !== 'string' && v.submitted_at !== null
          || v.commit_id !== null && !batchSha(v.commit_id)) return unavailable();
        result.push({ id: v.id, actorId: user.id, actorLogin: user.login, actorType: user.type as 'User' | 'Bot',
          state: v.state as SetupPublisherInventoryReviewRecord['state'], body: v.body === null ? '' : v.body as string,
          submittedAt: v.submitted_at as string | null, commit: v.commit_id as string | null });
      }
      if (values.length < 100) return result;
    }
    return unavailable();
  }

  private activityCursor(link: unknown, coordinate: Coordinate, ref: string): { readonly name: 'after' | 'before'; readonly value: string } | undefined {
    if (link === undefined || link === null || link === '') return undefined;
    if (typeof link !== 'string' || link.length > 16_384 || /[\p{Cc}\p{Cf}]/u.test(link)) return unavailable();
    let next: { name: 'after' | 'before'; value: string } | undefined;
    const relations = new Set<string>();
    for (const part of link.split(',')) {
      const match = /^\s*<([^<>]+)>;\s*rel="(next|prev|first|last)"\s*$/u.exec(part);
      if (!match || relations.has(match[2])) return unavailable();
      relations.add(match[2]); if (match[2] !== 'next') continue;
      let url: URL; try { url = new URL(match[1]); } catch { return unavailable(); }
      const names = [...url.searchParams.keys()], cursors = names.filter(name => name === 'after' || name === 'before');
      if (url.origin !== 'https://api.github.com' || url.username || url.password || url.hash
        || url.pathname.toLowerCase() !== `/repos/${coordinate.owner}/${coordinate.repo}/activity`.toLowerCase()
        || names.some(name => !['ref', 'per_page', 'direction', 'after', 'before'].includes(name) || url.searchParams.getAll(name).length !== 1)
        || url.searchParams.get('ref') !== ref || url.searchParams.get('per_page') !== '100' || url.searchParams.get('direction') !== 'desc'
        || cursors.length !== 1) return unavailable();
      const value = url.searchParams.get(cursors[0])!;
      if (!value || value.length > 2048 || /[\p{Cc}\p{Cf}]/u.test(value)) return unavailable();
      next = { name: cursors[0] as 'after' | 'before', value };
    }
    return next;
  }

  private async preparingActors(coordinate: Coordinate, pullRequest: number, head: string, branch: string, count: unknown,
    authorId: number, token: string): Promise<readonly number[]> {
    // GitHub exposes at most250 PR commits. Never treat a truncated history or
    // an unassociated commit author/committer as independent preparation.
    if (!batchPositive(count) || count > 250) return unavailable();
    const ids = new Set([authorId]), commits = new Set<string>(), actors = new Map<number, string>();
    const account = (value: unknown): void => {
      const actor = batchObject(value);
      if (!batchPositive(actor?.id) || !publisherInventoryActorLogin(actor.type, actor.login)) return unavailable();
      const identity = `${actor.login.toLowerCase()}:${actor.type}`;
      if (actors.has(actor.id) && actors.get(actor.id) !== identity) return unavailable();
      actors.set(actor.id, identity); ids.add(actor.id);
    };
    let last = '';
    for (let page = 1; commits.size < count; page++) {
      const values = await this.transport.call(token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}/commits',
        { ...coordinate, pull_number: pullRequest, per_page: 100, page });
      if (!Array.isArray(values) || !values.length || values.length > 100 || commits.size + values.length > count) return unavailable();
      for (const value of values) {
        const commit = batchObject(value);
        if (!batchSha(commit?.sha) || commits.has(commit.sha)) return unavailable();
        commits.add(commit.sha); last = commit.sha;
        for (const key of ['author', 'committer']) account(commit[key]);
      }
      if (values.length < 100 && commits.size !== count) return unavailable();
    }
    if (last !== head) return unavailable();
    // Git author/committer fields are declarations, not evidence of who
    // published the bytes. Authenticate the complete provider activity too.
    const ref = `refs/heads/${branch}`, events = new Set<number>(), cursors = new Set<string>();
    let cursor: { name: 'after' | 'before'; value: string } | undefined, created = false, published = false;
    let expectedAfter = head;
    for (let page = 0; page < 10; page++) {
      const response = await this.transport.activityPage(token, coordinate, ref, cursor);
      if (!Array.isArray(response.entries) || response.entries.length > 100) return unavailable();
      for (const value of response.entries) {
        const event = batchObject(value);
        if (!batchPositive(event?.id) || events.has(event.id) || event.ref !== ref || !batchSha(event.before) || !batchSha(event.after)
          || event.after !== expectedAfter
          || !['push', 'force_push', 'branch_creation', 'branch_deletion', 'pr_merge', 'merge_queue_merge'].includes(String(event.activity_type))) return unavailable();
        events.add(event.id); account(event.actor); expectedAfter = event.before;
        if (event.activity_type === 'branch_creation' && event.before === '0'.repeat(40) && event.after !== '0'.repeat(40)) created = true;
        if (event.after === head && event.activity_type !== 'branch_deletion') published = true;
      }
      const next = this.activityCursor(response.link, coordinate, ref);
      if (!next) {
        if (!created || !published) return unavailable();
        return [...ids].sort((a, b) => a - b);
      }
      const key = `${next.name}:${next.value}`;
      if (!response.entries.length || cursors.has(key)) return unavailable();
      cursors.add(key); cursor = next;
    }
    return unavailable();
  }

  private async readUnits(document: SetupPublisherInventoryDocument, token: string,
    treeBudget: SetupPublisherGitTreeBudget): Promise<ReadonlyMap<string, UnitSource>> {
    // Reject unused declarations before fetching their potentially deep trees.
    const ids = new Set(document.units.map(unit => unit.id));
    const outgoing = new Map<string, string[]>();
    for (const edge of document.edges) {
      if (!ids.has(edge.from) || !ids.has(edge.to)) return unresolved();
      const targets = outgoing.get(edge.from) ?? [];
      targets.push(edge.to); outgoing.set(edge.from, targets);
    }
    const pending = document.workflows.flatMap(workflow => workflow.entryUnits), reached = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (!ids.has(id)) return unresolved();
      if (reached.has(id)) continue;
      reached.add(id); pending.push(...(outgoing.get(id) ?? []));
    }
    if (reached.size !== ids.size) return unresolved();
    const readers = new Map<string, SetupPublisherGitReader>(), commits = new Map<string, string>(), result = new Map<string, UnitSource>();
    const inertAttributes = new Map<string, boolean>();
    let bytes = 0;
    for (const unit of document.units) {
      const [owner, repo] = unit.repository.split('/'), coordinate = { owner, repo };
      let reader = readers.get(unit.repository);
      if (!reader) {
        const metadata = batchObject(await this.transport.call(token, 'GET /repos/{owner}/{repo}', coordinate));
        if (metadata?.id !== unit.repositoryId || typeof metadata.full_name !== 'string'
          || metadata.full_name.toLowerCase() !== unit.repository.toLowerCase()) return mismatch();
        reader = new SetupPublisherGitReader(this.transport, token, coordinate, treeBudget); readers.set(unit.repository, reader);
      }
      const key = `${unit.repository}:${unit.commit}`;
      let tree = commits.get(key);
      if (!tree) { tree = await reader.commitTree(unit.commit); commits.set(key, tree); }
      if (tree !== unit.tree) return mismatch();
      const entry = await reader.findSource(tree, unit.path);
      if (!entry || entry.type !== 'blob' || entry.mode !== unit.mode || entry.sha !== unit.blob) return mismatch();
      // Keep the existing Git blob ceiling; this profile also caps aggregate
      // source bytes at that ceiling. Destination installation assets stay unchanged.
      bytes += entry.size ?? 0; if (bytes > 100_000_000) return unresolved();
      const metadata = ['workflow', 'reusable-workflow', 'action', 'composite-action'].includes(unit.kind);
      const content = await reader.text(entry, metadata ? 100_000 : 100_000_000);
      if (sha256(content) !== unit.contentSha256) return mismatch();
      // GitHub reads workflow bytes from Git. Action/script files also need
      // the existing checkout spelling fence before they can execute. Exact
      // source collection alone never grants that filesystem authority.
      let checkoutSafe: boolean;
      try {
        checkoutSafe = (await reader.find(tree, unit.path))?.sha === unit.blob;
        // Workflow and inline run bodies come directly from Git. Files that
        // are materialized must also exclude unmodeled attribute transforms.
        const materialized = !['workflow', 'reusable-workflow'].includes(unit.kind)
          && (unit.kind !== 'shell-program' || document.edges.some(edge => edge.to === unit.id && edge.role.startsWith('program:')));
        const parts = unit.path.split('/');
        for (let depth = 0; checkoutSafe && materialized && depth < parts.length; depth++) {
          const path = [...parts.slice(0, depth), '.gitattributes'].join('/');
          const attributeKey = `${unit.repositoryId}:${unit.commit}:${path}`;
          let inert = inertAttributes.get(attributeKey);
          if (inert === undefined) {
            // Cache failure as well: a denied/malformed metadata read is not
            // absence and must not be retried for each dependent source unit.
            inertAttributes.set(attributeKey, false);
            const attributes = await reader.find(tree, path);
            inert = attributes === null;
            if (attributes?.type === 'blob' && ['100644', '100755'].includes(attributes.mode) && attributes.size! <= 100_000) {
              bytes += attributes.size!;
              if (bytes > 100_000_000) return unresolved();
              const content = await reader.text(attributes, 100_000);
              // Only comments/ASCII whitespace are modeled here. Active
              // policies need a profile that binds their materialized bytes.
              inert = content.split('\n').every(line => /^[ \t\r]*(?:#[^\n]*)?$/u.test(line));
            }
            inertAttributes.set(attributeKey, inert);
          }
          if (!inert) checkoutSafe = false;
        }
      } catch (error) {
        if (error instanceof SetupPublisherInventoryError) throw error;
        checkoutSafe = false; /* Remains unresolved for materialized execution. */
      }
      if (bytes > 100_000_000) return unresolved();
      if (unit.kind === 'action' || unit.kind === 'composite-action') {
        if (!/(?:^|\/)action\.ya?ml$/u.test(unit.path)) return unresolved();
        const alternative = unit.path.endsWith('.yml') ? unit.path.slice(0, -4) + '.yaml' : unit.path.slice(0, -5) + '.yml';
        // The checkout may resolve an alternate spelling even when Git's
        // byte-exact lookup does not. Reject that ambiguity on every platform.
        try { if (await reader.find(tree, alternative)) return unresolved(); }
        catch { return unresolved(); }
      }
      result.set(unit.id, { unit, content, reader, coordinate, checkoutSafe });
    }
    return result;
  }

  private yaml(source: string): Data {
    let parsed: unknown;
    try { parsed = load(source, { schema: JSON_SCHEMA }); } catch { return unresolved(); }
    const root = batchObject(parsed); if (!root) return unresolved();
    let nodes = 0; const ancestors = new Set<object>();
    const visit = (v: unknown, depth: number): void => {
      if (++nodes > 10_000 || depth > 64) return unresolved();
      if (v === null || typeof v !== 'object') return;
      if (ancestors.has(v) || Object.prototype.hasOwnProperty.call(v, '<<')) return unresolved();
      ancestors.add(v); Object.values(v).forEach(child => visit(child, depth + 1)); ancestors.delete(v);
    };
    visit(root, 0); return root;
  }

  private async verifyClosure(document: SetupPublisherInventoryDocument, sources: ReadonlyMap<string, UnitSource>,
    target: SetupBatchTarget, token: string, consumeWork: ConsumeInventoryWork): Promise<VariableWitness | undefined> {
    // Discover dependencies through the effective execution path. Comments,
    // display names and overridden defaults do not read the Variables context.
    try { await this.verifyClosureWithVariables(document, sources, target, consumeWork); return undefined; }
    catch (error) { if (!(error instanceof VariableWitnessRequired)) throw error; }
    let variables: VariableWitness;
    try { variables = await this.variableWitness(target, token); } catch { return unresolved(); }
    await this.verifyClosureWithVariables(document, sources, target, consumeWork, variables);
    return variables;
  }

  private async verifyClosureWithVariables(document: SetupPublisherInventoryDocument, sources: ReadonlyMap<string, UnitSource>,
    target: SetupBatchTarget, consumeWork: ConsumeInventoryWork, witness?: VariableWitness): Promise<void> {
    const inputs = new Map<string, SetupPublisherInventoryInput>(), active = new Set<string>();
    const variables: VariableWitness = witness ?? { fingerprint: {}, origins: new Map(), values: new Map() };
    const requireVariables = (): void => { if (!witness) throw new VariableWitnessRequired(); };
    // Concurrency strings can interpolate a broader context than the finite
    // condition profile. Recognize root vars tokens only inside expressions;
    // the existing producer policy retains authority over serialization.
    const concurrencyVariables = (value: unknown): void => {
      const object = batchObject(value);
      for (const definition of object ? [object.group, object['cancel-in-progress']] : [value]) {
        if (typeof definition !== 'string') continue;
        let offset = 0;
        while ((offset = definition.indexOf('${{', offset)) !== -1) {
          offset += 3; let previous = '', closed = false;
          while (offset < definition.length) {
            const char = definition[offset];
            if (/\s/u.test(char)) { offset++; continue; }
            if (definition.startsWith('}}', offset)) { offset += 2; closed = true; break; }
            if (char === "'") {
              offset++; let quoted = false;
              while (offset < definition.length) {
                if (definition[offset++] !== "'") continue;
                if (definition[offset] === "'") { offset++; continue; }
                quoted = true; break;
              }
              if (!quoted) return unresolved();
              previous = 'literal'; continue;
            }
            const word = /^[A-Za-z_][A-Za-z0-9_-]*/u.exec(definition.slice(offset));
            if (word) {
              if (word[0].toLowerCase() === 'vars' && previous !== '.') requireVariables();
              offset += word[0].length; previous = word[0];
            } else { previous = char; offset++; }
          }
          if (!closed) return unresolved();
        }
      }
    };
    const sourceFor = (from: UnitSource, role: string, accept: (u: SetupPublisherInventoryUnit) => boolean): UnitSource => {
      const edges = document.edges.filter(e => e.from === from.unit.id && e.role === role);
      if (edges.length !== 1) return unresolved();
      const source = sources.get(edges[0].to); if (!source || !accept(source.unit)) return unresolved(); return source;
    };
    const observe = (source: UnitSource, context: ExecutionContext, job: string, step: number, kind: 'env' | 'with', values: Data,
      origin: SetupPublisherInventoryInputOrigin): void => {
      for (const [name, definition] of Object.entries(values)) {
        if (!/^[A-Za-z_][A-Za-z0-9_-]*$/u.test(name) || !['string', 'number', 'boolean'].includes(typeof definition)) return unresolved();
        let symbolic = false;
        if (typeof definition === 'string') {
          const expressions = [...definition.matchAll(/\$\{\{\s*([^{}]*?)\s*\}\}/gu)];
          if (definition.replace(/\$\{\{\s*([^{}]*?)\s*\}\}/gu, '').includes('${{')) return unresolved();
          for (const [, expression] of expressions) {
            const credential = /^secrets\.([A-Za-z_][A-Za-z0-9_]*)$/iu.exec(expression);
            if (credential) {
              if (!/^(?:token|github[-_]token|gh[-_]token|access[-_]token|auth[-_]token|pat|password)$/iu.test(name)) return unresolved();
              symbolic = true; continue;
            }
            if (/^(?:vars\.[A-Za-z_][A-Za-z0-9_]*|toJSON\(vars\))$/iu.test(expression)) { requireVariables(); continue; }
            if (/^github\.(?:repository|repository_id)$/iu.test(expression)) continue;
            const reference = /^(inputs|env)\.([A-Za-z_][A-Za-z0-9_-]*)$/iu.exec(expression);
            const owner = reference?.[1].toLowerCase() === 'inputs' ? context.inputs : context.environment;
            if (!reference || !Object.prototype.hasOwnProperty.call(owner, reference[2])
              || typeof owner[reference[2]] === 'string' && String(owner[reference[2]]).includes('${{')) return unresolved();
          }
        }
        const input = `${kind}:${name}`, scopeJob = context.route ? `${sha256(context.route).slice(0, 32)}:${job}` : job;
        const variableReference = typeof definition === 'string' ? /^\$\{\{\s*vars\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/iu.exec(definition) : null;
        const variableOrigin = variableReference ? variables.origins.get(variableReference[1].toUpperCase()) : undefined;
        if (variableReference && !variableOrigin) return unresolved();
        const actualOrigin = symbolic ? 'symbolic-secret' : kind === 'env' && name.toUpperCase() === 'INPUT_VARS_JSON' ? 'input-vars-json'
          : variableOrigin ?? origin;
        const anchor = { workflow: context.workflow, job: scopeJob, step, input, origin: actualOrigin };
        const record = { id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
          kind: 'publisher-inventory-input-source', source: { repositoryId: source.unit.repositoryId, commit: source.unit.commit,
            path: source.unit.path, contentSha256: source.unit.contentSha256 }, definition, effectiveEnvironment: context.environment,
          callerInputs: context.inputs, variables: variables.fingerprint }) };
        if (inputs.has(record.id) && canonicalPublisherInventoryJson(inputs.get(record.id)) !== canonicalPublisherInventoryJson(record)) return unresolved();
        inputs.set(record.id, record);
      }
    };
    const condition = (value: unknown, context: ExecutionContext): void => {
      for (const reference of publisherInventoryConditionReferences(value)) {
        if (reference.context === 'vars') {
          requireVariables();
          if (variables.fingerprint.effectiveVariablesSha256 === undefined) return unresolved();
          continue;
        }
        if (reference.context === 'github') {
          if (!['repository', 'repository_id'].includes(reference.name!.toLowerCase())) return unresolved();
          continue;
        }
        const values = reference.context === 'env' ? context.environment : context.inputs;
        const names = Object.keys(values).filter(name => name.toLowerCase() === reference.name!.toLowerCase());
        if (names.length !== 1) return unresolved();
        const definition = values[names[0]];
        if (typeof definition === 'string' && /\$\{\{\s*secrets\b/iu.test(definition)) return unresolved();
      }
    };
    const controls = (value: Data, context: ExecutionContext): void => {
      for (const key of ['if', 'continue-on-error', 'timeout-minutes']) condition(value[key], context);
    };
    const metadata = async (source: UnitSource, context: ExecutionContext, depth: number): Promise<void> => {
      context.consumeWork(source.content);
      if (depth > 16 || active.has(source.unit.id)) return unresolved();
      active.add(source.unit.id);
      const value = this.yaml(source.content);
      if (!['workflow', 'reusable-workflow'].includes(source.unit.kind) && !source.checkoutSafe) return unresolved();
      const steps = async (items: unknown, job: string, parent: ExecutionContext): Promise<void> => {
        if (!Array.isArray(items) || items.length > 10_000) return unresolved();
        for (let index = 0; index < items.length; index++) {
          const step = batchObject(items[index]);
          if (!step || Object.prototype.hasOwnProperty.call(step, 'uses') === Object.prototype.hasOwnProperty.call(step, 'run')
            || step.background !== undefined && step.background !== false) return unresolved();
          const current = { ...parent, environment: environment(parent.environment, scope(step.env)) };
          if (step['working-directory'] !== undefined || step.shell !== undefined && !['bash', 'sh'].includes(String(step.shell))) return unresolved();
          observe(source, current, job, index + 1, 'env', scope(step.env), 'step-env');
          observe(source, current, job, index + 1, 'with', scope(step.with), 'literal');
          controls(step, current);
          if (typeof step.run === 'string') {
            // Runner labels/defaults do not bind a POSIX interpreter. Windows
            // defaults to PowerShell; composite runs require an explicit shell.
            if (!['bash', 'sh'].includes(String(step.shell))) return unresolved();
            if (step.run.includes('${{') && !/^\s*$/u.test(step.run.replace(/\$\{\{\s*github\.action_path\s*\}\}/gu, ''))) {
              // Shell interpolation may create executable syntax. General
              // expressions are not a literal source-fenced program.
              if (step.run.replace(/\$\{\{\s*github\.action_path\s*\}\}/gu, '').includes('${{')) return unresolved();
            }
            const program = sourceFor(source, `run:${job}:${index + 1}`, u => u.kind === 'shell-program' && u.repositoryId === source.unit.repositoryId
              && u.commit === source.unit.commit && u.path === source.unit.path && u.blob === source.unit.blob);
            this.verifyShell(program, step.run, document, sources, current, source, new Set(), current.sourceWorkspace, true);
          } else if (typeof step.uses === 'string') {
            const role = `uses:${job}:${index + 1}`;
            const called = sourceFor(source, role, u => ['action', 'composite-action'].includes(u.kind));
            const sourceWorkspace = this.assertUses(step.uses, source, called, current, false);
            const action = this.yaml(called.content), defaults = scope(action.inputs), provided = scope(step.with), resolved: Data = {};
            for (const [name, raw] of Object.entries(defaults)) {
              const input = batchObject(raw); if (!input) return unresolved();
              if (!Object.keys(provided).some(key => key.toLowerCase() === name.toLowerCase())
                && input.default !== undefined) resolved[name] = input.default;
            }
            observe(called, current, job, index + 1, 'with', resolved, 'default');
            await metadata(called, { ...current, inputs: { ...resolved, ...provided },
              sourceWorkspace, route: `${parent.route}/${source.unit.id}/${role}` }, depth + 1);
            // GitHub repository coordinates are case-insensitive; immutable pins are not folded.
            const remote = /^([^@]+)@([a-f0-9]{40})$/u.exec(step.uses);
            if (remote?.[1].toLowerCase() === 'actions/checkout') this.checkout(step, current, target);
          } else return unresolved();
        }
      };
      if (source.unit.kind === 'workflow' || source.unit.kind === 'reusable-workflow') {
        if (source.unit.kind === 'reusable-workflow' && !Object.prototype.hasOwnProperty.call(scope(value.on), 'workflow_call')) return unresolved();
        const jobs = batchObject(value.jobs); if (!jobs || !Object.keys(jobs).length) return unresolved();
        concurrencyVariables(value.concurrency);
        const workflowEnvironment = environment(scope(value.env));
        observe(source, { ...context, environment: workflowEnvironment }, '', 0, 'env', workflowEnvironment, 'workflow-env');
        for (const [name, raw] of Object.entries(jobs)) {
          const job = batchObject(raw); if (!job || job.environment !== undefined || job.container !== undefined || job.services !== undefined
            || job.defaults !== undefined || value.defaults !== undefined || job.secrets !== undefined) return unresolved();
          // Matrix contexts require explicit finite expansion. Until resolved,
          // they must not reuse one unexpanded set of input fingerprints.
          if (job.strategy !== undefined) return unresolved();
          if (!literalRunnerSelector(job['runs-on'])) return unresolved();
          const local = { ...context, environment: environment(workflowEnvironment, scope(job.env)), workspace: [], postFiles: [] };
          observe(source, local, name, 0, 'env', scope(job.env), 'job-env');
          controls(job, local);
          concurrencyVariables(job.concurrency);
          if (typeof job.uses === 'string') {
            const role = `uses:${name}`, called = sourceFor(source, role, u => u.kind === 'reusable-workflow');
            this.assertUses(job.uses, source, called, local, true);
            observe(source, local, name, 0, 'with', scope(job.with), 'literal');
            await metadata(called, { ...local, inputs: scope(job.with), sourceWorkspace: undefined,
              route: `${context.route}/${source.unit.id}/${role}` }, depth + 1);
          } else if (Array.isArray(job.steps)) {
            await steps(job.steps, name, local);
          } else return unresolved();
        }
      } else {
        const runs = batchObject(value.runs); if (!runs) return unresolved();
        if (runs.using === 'composite') {
          if (source.unit.kind !== 'composite-action') return unresolved();
          await steps(runs.steps, 'composite', context);
        }
        else if (runs.using === 'node20' || runs.using === 'node24') {
          if (source.unit.kind !== 'action') return unresolved();
          // The Node action handler adds INPUT_* after the step environment.
          // Composite shell steps do not receive this implicit projection.
          // A declared input without a default is still projected as an empty
          // string by the runner. Its absence is bound by this manifest and
          // the complete caller with-map, rather than by an ambient value.
          const declaredInputs = Object.fromEntries(Object.keys(scope(value.inputs)).map(name => [name, '']));
          const inputEnvironment = Object.fromEntries(Object.entries({ ...declaredInputs, ...context.inputs })
            .map(([name, value]) => [`INPUT_${name.replace(/ /gu, '_').toUpperCase()}`, value]));
          const nodeContext = { ...context, environment: environment(context.environment, inputEnvironment) };
          for (const role of ['main', 'pre', 'post']) {
            if (role !== 'main' && runs[role] === undefined) continue;
            if (role !== 'main') condition(runs[`${role}-if`], context);
            const file = runs[role]; if (typeof file !== 'string') return unresolved();
            const expected = sibling(source.unit.path, file.replace(/^\.\//u, ''));
            const program = sourceFor(source, role, u => u.kind === 'node-entrypoint' && u.repositoryId === source.unit.repositoryId
              && u.commit === source.unit.commit && u.path === expected);
            const execution = role === 'post' ? { ...nodeContext, post: true } : nodeContext;
            if (role === 'post') this.assertWorkspaceFile(source.unit, execution);
            this.verifyNode(program, document, sources, execution, new Set());
          }
        } else return unresolved();
      }
      active.delete(source.unit.id);
    };
    for (const workflow of document.workflows) {
      if (workflow.entryUnits.length !== 1) return unresolved();
      const source = sources.get(workflow.entryUnits[0]);
      if (!source || source.unit.kind !== 'workflow' || source.unit.repositoryId !== target.id || source.unit.commit !== target.baseSha
        || source.unit.path !== workflow.path || source.unit.blob !== workflow.blob) return mismatch();
      if (variables.fingerprint.effectiveVariablesSha256 !== undefined) {
        // A complete namespace witness binds configuration used by any source
        // control, including conditions with no env/with entries. The evidence
        // document must contain it before the independent review can qualify.
        const anchor = { workflow: workflow.path, job: '', step: 0, input: 'vars-context', origin: 'literal' as const };
        const record = { id: publisherInventorySha256(anchor), ...anchor, sourceFingerprint: publisherInventorySha256({
          kind: 'publisher-inventory-variable-context', source: { repositoryId: source.unit.repositoryId, commit: source.unit.commit,
            path: source.unit.path, contentSha256: source.unit.contentSha256 }, variables: variables.fingerprint }) };
        inputs.set(record.id, record);
      }
      await metadata(source, { workflow: workflow.path, route: '', environment: {}, inputs: {}, workspace: [], postFiles: [], consumeWork }, 0);
    }
    const expected = [...inputs.values()].sort((a, b) => order(a.id, b.id));
    if (canonicalPublisherInventoryJson(expected) !== canonicalPublisherInventoryJson(document.inputs)) return mismatch();
  }

  private assertUses(value: string, source: UnitSource, called: UnitSource, context: ExecutionContext,
    reusable: boolean): WorkspaceSource | undefined {
    if (value.includes('${{')) return unresolved();
    let repository: string, commit: string, path: string;
    let sourceWorkspace: WorkspaceSource | undefined;
    if (value.startsWith('$/')) {
      path = value.slice(2);
      if ((path !== '' && !safePath(path)) || path.includes('@')) return unresolved();
      // GitHub self references bind to the file containing the reference,
      // including inside external reusable workflows and composite actions.
      repository = source.unit.repository; commit = source.unit.commit;
    } else if (value.startsWith('./')) {
      if (reusable) { repository = source.unit.repository; commit = source.unit.commit; path = value.slice(2); }
      else {
        const relative = value.slice(2), name = called.unit.path.endsWith('.yaml') ? 'action.yaml' : 'action.yml';
        const resolved = workspaceFile(context.workspace, relative ? relative + '/' + name : name);
        sourceWorkspace = resolved.source;
        repository = resolved.source.repository; commit = resolved.source.commit;
        path = posix.dirname(resolved.path); if (path === '.') path = '';
      }
    } else {
      const match = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:\/(.+))?@([a-f0-9]{40})$/u.exec(value);
      if (!match) return unresolved();
      repository = match[1]; path = match[2] ?? ''; commit = match[3];
    }
    if (repository.toLowerCase() !== called.unit.repository.toLowerCase() || commit !== called.unit.commit) return mismatch();
    if (reusable ? path !== called.unit.path : ![path ? path + '/action.yml' : 'action.yml', path ? path + '/action.yaml' : 'action.yaml'].includes(called.unit.path)) return mismatch();
    return sourceWorkspace;
  }

  private checkout(step: Data, context: ExecutionContext, target: SetupBatchTarget): void {
    // The runner projects input names to uppercase INPUT_* keys. Apply the
    // checkout guards to those same case-insensitive names and reject aliases
    // that would otherwise hide an enabled or conflicting option.
    const entries = Object.entries(scope(step.with));
    const values: Data = Object.fromEntries(entries.map(([name, value]) => [name.toLowerCase(), value]));
    if (Object.keys(values).length !== entries.length) return unresolved();
    const ref = values.ref;
    const repository = values.repository === undefined || values.repository === '${{ github.repository }}'
      ? `${target.owner}/${target.name}` : values.repository;
    const prefix = values.path === undefined ? '' : values.path;
    const clean = values.clean === undefined || values.clean === true
      || typeof values.clean === 'string' && ['true', 'True', 'TRUE'].includes(values.clean.trim());
    // LFS materializes object bytes rather than the authenticated Git pointer.
    // This finite profile does not collect or bind that additional object.
    const lfsDisabled = values.lfs === undefined || values.lfs === false
      || typeof values.lfs === 'string' && ['', 'false'].includes(values.lfs.trim().toLowerCase());
    if (!batchSha(ref) || typeof repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)
      || typeof prefix !== 'string' || prefix !== '' && !safePath(prefix) || prefix.includes('${{') || step.if !== undefined
      || !clean || !lfsDisabled || values['sparse-checkout'] !== undefined) return unresolved();
    context.workspace.push({ repositoryId: target.id, repository, commit: ref, prefix });
    // Registered local post actions can run after any later step fails. Every
    // later checkout must preserve their metadata and transitive file bindings.
    for (const binding of context.postFiles) this.assertWorkspaceFile(binding.unit,
      { ...context, sourceWorkspace: binding.origin, post: false });
  }

  private verifyShell(program: UnitSource, command: string, document: SetupPublisherInventoryDocument,
    sources: ReadonlyMap<string, UnitSource>, context: ExecutionContext, owner: UnitSource, active: Set<string>,
    ownerWorkspace?: WorkspaceSource, inlineMetadata = false): void {
    context.consumeWork(command);
    // Literal bodies are reviewed programs, never executed by inspection. Their
    // source-bound callees must be present; dynamic program/ref construction is unresolved.
    if (!inlineMetadata && !program.checkoutSafe || active.has(program.unit.id) || active.size >= 16
      || /\$\(|`|\\\r?\n|\$\{/u.test(command.replace(/\$\{\{\s*github\.action_path\s*\}\}/gu, ''))) return unresolved();
    if (hasRuntimeOverride(context.environment)
      || Object.keys(context.environment).some(name => /^(?:IFS|BASHOPTS)$/iu.test(name))) return unresolved();
    // Compare independent synthetic directories instead of granting origin to
    // a forgeable string prefix. The spaced directory also requires a quoted
    // Action path unless an actual runtime-path witness is modeled separately.
    const actionPrefixes = ['__COPILOT_BOUND_ACTION_PATH_LEFT__/', '__COPILOT BOUND ACTION PATH RIGHT__/'] as const;
    const substitution = /\$\{\{\s*github\.action_path\s*\}\}\//gu;
    const originalBytes = Buffer.byteLength(command, 'utf8');
    let expandedBytes = originalBytes * actionPrefixes.length, lines = 1;
    for (let index = 0; index < command.length; index++) if (command[index] === '\n') lines++;
    if (lines > SETUP_PUBLISHER_INVENTORY_LIMITS.workVisits) return unresolved();
    for (const match of command.matchAll(substitution)) {
      expandedBytes += actionPrefixes.reduce((sum, prefix) => sum + Buffer.byteLength(prefix, 'utf8')
        - Buffer.byteLength(match[0], 'utf8'), 0);
    }
    // Charge both expanded copies before replace/split allocates either one.
    context.consumeWork(expandedBytes);
    const bodies = actionPrefixes.map(prefix => command.replace(/\$\{\{\s*github\.action_path\s*\}\}\//gu, prefix).split(/\r?\n/u));
    if (bodies.some(lines => lines.some(line => line.includes('${{')))) return unresolved();
    active.add(program.unit.id);
    let calls = 0;
    for (let line = 0; line < bodies[0].length; line++) {
      let tokens: ReturnType<typeof shellQuote.parse>[];
      try { tokens = actionPrefixes.map((prefix, index) => shellTokens(bodies[index][line], context.environment,
        owner.unit.kind === 'composite-action' ? prefix.slice(0, -1) : undefined)); } catch { return unresolved(); }
      if (tokens[0].length !== tokens[1].length) return unresolved();
      let words: ShellWord[] = [];
      const inspect = (): void => {
        if (!words.length) return;
        const [first, ...args] = words, executable = first.value;
        if (first.actionPath) return unresolved();
        if (['printf', 'echo', 'true', 'false', ':', 'test', '[', 'exit'].includes(executable)) {
          if (executable === 'printf' && !outputOnlyPrintf(args)
            || ['test', '['].includes(executable) && !nonmutatingTest(executable, args)) return unresolved();
          words = []; return;
        }
        if (!['node', 'bash', 'sh'].includes(executable) || !args.length) return unresolved();
        const { value: relative, actionPath } = args[0];
        // Bind an actual file argument, not an interpreter option/subcommand.
        // An Action directory or explicit ./ prefix already disambiguates a
        // legitimate filename that happens to resemble an invocation mode.
        if (!actionPath && (relative.startsWith('-') || executable !== 'node' && relative.startsWith('+')
          || executable === 'node' && relative === 'inspect')) return unresolved();
        if (actionPath && owner.unit.kind !== 'composite-action') return unresolved();
        const resolved = actionPath ? undefined : workspaceFile(context.workspace, relative.replace(/^\.\//u, ''));
        const path = actionPath ? sibling(owner.unit.path, relative) : resolved!.path;
        if (!safePath(path)) return unresolved();
        const role = `program:${++calls}`;
        const edge = document.edges.filter(e => e.from === program.unit.id && e.role === role);
        const called = edge.length === 1 ? sources.get(edge[0].to) : undefined, expected = actionPath ? owner.unit : resolved!.source;
        if (!called || called.unit.path !== path || called.unit.repository.toLowerCase() !== expected!.repository.toLowerCase()
          || called.unit.commit !== expected!.commit || called.unit.kind !== (executable === 'node' ? 'node-entrypoint' : 'shell-program')) return unresolved();
        const child = { ...context, sourceWorkspace: actionPath ? ownerWorkspace : resolved!.source,
          environment: Object.fromEntries(Object.entries(context.environment).filter(([name]) => !shellManagedEnvironment.has(name))) };
        this.assertWorkspaceFile(called.unit, child);
        if (executable === 'node') this.verifyNode(called, document, sources, child, active);
        else this.verifyShell(called, called.content, document, sources, child, owner, active, ownerWorkspace);
        words = [];
      };
      for (let index = 0; index < tokens[0].length; index++) {
        const token = tokens[0][index], other = tokens[1][index];
        if (typeof token === 'string') {
          if (typeof other !== 'string') return unresolved();
          const directoryOnly = token === actionPrefixes[0].slice(0, -1) && other === actionPrefixes[1].slice(0, -1);
          const actionPath = directoryOnly || token.startsWith(actionPrefixes[0]) && other.startsWith(actionPrefixes[1])
            && token.slice(actionPrefixes[0].length) === other.slice(actionPrefixes[1].length);
          if (!actionPath && token !== other) return unresolved();
          words.push({ value: directoryOnly ? '' : actionPath ? token.slice(actionPrefixes[0].length) : token, actionPath });
        } else if (token !== null && typeof token === 'object' && 'comment' in token
          && other !== null && typeof other === 'object' && 'comment' in other) break;
        else if (token !== null && typeof token === 'object' && 'op' in token && typeof token.op === 'string'
          && [';', '&&', '||'].includes(token.op) && other !== null && typeof other === 'object'
          && 'op' in other && other.op === token.op) inspect();
        else return unresolved();
      }
      inspect();
    }
    active.delete(program.unit.id);
  }

  private verifyNode(program: UnitSource, document: SetupPublisherInventoryDocument, sources: ReadonlyMap<string, UnitSource>,
    context: ExecutionContext, active: Set<string>): void {
    context.consumeWork(program.content);
    if (!program.checkoutSafe) return unresolved();
    this.assertWorkspaceFile(program.unit, context);
    // Startup crypto configuration can load native dependencies before this
    // entrypoint runs. Its presence is not an inert, unread environment key.
    if (hasRuntimeOverride(context.environment)
      || Object.keys(context.environment).some(name => nodeCryptoLoadingEnvironment.has(name.toUpperCase()))) return unresolved();
    if (active.has(program.unit.id) || active.size >= 16) return unresolved();
    active.add(program.unit.id);
    const content = program.content;
    // Human review supplies semantics. Parsed source also closes indirect
    // loading, constructors, reflection and CommonJS wrapper escapes.
    // Provider defaults and runtime/state channels cannot be replaced by a
    // same-named YAML claim. GITHUB_TOKEN is an explicitly passed credential.
    // The Node handler also removes NODE_ICU_DATA before starting the process.
    const boundEnvironment = new Map(Object.entries(context.environment)
      .filter(([name]) => !providerEnvironment(name)));
    const imports = nodeImports(content, boundEnvironment);
    let count = 0;
    for (const dependency of imports) {
      const { specifier } = dependency;
      if (builtinModules.includes(specifier) || builtinModules.includes(specifier.replace(/^node:/u, ''))) {
        const name = specifier.replace(/^node:/u, '');
        if (!['assert', 'assert/strict', 'buffer', 'crypto', 'events', 'os', 'path', 'path/posix', 'path/win32', 'punycode', 'querystring',
          'stream', 'stream/consumers', 'stream/promises', 'stream/web', 'string_decoder', 'timers', 'timers/promises', 'url', 'util', 'util/types', 'zlib'].includes(name)) return unresolved();
        continue;
      }
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) return unresolved();
      const path = nodeImportPath(program.unit.path, dependency), role = `import:${++count}`;
      const edges = document.edges.filter(e => e.from === program.unit.id && e.role === role);
      const called = edges.length === 1 ? sources.get(edges[0].to) : undefined;
      if (!called || called.unit.path !== path || called.unit.repositoryId !== program.unit.repositoryId || called.unit.commit !== program.unit.commit
        || !['node-entrypoint', 'data-file'].includes(called.unit.kind)) return unresolved();
      this.assertWorkspaceFile(called.unit, context);
      if (called.unit.kind === 'node-entrypoint') this.verifyNode(called, document, sources, context, active);
      // A Git LFS pointer is not the JSON object it may materialize into,
      // including for remotely downloaded Action archives.
      else if (!called.checkoutSafe || !path.endsWith('.json') || /^version\b/u.test(called.content.trimStart())) return unresolved();
    }
    active.delete(program.unit.id);
  }

  private assertWorkspaceFile(unit: SetupPublisherInventoryUnit, context: ExecutionContext): void {
    const origin = context.sourceWorkspace;
    if (!origin) return;
    const resolved = workspaceFile(context.workspace, origin.prefix ? origin.prefix + '/' + unit.path : unit.path);
    if (resolved.source.repository.toLowerCase() !== unit.repository.toLowerCase()
      || resolved.source.commit !== unit.commit || resolved.path !== unit.path) return unresolved();
    if (context.post && !context.postFiles.some(binding => binding.unit === unit && binding.origin === origin)) {
      context.postFiles.push({ unit, origin });
    }
  }

  private verifyProducerMeaning(document: SetupPublisherInventoryDocument, sources: ReadonlyMap<string, UnitSource>,
    consumeWork: ConsumeInventoryWork, variables?: VariableWitness): void {
    const incompatible = (): never => { throw new SetupPublisherInventoryError('incompatible-producer'); };
    const preserving = (value: unknown): boolean => {
      const concurrency = batchObject(value);
      return concurrency !== undefined && (concurrency['cancel-in-progress'] === undefined || concurrency['cancel-in-progress'] === false)
        && concurrency.queue === 'max'
        && typeof concurrency.group === 'string' && concurrency.group.length > 0;
    };
    const reserved = ['copilot-bugbot-status-${{ github.repository_id }}-${{ inputs.pull_number }}',
      'copilot-bugbot-status-${{ github.repository_id }}-${{ github.event.pull_request.number }}'];
    const literalRelation = (value: string): 'disjoint' | 'unknown' => {
      const lower = value.toLowerCase();
      return lower.startsWith('copilot-bugbot-status-') ? 'unknown' : 'disjoint';
    };
    const groupRelation = (group: unknown): 'reserved' | 'disjoint' | 'unknown' => {
      if (typeof group !== 'string' || group.length === 0) return 'unknown';
      const lower = group.toLowerCase();
      if (reserved.includes(lower)) return 'reserved';
      // GitHub evaluates format() before comparing groups case-insensitively.
      const formatted = /^\$\{\{\s*format\(\s*'copilot-bugbot-status-\{0\}-\{1\}'\s*,\s*github\.repository_id\s*,\s*(inputs\.pull_number|github\.event\.pull_request\.number)\s*\)\s*\}\}$/iu.exec(group);
      if (formatted) return 'reserved';
      const variable = /^\$\{\{\s*vars\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/iu.exec(group);
      if (variable) {
        const value = variables?.values.get(variable[1].toUpperCase());
        return value === undefined ? 'unknown' : literalRelation(value);
      }
      if (!lower.includes('${{')) return literalRelation(lower);
      const prefix = lower.split('${{', 1)[0];
      if (prefix && !'copilot-bugbot-status-'.startsWith(prefix) && !prefix.startsWith('copilot-bugbot-status-')) return 'disjoint';
      return 'unknown';
    };
    const lane = (value: unknown): boolean => preserving(value) && groupRelation(batchObject(value)?.group) === 'reserved';
    const conflictingLane = (value: unknown): void => {
      if (value === undefined || preserving(value)) return;
      const object = batchObject(value);
      const relation = groupRelation(object ? object.group : value);
      if (relation === 'reserved') return incompatible();
      if (relation === 'unknown') return unresolved();
    };
    const metadata = (id: string, inheritedLane: boolean, active: ReadonlySet<string>): void => {
      if (active.has(id) || active.size >= 16) return incompatible();
      const current = sources.get(id); if (!current) return incompatible();
      consumeWork(current.content);
      const value = this.yaml(current.content), jobs = scope(value.jobs), next = new Set([...active, id]);
      const hasSiblingJobs = Object.keys(jobs).length > 1;
      if (value.concurrency !== undefined && !preserving(value.concurrency)) return incompatible();
      const workflowLane = inheritedLane || lane(value.concurrency);
      for (const [name, raw] of Object.entries(jobs)) {
        const job = scope(raw);
        // Validate an explicit job policy before considering an inherited workflow lane.
        if (job.concurrency !== undefined && !preserving(job.concurrency)) return incompatible();
        // Workflow concurrency orders runs, not sibling jobs inside one run.
        const jobLane = hasSiblingJobs ? lane(job.concurrency) : workflowLane || lane(job.concurrency);
        if (typeof job.uses === 'string') {
          const edges = document.edges.filter(edge => edge.from === id && edge.role === `uses:${name}`);
          if (edges.length !== 1) return incompatible();
          metadata(edges[0].to, jobLane, next);
        } else if (!jobLane) return incompatible();
      }
    };
    for (const workflow of document.workflows) {
      const pending = [...workflow.entryUnits], reached = new Set<string>();
      while (pending.length) {
        const id = pending.pop()!; if (reached.has(id)) continue;
        consumeWork();
        reached.add(id); pending.push(...document.edges.filter(e => e.from === id).map(e => e.to));
      }
      // An auxiliary workflow can cancel the publisher even when it contains
      // no status writer. Inspect every reached workflow's shared lane.
      for (const id of reached) {
        const source = sources.get(id);
        if (source?.unit.kind !== 'workflow' && source?.unit.kind !== 'reusable-workflow') continue;
        consumeWork(source.content);
        const value = this.yaml(source.content);
        conflictingLane(value.concurrency);
        for (const raw of Object.values(scope(value.jobs))) {
          const concurrency = scope(raw).concurrency;
          conflictingLane(concurrency);
        }
      }
      const writerReference = this.statusWriterReference(reached, sources, document, consumeWork);
      const writerKind = writerReference.kind;
      if (writerKind === 'possible' && workflow.disposition === 'non-producer') throw new SetupPublisherInventoryError('unresolved-closure');
      const knownWriter = writerKind === 'known';
      if (workflow.disposition === 'incompatible' || knownWriter && workflow.disposition !== 'serialized-producer') return incompatible();
      if (workflow.disposition !== 'serialized-producer') continue;
      // A shared lane cannot authorize a second implementation of the status
      // writer. The reviewed publisher bundle is the only supported writer.
      const trustedWriter = (id: string): boolean => {
        const unit = sources.get(id)?.unit;
        return unit?.kind === 'node-entrypoint' && unit.repositoryId === document.publisher.repositoryId
          && unit.commit === document.publisher.commit && unit.path === 'build/github_action/index.js'
          && unit.contentSha256 === document.publisher.actionBundleSha256;
      };
      if (writerKind !== 'none' && writerReference.writerUnits.some(id => !trustedWriter(id))) return incompatible();
      // The independent review identifies semantic writer paths. Observable
      // serialization must also hold; a claimed compatible label cannot waive
      // missing queue preservation or cancel an older publication.
      metadata(workflow.entryUnits[0], false, new Set());
    }
  }

  private statusWriterReference(reached: ReadonlySet<string>, sources: ReadonlyMap<string, UnitSource>,
    document: SetupPublisherInventoryDocument, consumeWork: ConsumeInventoryWork):
    { kind: 'none' | 'known' | 'possible'; writerUnits: readonly string[] } {
    const imported = new Set(document.edges.filter((edge) => edge.role.startsWith('import:')).map((edge) => edge.to));
    const writerName = (value: unknown): boolean => value === 'createComment' || value === 'updateComment';
    const marker = /copilot:bugbot[-:]|bugbot-status-card|COPILOT_BUGBOT_STATUS_CARD/u;
    const staticString = (value: unknown, depth = 0): string | undefined => {
      if (depth > 32) return undefined;
      const node = batchObject(value);
      if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
      if (node?.type === 'BinaryExpression' && node.operator === '+') {
        const left = staticString(node.left, depth + 1), right = staticString(node.right, depth + 1);
        return left === undefined || right === undefined ? undefined : left + right;
      }
      if (node?.type === 'TemplateLiteral' && Array.isArray(node.expressions) && node.expressions.length === 0
        && Array.isArray(node.quasis) && node.quasis.length === 1) {
        const quasi = batchObject(batchObject(node.quasis[0])?.value);
        return typeof quasi?.cooked === 'string' ? quasi.cooked : undefined;
      }
      return undefined;
    };
    const effectiveBody = (argument: Data | undefined): string | undefined => {
      if (argument?.type !== 'ObjectExpression' || !Array.isArray(argument.properties)) return undefined;
      let body: string | undefined;
      for (const raw of argument.properties) {
        const property = batchObject(raw);
        if (property?.type !== 'Property') { body = undefined; continue; }
        const key = batchObject(property.key);
        const name = property.computed === true ? (key?.type === 'Literal' ? key.value : undefined)
          : key?.type === 'Identifier' ? key.name : key?.type === 'Literal' ? key.value : undefined;
        if (name === 'body') body = staticString(property.value);
        else if (name === undefined) body = undefined;
      }
      return body;
    };
    let possible = false, known = false, aliasMarkerBody = false, ambiguousBody = false;
    const writerUnits = new Set<string>();
    for (const id of reached) {
      const source = sources.get(id);
      if (!source) throw new SetupPublisherInventoryError('unresolved-closure');
      const javascript = source.unit.kind === 'node-entrypoint' || (source.unit.kind === 'data-file' && imported.has(id) && !source.unit.path.toLowerCase().endsWith('.json'));
      if (!javascript) continue;
      consumeWork(source.content);
      let program: unknown;
      try {
        program = parseJavaScript(source.content, { ecmaVersion: 'latest', sourceType: 'module', ranges: true,
          allowHashBang: true, allowReturnOutsideFunction: true });
      } catch { throw new SetupPublisherInventoryError('unresolved-closure'); }
      let localWriter = false;
      const aliases = new Set<string>();
      const calls: { name: string; body: string | undefined }[] = [];
      const uses: { name: string; parentType: string; childKey: string; parent?: Data }[] = [];
      const pending: { value: unknown; parentType: string; childKey: string; parent?: Data }[] =
        [{ value: program, parentType: '', childKey: '' }];
      while (pending.length) {
        const frame = pending.pop()!; const node = batchObject(frame.value);
        if (!node || typeof node.type !== 'string') continue;
        if (node.type === 'Identifier' && typeof node.name === 'string') {
          uses.push({ name: node.name, parentType: frame.parentType, childKey: frame.childKey, parent: frame.parent });
        }
        if (node.type === 'CallExpression') {
          const callee = batchObject(node.callee);
          if (callee?.type === 'Identifier' && typeof callee.name === 'string') {
            calls.push({ name: callee.name, body: effectiveBody(batchObject(Array.isArray(node.arguments) ? node.arguments[0] : undefined)) });
          }
          if (callee?.type === 'MemberExpression') {
            const property = batchObject(callee.property);
            const name = callee.computed === true ? (property?.type === 'Literal' ? property.value : undefined) : property?.name;
            const object = batchObject(callee.object), propertyName = batchObject(object?.property);
            const issues = (object?.type === 'Identifier' && object.name === 'issues') ||
              (object?.type === 'MemberExpression' && (object.computed === true
                ? propertyName?.type === 'Literal' && propertyName.value === 'issues' : propertyName?.name === 'issues'));
            if (writerName(name) && issues) {
              const argumentsList = Array.isArray(node.arguments) ? node.arguments : [];
              const argument = batchObject(argumentsList[0]);
              // Object properties are evaluated in order. A later spread or
              // unresolved computed key can replace a previously known body.
              const staticBody = effectiveBody(argument);
              if (staticBody === undefined) { possible = true; localWriter = true; ambiguousBody = true; }
              else if (marker.test(staticBody)) { known = true; localWriter = true; }
            }
          }
        }
        if (node.type === 'MemberExpression') {
          const property = batchObject(node.property);
          const name = node.computed === true ? (property?.type === 'Literal' ? property.value : undefined) : property?.name;
          if (writerName(name)) {
            const object = batchObject(node.object); const propertyName = batchObject(object?.property);
            const issues = (object?.type === 'Identifier' && object.name === 'issues') ||
              (object?.type === 'MemberExpression' && (object.computed === true
                ? propertyName?.type === 'Literal' && propertyName.value === 'issues' : propertyName?.name === 'issues'));
            // Direct calls are classified from their own body above. An
            // extracted method or indirect invocation remains unresolved.
            if (!(frame.parentType === 'CallExpression' && frame.childKey === 'callee' && issues)) {
              possible = true; localWriter = true;
              const binding = frame.parentType === 'VariableDeclarator' && frame.childKey === 'init'
                ? batchObject(frame.parent?.id) : undefined;
              if (binding?.type === 'Identifier' && typeof binding.name === 'string') aliases.add(binding.name);
              else ambiguousBody = true;
            }
          }
          if (node.computed === true && property?.type !== 'Literal') {
            possible = true; localWriter = true; ambiguousBody = true;
          }
        }
        if (node.type === 'Property' && frame.parentType === 'ObjectPattern') {
          const key = batchObject(node.key);
          const name = node.computed === true ? (key?.type === 'Literal' ? key.value : undefined)
            : key?.type === 'Identifier' ? key.name : key?.type === 'Literal' ? key.value : undefined;
          if (writerName(name)) {
            possible = true; localWriter = true;
            const binding = batchObject(node.value);
            if (binding?.type === 'Identifier' && typeof binding.name === 'string') aliases.add(binding.name);
            else ambiguousBody = true;
          }
          if (node.computed === true && key?.type !== 'Literal') {
            possible = true; localWriter = true; ambiguousBody = true;
          }
        }
        for (const [key, value] of Object.entries(node)) {
          if (Array.isArray(value)) {
            for (const child of value) pending.push({ value: child, parentType: node.type, childKey: key, parent: node });
          } else if (value && typeof value === 'object') pending.push({ value, parentType: node.type, childKey: key, parent: node });
        }
      }
      if (localWriter) writerUnits.add(id);
      for (const alias of aliases) {
        // A marker elsewhere cannot turn a proved ordinary alias call into a status writer.
        if (calls.some(call => call.name === alias && call.body !== undefined && marker.test(call.body))) aliasMarkerBody = true;
        if (calls.some(call => call.name === alias && call.body === undefined)) ambiguousBody = true;
        if (uses.some(use => use.name === alias
          && !(use.parentType === 'VariableDeclarator' && use.childKey === 'id')
          && !(use.parentType === 'CallExpression' && use.childKey === 'callee')
          && !(use.parentType === 'MemberExpression' && use.childKey === 'property' && use.parent?.computed !== true)
          && !(use.parentType === 'Property' && use.childKey === 'key' && use.parent?.computed !== true))) ambiguousBody = true;
      }
    }
    const kind = known ? 'known' : possible && (ambiguousBody || aliasMarkerBody) ? 'possible' : 'none';
    return { kind, writerUnits: [...writerUnits] };
  }


  private async variableWitness(target: SetupBatchTarget, token: string): Promise<VariableWitness> {
    const coordinate = { owner: target.owner, repo: target.name };
    const collect = async (route: string, parameters: Data, key: string): Promise<unknown[]> => {
      const result: unknown[] = []; let total: number | undefined;
      for (let page = 1; page <= 34; page++) {
        const data = batchObject(await this.transport.call(token, route, { ...parameters, per_page: 30, page }));
        if (!data || !Number.isSafeInteger(data.total_count) || Number(data.total_count) < 0 || Number(data.total_count) > 1000
          || total !== undefined && total !== data.total_count || !Array.isArray(data[key]) || data[key].length > 30) return unresolved();
        total = Number(data.total_count); result.push(...data[key]);
        if (result.length === total) return result;
        if (result.length > total || data[key].length < 30) return unresolved();
      }
      return unresolved();
    };
    const repository = batchObject(await this.transport.call(token, 'GET /repos/{owner}/{repo}', coordinate));
    if (repository?.id !== target.id || typeof repository.full_name !== 'string'
      || repository.full_name.toLowerCase() !== `${target.owner}/${target.name}`.toLowerCase()) return mismatch();
    const owner = batchObject(repository.owner), effective: Data = {};
    if (!batchPositive(owner?.id) || owner.id !== target.ownerId || typeof owner.login !== 'string'
      || owner.login.toLowerCase() !== target.owner.toLowerCase()) return mismatch();
    if (owner?.type === 'Organization') {
      // The provider authenticates which organization Variables are shared
      // with this exact repository. Global organization enumeration/grants
      // require broader privileges and are not an effective-input prerequisite.
      const variables = await collect('GET /repos/{owner}/{repo}/actions/organization-variables', coordinate, 'variables');
      for (const raw of variables) {
        const variable = batchObject(raw); if (!variable) return unresolved();
        this.variable(effective, variable, 'organization-variable');
      }
    } else if (owner?.type !== 'User') return unresolved();
    const repositoryVariables = await collect('GET /repos/{owner}/{repo}/actions/variables', coordinate, 'variables');
    const local: Data = {};
    for (const raw of repositoryVariables) { const variable = batchObject(raw); if (!variable) return unresolved(); this.variable(local, variable, 'repository-variable'); }
    const merged = { ...effective, ...local };
    if (Buffer.byteLength(canonicalPublisherInventoryJson(merged), 'utf8') > 256 * 1024) return unresolved();
    // Only a fingerprint enters the document/fact. Values never leave this read scope.
    return { fingerprint: { effectiveVariablesSha256: publisherInventorySha256(merged) }, origins: new Map(Object.entries(merged)
      .map(([name, value]) => [name, (value as { origin: 'repository-variable' | 'organization-variable' }).origin])),
    values: new Map(Object.entries(merged).map(([name, value]) => [name, (value as { value: string }).value])) };
  }

  private variable(values: Data, variable: Data, origin: string): void {
    const name = variable.name;
    if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,99}$/u.test(name) || typeof variable.value !== 'string'
      || Buffer.byteLength(variable.value, 'utf8') > 30_000 || Object.prototype.hasOwnProperty.call(values, name.toUpperCase())) return unresolved();
    values[name.toUpperCase()] = { origin, value: variable.value };
  }
}
