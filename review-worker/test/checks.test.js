// node --test   (from review-worker/; see scripts/infra-tests/node-test.sh)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  checkDockerfile, fromInstructions, normaliseRef, isDockerfile,
  baseImageFindings, localChecks, blockingVerdict, guideFindings, ALLOWLIST,
} = require('../src/checks');

const ALLOWED = ALLOWLIST.images[0].image; // any allowlisted image:tag
const [ALLOWED_NAME] = ALLOWED.split(':');

const artifact = (files, extra = {}) => ({
  name: 'Reto de prueba', difficulty: 'easy', max_time_minutes: 30, docker_image: 'reto-prueba',
  description: 'Una descripción suficientemente larga del reto de prueba.', delivery_mode: 'container',
  files, ...extra,
});
const dockerfile = (content, p = 'Dockerfile') => ({ path: p, mime_type: 'text/plain', binary: false, content });

test('allowlist is well formed: pinned tags, never latest, each with a scan justification', () => {
  assert.ok(ALLOWLIST.images.length > 0);
  for (const i of ALLOWLIST.images) {
    assert.match(i.image, /^[a-z0-9./-]+:[a-z0-9._-]+$/, i.image);
    assert.notEqual(i.image.split(':')[1], 'latest', i.image);
    assert.ok(i.scan && typeof i.scan === 'string', `${i.image} needs its scan result`);
  }
});

test('accepts an allowlisted image', () => {
  assert.deepEqual(checkDockerfile(`FROM ${ALLOWED}\nRUN true\n`), []);
});

test('accepts docker.io/library/ and docker.io/ prefixes, case, digest after the tag, --platform', () => {
  for (const ref of [`docker.io/library/${ALLOWED}`, `docker.io/${ALLOWED}`, `library/${ALLOWED}`,
    ALLOWED.toUpperCase(), `${ALLOWED}@sha256:${'a'.repeat(64)}`]) {
    assert.deepEqual(checkDockerfile(`FROM ${ref}\n`), [], ref);
  }
  assert.deepEqual(checkDockerfile(`FROM --platform=linux/amd64 ${ALLOWED} AS build\n`), []);
});

test('accepts references to earlier build stages and scratch', () => {
  const df = `FROM ${ALLOWED} AS builder\nRUN make\nFROM builder AS test\nFROM scratch\nCOPY --from=builder /out /out\n`;
  assert.deepEqual(checkDockerfile(df), []);
});

test('a stage name cannot be used before it is defined', () => {
  const problems = checkDockerfile(`FROM builder\nFROM ${ALLOWED} AS builder\n`);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /builder/);
});

test('rejects images that are not on the list', () => {
  const problems = checkDockerfile('FROM php:5.6-apache\n');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no está en la lista/);
});

test('rejects an image without tag, with :latest, with only a digest', () => {
  for (const [ref, re] of [[ALLOWED_NAME, /sin etiqueta|no indica etiqueta/], [`${ALLOWED_NAME}:latest`, /latest/],
    [`${ALLOWED_NAME}@sha256:${'b'.repeat(64)}`, /digest/]]) {
    const problems = checkDockerfile(`FROM ${ref}\n`);
    assert.equal(problems.length, 1, ref);
    assert.match(problems[0], re, ref);
  }
});

test('rejects ARG/variables in FROM', () => {
  const df = `ARG BASE=${ALLOWED}\nFROM \${BASE}\n`;
  const problems = checkDockerfile(df);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /variable/);
  assert.equal(checkDockerfile(`FROM ${ALLOWED_NAME}:$TAG\n`).length, 1);
});

test('checks every FROM, including later stages', () => {
  const problems = checkDockerfile(`FROM ${ALLOWED} AS a\nFROM node:8 AS b\nFROM debian:wheezy\n`);
  assert.equal(problems.length, 2);
});

test('parses continuations, comments and CRLF', () => {
  const df = `# comentario\r\nFROM \\\r\n  ${ALLOWED} \\\r\n  AS base\r\nRUN echo "FROM evil:1" \r\n`;
  assert.deepEqual(fromInstructions(df).map((f) => f.line), [2]);
  assert.deepEqual(checkDockerfile(df), []);
});

test('rejects an unknown FROM flag and a Dockerfile without FROM', () => {
  assert.equal(checkDockerfile(`FROM --foo=bar ${ALLOWED}\n`).length, 1);
  assert.equal(checkDockerfile('RUN echo hola\n').length, 1);
});

test('normaliseRef', () => {
  assert.deepEqual(normaliseRef('Docker.io/Library/Python:3.11-slim-bookworm'), { image: 'python:3.11-slim-bookworm' });
  assert.deepEqual(normaliseRef('ghcr.io/org/img:1.0'), { image: 'ghcr.io/org/img:1.0' });
  assert.ok(normaliseRef('localhost:5000/img').error, 'registry port is not a tag');
});

