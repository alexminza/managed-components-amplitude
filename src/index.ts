import { ComponentSettings, Manager, MCEvent } from '@managed-components/types'
import UAParser from 'ua-parser-js'
import { v5 as uuidv5 } from 'uuid'

// Use a fixed namespace until Zaraz supplies a UUID per request.
// https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/38
const DEVICE_ID_NAMESPACE = '643242ae-64aa-4851-9912-ba2fd9df1b1b'

// The caller supplies the user ID independently of the generated device ID.
const getUserId = (event: MCEvent): string | null => {
  const userId = event.payload.user_id
  if (!userId) {
    return null
  }
  return userId
}

// Get the device ID stored in the client, if it does not exist, make a random one, save it in the client, and return it.
const getDeviceId = (event: MCEvent) => {
  const { client } = event
  let deviceId = event.payload.device_id || client.get('device_id')
  if (!deviceId) {
    // A pageview and a queued track can both see an empty device ID.
    // Use shared request values until Zaraz passes writes between calls.
    // https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37
    const { zaraz_random, zaraz_timestamp_ms } = event.payload
    deviceId =
      zaraz_timestamp_ms && zaraz_random
        ? uuidv5(`${zaraz_timestamp_ms}-${zaraz_random}`, DEVICE_ID_NAMESPACE)
        : crypto.randomUUID()
    client.set('device_id', deviceId, { scope: 'infinite' })
  }
  return deviceId
}

// Refresh storage on each event while keeping the session start time fixed.
// https://github.com/managed-components/amplitude/issues/23
// https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
const getSessionId = (event: MCEvent, sessionTimeout: number) => {
  const { client } = event
  const storedSessionId = client.get('session_id')
  // Use one request timestamp on first visit and after expiry. Date.now() can differ.
  // https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37
  const sessionId =
    storedSessionId || String(event.payload.zaraz_timestamp_ms || Date.now())

  // https://managedcomponents.dev/specs/client/set/
  client.set(
    'session_id',
    sessionId,
    sessionTimeout > 0 ? { expiry: sessionTimeout } : { scope: 'session' }
  )
  return { sessionId: Number(sessionId), isNewSession: !storedSessionId }
}

// Get the Event ID stored in the client, add +1 to it, and set the new value in the client
const getEventId = (event: MCEvent) => {
  const { client } = event
  let eventId = parseInt(client.get('event_id') as string) || 1
  eventId++
  client.set('event_id', eventId.toString(), { scope: 'infinite' })
}

// https://github.com/managed-components/amplitude/issues/21
// https://amplitude.com/docs/data/sources/instrument-checkout-funnel#checkout-event-spec
const getEcommerceRevenueType = (name: MCEvent['name']) => {
  if (name === 'Order Completed') return 'Purchase'
  if (name === 'Order Refunded') return 'Refund'
  return undefined
}

