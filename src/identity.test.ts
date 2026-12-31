import { expect, it, vi } from 'vitest'
import { minute, setup, start } from './test-utils'

// https://github.com/managed-components/amplitude/issues/20
// https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions#how-the-sdk-chooses-identifiers-on-load
// https://developers.google.com/tag-platform/tag-manager/datalayer
// https://github.com/cloudflare/managed-component-to-cloudflare-worker/blob/ac4adcebf49ecc5fb59851ce268e8cb20af64a24/src/handler.ts#L110-L121
it.each([
  {},
  { data_layer_identity: false },
  { data_layer_identity: 'false' },
  { data_layer_identity: '0' },
])('keeps sharing off for %j', async settings => {
  const { emit, events, window } = await setup(settings)
  await emit('pageview')
  expect(events).toHaveLength(1)
  expect(window.dataLayer).toHaveLength(0)
})

it('shares the IDs on every pageview even when they are unchanged', async () => {
  const { emit, events, window } = await setup({
    data_layer_identity: true,
    session_timeout: '300000',
  })
  await emit('pageview')
  expect(events).toHaveLength(1)
  expect(events[0].device_id).toBeTruthy()
  expect(Number(events[0].session_id)).toBe(start)
  const message = {
    event: 'amplitude_identity',
    amplitude_identity: {
      deviceId: events[0].device_id,
      sessionId: start,
      sessionTimeout: 5 * minute,
    },
  }
  expect(window.dataLayer).toEqual([message])
  await emit('pageview')
  expect(events).toHaveLength(2)
  expect(window.dataLayer).toEqual([message, message])
})

// https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37
// https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/38
it('shares IDs across independent handlers for one Zaraz request', async () => {
  const request = {
    zaraz_random: '123.45',
    zaraz_timestamp_ms: '1700000000123',
  }
  const settings = { api_key: 'test-key-a', data_layer_identity: true }
  const page = await setup(settings)
  const track = await setup(settings)
  await page.emit('pageview', { ...request })
  vi.setSystemTime(start + 500)
  await track.emit('event', { ...request, event_type: 'signup' })

  const deviceId = '2e29ccda-8c97-5b6e-8dc8-8e692c12cd5b'
  const sessionId = 1700000000123
  for (const { events, storage, window } of [page, track]) {
    expect(events[0]).toMatchObject({
      device_id: deviceId,
      session_id: sessionId,
    })
    expect(events[0].event_properties).not.toHaveProperty('zaraz_random')
    expect(events[0].event_properties).not.toHaveProperty('zaraz_timestamp_ms')
    expect(storage.get('device_id')).toBe(deviceId)
    expect(storage.get('session_id')).toBe(String(sessionId))
    expect(window.dataLayer[0].amplitude_identity).toEqual({
      deviceId,
      sessionId,
    })
  }

  const other = await setup({ api_key: 'test-key-b' })
  await other.emit('pageview', { ...request })
  expect(other.events[0].device_id).toBe('7963f605-c570-5f7a-a4c7-f6641d553e7f')

  const rotated = await setup({ api_key: 'test-key-b' })
  rotated.storage.set('device_id', deviceId)
  await rotated.emit('pageview', { ...request })
  expect(rotated.events[0].device_id).toBe(deviceId)
})

it('uses the request timestamp only for a new session on a returning device', async () => {
  const { emit, storage, events } = await setup()
  storage.set('device_id', 'returning-device')
  const request = {
    zaraz_random: '456.78',
    zaraz_timestamp_ms: '1700000001000',
  }
  await emit('ecommerce', { ...request, products: [] }, 'Checkout Started')
  await emit('pageview', {
    zaraz_random: '789.12',
    zaraz_timestamp_ms: '1700000002000',
  })

  expect(events).toMatchObject([
    { device_id: 'returning-device', session_id: 1700000001000 },
    { device_id: 'returning-device', session_id: 1700000001000 },
  ])
})

it('shares a returning device and its new session under the configured name', async () => {
  const { emit, storage, window } = await setup({
    data_layer_identity: 'true',
    data_layer_event_name: 'analytics_ready',
  })
  storage.set('device_id', 'returning-device')
  await emit('pageview')
  expect(window.dataLayer).toEqual([
    {
      event: 'analytics_ready',
      amplitude_identity: { deviceId: 'returning-device', sessionId: start },
    },
  ])
})

it('shares IDs once when a regular event starts a session', async () => {
  const { emit, events, window } = await setup({ data_layer_identity: true })
  await emit('event', { event_type: 'signup' })
  expect(window.dataLayer).toEqual([
    {
      event: 'amplitude_identity',
      amplitude_identity: { deviceId: events[0].device_id, sessionId: start },
    },
  ])
  await emit('event', { event_type: 'amplitude_identity' })
  await emit('ecommerce', { products: [] }, 'Checkout Started')
  expect(events.map(event => event.event_type)).toEqual([
    'signup',
    'amplitude_identity',
    'Checkout Started',
  ])
  expect(window.dataLayer).toHaveLength(1)
})

it('shares a pageview device override without storing it', async () => {
  const { emit, window, storage } = await setup({ data_layer_identity: true })
  await emit('pageview', { device_id: 'pageview-device' })

  expect(storage.has('device_id')).toBe(false)
  expect(window.dataLayer[0].amplitude_identity).toEqual({
    deviceId: 'pageview-device',
    sessionId: start,
  })
})

// https://managedcomponents.dev/specs/manifest/permissions/
it('preserves native delivery when script permission is denied', async () => {
  const { emit, events, client } = await setup({ data_layer_identity: true })
  client.execute = () => false
  await emit('pageview')
  expect(events).toHaveLength(1)
})

// https://github.com/managed-components/amplitude/issues/23
// https://github.com/managed-components/amplitude/issues/21
it('shares the renewed session at checkout and records only completed sales', async () => {
  const { emit, events, storage, window } = await setup({
    data_layer_identity: true,
    data_layer_event_name: 'analytics_ready',
    session_timeout: 30 * minute,
  })
  await emit('pageview')
  const deviceId = storage.get('device_id')
  const sessionId = start + 31 * minute
  vi.setSystemTime(sessionId)
  storage.delete('session_id')
  const ecommerce = { user_id: 'customer-1', total: 25, products: [] }
  await emit('ecommerce', { ecommerce }, 'Checkout Started')
  expect(window.dataLayer).toHaveLength(2)
  await emit('ecommerce', { ecommerce }, 'Order Completed')
  expect(window.dataLayer).toHaveLength(2)
  await emit('pageview')

  expect(window.dataLayer).toEqual(
    [start, sessionId, sessionId].map(sessionId => ({
      event: 'analytics_ready',
      amplitude_identity: { deviceId, sessionId, sessionTimeout: 30 * minute },
    }))
  )
  const ids = {
    device_id: deviceId,
    session_id: sessionId,
    user_id: 'customer-1',
  }
  expect(events).toMatchObject([
    { event_type: 'pageview', device_id: deviceId, session_id: start },
    { ...ids, event_type: 'Checkout Started' },
    { ...ids, event_type: 'Order Completed', revenue: 25 },
    { event_type: 'pageview', device_id: deviceId, session_id: sessionId },
  ])
  expect(events[1]).not.toHaveProperty('revenue')
})