test('finds Dockerfiles by name', () => {
  for (const p of ['Dockerfile', 'app/Dockerfile', 'Dockerfile.prod', 'build/web.dockerfile']) assert.ok(isDockerfile(p), p);
  for (const p of ['dockerfile.md', 'README.md', 'Dockerfiles/x.txt']) assert.ok(!isDockerfile(p), p);
});

test('a base-image violation is blocking: invalid without LLM, message names the allowed images', () => {
  const findings = localChecks(artifact([dockerfile('FROM php:5.6-apache\n')]));
  const v = blockingVerdict(findings);
  assert.ok(v, 'must block');
  assert.equal(v.verdict, 'invalid');
  assert.equal(v.score, 0);
  const f = findings.find((x) => x.category === 'imagen_base');
  assert.ok(f.blocking);
  assert.ok(f.recommendation.includes(ALLOWED), 'recommendation lists the allowed images');
});

test('an allowlisted upload goes on to the LLM review', () => {
  const findings = localChecks(artifact([dockerfile(`FROM ${ALLOWED}\n`), { path: 'app.py', binary: false, content: 'print(1)' }]));
  assert.equal(findings.filter((f) => f.category === 'imagen_base').length, 0);
  assert.equal(blockingVerdict(findings), null);
});

test('container upload without Dockerfile, or with unreadable Dockerfile, is blocked', () => {
  assert.ok(blockingVerdict(localChecks(artifact([{ path: 'app.py', binary: false, content: 'x' }]))));
  assert.ok(blockingVerdict(localChecks(artifact([{ path: 'Dockerfile', binary: true }]))));
});

test('download challenges without Dockerfile are not blocked by the base-image rule', () => {
  const findings = baseImageFindings(artifact([{ path: 'chall.zip', binary: true }], { delivery_mode: 'download' }));
  assert.deepEqual(findings, []);
});

test('every labs/*/Dockerfile of the repository uses allowlisted base images', (t) => {
  const labs = path.resolve(__dirname, '..', '..', 'labs');
  if (!fs.existsSync(labs)) {
    t.skip('labs/ not available (run from the repository)');
    return;
  }
  const failures = [];
  for (const dir of fs.readdirSync(labs)) {
    const df = path.join(labs, dir, 'Dockerfile');
    if (!fs.existsSync(df)) continue;
    const problems = checkDockerfile(fs.readFileSync(df, 'utf8'));
    if (problems.length) failures.push(`${dir}: ${problems.join('; ')}`);
  }
  assert.deepEqual(failures, []);
});

// Phase 8G: community uploads must bring HINTS.json and SOLUTION.md; missing guides are blocking.
test('community uploads need HINTS.json and SOLUTION.md (blocking)', () => {
  const df = dockerfile(`FROM ${ALLOWED}\n`);
  const text = (p, content) => ({ path: p, mime_type: 'text/plain', binary: false, content });
  const good = [df, text('HINTS.json', '["Mira el formulario, con calma", "Prueba UNION"]'), text('SOLUTION.md', '# Guía\n')];
  assert.deepEqual(guideFindings(artifact(good, { require_guides: true })), []);
  // Admin uploads (require_guides false or absent) are not affected.
  assert.deepEqual(guideFindings(artifact([df])), []);
  for (const [files, why] of [
    [[df], 'nothing'],
    [[df, text('SOLUTION.md', '# Guía')], 'no HINTS.json'],
    [[df, text('HINTS.json', '["a"]')], 'no SOLUTION.md'],
    [[df, text('HINTS.json', '["a"]'), text('SOLUTION.md', '   \n')], 'empty SOLUTION.md'],
    [[df, text('HINTS.json', 'a, b, c'), text('SOLUTION.md', 'x')], 'HINTS.json not JSON'],
    [[df, text('HINTS.json', '{"a": 1}'), text('SOLUTION.md', 'x')], 'HINTS.json not an array'],
    [[df, text('HINTS.json', '[""]'), text('SOLUTION.md', 'x')], 'no non-empty hint'],
  ]) {
    const a = artifact(files, { require_guides: true });
    const f = guideFindings(a);
    assert.equal(f.length, 1, why);
    assert.equal(f[0].blocking, true, why);
    assert.equal(blockingVerdict(localChecks(a)).verdict, 'invalid', why);
  }
});

test('every repository lab ships a valid HINTS.json and a SOLUTION.md', () => {
  const labs = path.join(__dirname, '..', '..', 'labs');
  let n = 0;
  for (const dir of fs.readdirSync(labs)) {
    if (dir === '_template' || !fs.existsSync(path.join(labs, dir, 'Dockerfile'))) continue;
    const hints = JSON.parse(fs.readFileSync(path.join(labs, dir, 'HINTS.json'), 'utf8'));
    assert.ok(Array.isArray(hints) && hints.length > 0 && hints.every((h) => typeof h === 'string' && h.trim()), dir);
    assert.ok(fs.readFileSync(path.join(labs, dir, 'SOLUTION.md'), 'utf8').trim().length > 0, dir);
    n += 1;
  }
  assert.ok(n >= 28, `only ${n} labs checked`);
});