export default async function (manager: Manager, settings: ComponentSettings) {
  const sessionTimeout = parseInt(settings.session_timeout, 10)

  const getEventData = (
    event: MCEvent,
    pageview: boolean,
    ecomPayload?: any
  ) => {
    const { client } = event
    const parsedUserAgent = UAParser(client.userAgent)
    const payload = ecomPayload ? ecomPayload : event.payload
    // WebCM nests ecommerce fields. Keep an explicit top-level user ID first.
    // https://github.com/managed-components/amplitude/issues/22
    // https://github.com/cloudflare/webcm/blob/8fb1eb25dd242a36cc8ae5d7a62488862edc79b1/src/server.ts#L128-L135
    const userId = getUserId(event) ?? payload.user_id
    delete payload.eu_data

    const revenueType = ecomPayload
      ? getEcommerceRevenueType(event.name)
      : undefined
    if (revenueType !== undefined) {
      payload.revenueType = revenueType
      payload.revenue ??= payload.total ?? payload.value
      if (revenueType === 'Refund' && typeof payload.revenue === 'number') {
        // Amplitude deducts refunds only when the amount is negative.
        // https://github.com/managed-components/amplitude/issues/30
        // https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
        payload.revenue = -Math.abs(payload.revenue)
      }
    }
    const reportRevenue =
      !ecomPayload || (revenueType !== undefined && payload.revenue != null)

    const { sessionId, isNewSession } = getSessionId(event, sessionTimeout)
    const eventData = {
      event_type: pageview ? 'pageview' : payload.event_type,
      ...(userId && {
        user_id: userId,
      }),
      event_properties: { url: client.url },
      user_properties: {},
      groups: {},
      language: client.language,
      ip: client.ip,
      event_id: getEventId(event),
      session_id: sessionId,
      os_name: parsedUserAgent.os.name,
      os_version: parsedUserAgent.os.version,
      device_manufacturer: parsedUserAgent.device.vendor,
      device_model: parsedUserAgent.device.model,
      device_id: getDeviceId(event),
      ...(payload.app_version && {
        app_version: payload.app_version,
      }),
      ...(payload.insert_id && {
        insert_id: payload.insert_id,
      }),
      ...(reportRevenue && { revenue: payload.revenue ?? undefined }),
      ...(reportRevenue && { revenueType: payload.revenueType || undefined }),
      ...(reportRevenue && { productId: payload.productId || undefined }),
      ...(payload.quantity && { quantity: payload.quantity }),
      // Currency conversion uses the native field, separate from event_properties.currency.
      // https://github.com/managed-components/amplitude/issues/18
      // https://amplitude.com/docs/data/currency-conversion#enabling-conversion
      ...(payload.currency && { currency: payload.currency }),
    }

    for (const [key, value] of Object.entries(payload)) {
      // Keep the Zaraz request fields out of Amplitude event properties.
      if (key === 'zaraz_random' || key === 'zaraz_timestamp_ms') continue
      if (key.startsWith('user_')) {
        eventData.user_properties[key.substring(5)] = value
      } else if (key.startsWith('groups_')) {
        eventData.groups[key.substring(7)] = value
      } else {
        eventData.event_properties[key] = value
      }
    }

    // Share this event's IDs directly. A separate Zaraz action can read stale storage.
    // https://github.com/managed-components/amplitude/issues/20
    // https://managedcomponents.dev/specs/client/execute/
    if (settings.data_layer_identity && (pageview || isNewSession)) {
      const message = JSON.stringify({
        event: settings.data_layer_event_name || 'amplitude_identity',
        amplitude_identity: {
          deviceId: eventData.device_id,
          sessionId,
          ...(sessionTimeout > 0 && { sessionTimeout }),
        },
      })

      client.execute(`
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push(${message});
      `)
    }
    return eventData
  }

  const ecomDataMap = (event: MCEvent) => {
    const { type, name } = event
    let { payload } = event
    payload = { ...payload, ...payload.ecommerce }
    delete payload.ecommerce
    if (type === 'ecommerce') {
      payload.event_type = name
      // An order without line items still has a valid event to send.
      // https://github.com/managed-components/amplitude/issues/31
      // https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
      const { products } = payload
      const items =
        Array.isArray(products) && products.length ? products : undefined
      payload.productId ??= items?.map(product => product.product_id).join()
      payload.quantity ??= items?.reduce(
        (sum, product) => sum + parseInt(product.quantity, 10),
        0
      )
    }
    return payload
  }

  manager.addEventListener('pageview', async event => {
    const isEUEndpoint = !!event.payload.eu_data
    const eventData = getEventData(event, true)
    sendEvent(eventData, isEUEndpoint)
  })

  manager.addEventListener('event', async event => {
    const isEUEndpoint = !!event.payload.eu_data
    const eventData = getEventData(event, false)
    sendEvent(eventData, isEUEndpoint)
  })

  manager.addEventListener('ecommerce', async event => {
    const isEUEndpoint = !!event.payload.eu_data
    const ecomPayload = ecomDataMap(event)
    const eventData = getEventData(event, false, ecomPayload)
    sendEvent(eventData, isEUEndpoint)
  })

  // sendEvent function is the main functions to send a server side request
  const sendEvent = async (eventData: any, isEUEndpoint: boolean) => {
    const requestBody = {
      api_key: settings.api_key,
      ...(settings.min_id_length && {
        options: { min_id_length: settings.min_id_length },
      }), //if user configured a min_id_length in the options, include the options object
      events: [eventData],
    }

    const endpoint = isEUEndpoint
      ? 'https://api.eu.amplitude.com/2/httpapi'
      : 'https://api2.amplitude.com/2/httpapi'

    manager.fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    })
  }
}
