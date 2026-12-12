import { test } from 'node:test'
import assert from 'node:assert/strict'

import { parseDeepLink, findDeepLinkArg, createDeepLinkController } from '../src/main/deepLink.ts'
import { resolveWebUIUrl } from '../src/shared/webuiUrl.ts'

const UUID = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c'

test('accepts chat links in both slash forms', () => {
  const chat = { action: 'chat', path: `/c/${UUID}` }
  assert.deepEqual(parseDeepLink(`openwebui://c/${UUID}`), chat)
  assert.deepEqual(parseDeepLink(`openwebui:///c/${UUID}`), chat)
  assert.deepEqual(parseDeepLink(`OpenWebUI://c/${UUID}`), chat)
})

test('accepts ids of 1 and 64 characters', () => {
  assert.deepEqual(parseDeepLink('openwebui://c/a'), { action: 'chat', path: '/c/a' })
  const id = 'a'.repeat(64)
  assert.deepEqual(parseDeepLink(`openwebui://c/${id}`), { action: 'chat', path: `/c/${id}` })
})

test('accepts links that only open the app', () => {
  for (const link of ['openwebui://', 'openwebui:///', 'openwebui://open', 'openwebui://open/']) {
    assert.deepEqual(parseDeepLink(link), { action: 'open' }, link)
  }
})

test('rejects everything else', () => {
  const rejected = [
    `openwebui://c/${'a'.repeat(65)}`,
    'openwebui://c/',
    'openwebui://c',
    'openwebui://c/a/b',
    'openwebui://c/a/',
    'openwebui://c/..%2Fapi',
    'openwebui://c/../api/v1/auths',
    'openwebui://c/%61',
    'openwebui://c/a?x=1',
    'openwebui://c/a?',
    'openwebui://c/a#f',
    'openwebui://c/a#',
    'openwebui://evil.com/c/a',
    'openwebui://C/a',
    'openwebui://user@c/a',
    'openwebui://c:80/a',
    'openwebui:c/a',
    'openwebui://api/v1/auths/signout',
    'openwebui://c/a b',
    'openwebui://c/../api',
    'openwebui://c/x/../a',
    'openwebui://c/./a',
    'openwebui://c/a\tb',
    'openwebui://c/a ',
    'openwebui://c/a\n',
    'openwebui://c/a\u0000',
    ' openwebui://c/a',
    'openwebui://@c/a',
    'openwebui://c:/a',
    'openwebui:////',
    'openwebui:////c/a',
    'openwebui:\\\\c\\a',
    'openwebui://open/x',
    'openwebui://OPEN',
    'openwebui://c/ä',
    'openwebui://c/a_b',
    `https://example.com/c/${UUID}`,
    'javascript:alert(1)',
    'openwebuix://c/a',
    'not a url',
    '',
    `openwebui://c/${'a'.repeat(300)}`,
    undefined,
    null,
    42
  ]
  for (const link of rejected) assert.equal(parseDeepLink(link), null, String(link))
})

test('finds the link in a command line', () => {
  assert.equal(findDeepLinkArg(['/app/open-webui', '--flag', 'openwebui://c/a']), 'openwebui://c/a')
  assert.equal(findDeepLinkArg(['/app/open-webui', 'OPENWEBUI://open']), 'OPENWEBUI://open')
  assert.equal(findDeepLinkArg(['/app/open-webui', '--flag']), null)
  assert.equal(findDeepLinkArg([]), null)
})

// Plain JS can't annotate a return type.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function harness({ quitting = false } = {}) {
  const calls = { shown: 0, notified: 0, warned: [] }
  const state = { quitting }
  const controller = createDeepLinkController({
    showWindow: () => calls.shown++,
    notifyPending: () => calls.notified++,
    isQuitting: () => state.quitting,
    log: { info: () => {}, warn: (...args) => calls.warned.push(args) }
  })
  return { controller, calls, state }
}

test('controller queues links until startup, and the last one wins', () => {
  const { controller, calls } = harness()
  controller.handle('openwebui://c/first')
  controller.handle('openwebui://c/second')
  assert.equal(calls.shown, 0)
  assert.equal(controller.consume(), null)
  controller.startupComplete(['/app/open-webui'])
  assert.equal(calls.shown, 1)
  assert.equal(calls.notified, 1)
  assert.equal(controller.consume(), '/c/second')
})

test('controller replays a queued link instead of one on the command line', () => {
  const { controller } = harness()
  controller.handle('openwebui://c/queued')
  controller.startupComplete(['/app/open-webui', 'openwebui://c/argv'])
  assert.equal(controller.consume(), '/c/queued')
})

test('controller reads a cold-start link from the command line', () => {
  const { controller, calls } = harness()
  controller.startupComplete(['/app/open-webui', 'openwebui://c/argv'])
  assert.equal(calls.shown, 1)
  assert.equal(controller.consume(), '/c/argv')
})

test('controller hands out a path once', () => {
  const { controller } = harness()
  controller.startupComplete([])
  controller.handle('openwebui://c/abc')
  assert.equal(controller.consume(), '/c/abc')
  assert.equal(controller.consume(), null)
})

test('controller keeps only the latest path', () => {
  const { controller, calls } = harness()
  controller.startupComplete([])
  controller.handle('openwebui://c/one')
  controller.handle('openwebui://c/two')
  assert.equal(calls.notified, 2)
  assert.equal(controller.consume(), '/c/two')
})

test('controller only raises the window for open and invalid links', () => {
  const { controller, calls } = harness()
  controller.startupComplete([])
  controller.handle('openwebui://open')
  controller.handle('openwebui://c/../api')
  assert.equal(calls.shown, 2)
  assert.equal(calls.notified, 0)
  assert.equal(calls.warned.length, 1)
  assert.equal(controller.consume(), null)
})

test('controller ignores links while quitting', () => {
  const { controller, calls, state } = harness()
  controller.startupComplete([])
  state.quitting = true
  controller.handle('openwebui://c/abc')
  assert.equal(calls.shown, 0)
  assert.equal(controller.consume(), null)
})

test('resolveWebUIUrl stays on the server origin', () => {
  const server = 'http://127.0.0.1:8080'
  assert.equal(resolveWebUIUrl(server, '/c/abc'), 'http://127.0.0.1:8080/c/abc')
  assert.equal(resolveWebUIUrl(`${server}/`, '/c/abc'), 'http://127.0.0.1:8080/c/abc')
  for (const path of [
    '//evil.com/c/a',
    'https://evil.com/',
    'http://127.0.0.1:9999/c/a',
    'javascript:alert(1)'
  ]) {
    assert.equal(resolveWebUIUrl(server, path), null, path)
  }
  assert.equal(resolveWebUIUrl('', '/c/abc'), null)
  assert.equal(resolveWebUIUrl('not a url', '/c/abc'), null)
})
