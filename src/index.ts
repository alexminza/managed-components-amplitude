import { ComponentSettings, Manager, MCEvent } from '@managed-components/types'
import UAParser from 'ua-parser-js'
import { NIL, v5 as uuidv5 } from 'uuid'

// Get the user ID supplied with the event, if it does not exist, then do not set it.
const getUserId = (payload: MCEvent['payload']): string | null => {
  const userId = payload.user_id
  if (!userId) {
    return null
  }
  return userId
}

const getDeviceId = (event: MCEvent, settings: ComponentSettings) => {
  const { client, payload } = event
  const existingId = payload.device_id || client.get('device_id')
  if (existingId) return existingId

  // Pageviews and queued tracks can both see empty storage. Derive the same
  // ID per request and API key until Zaraz shares writes or a request UUID.
  // https://www.rfc-editor.org/rfc/rfc9562.html#section-5.5
  // https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37
  // https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/38
  const { zaraz_random, zaraz_timestamp_ms } = payload
  let deviceId: string
  if (zaraz_timestamp_ms && zaraz_random) {
    const deviceIdNamespace = uuidv5(settings.api_key, NIL)
    deviceId = uuidv5(
      `${zaraz_timestamp_ms}-${zaraz_random}`,
      deviceIdNamespace
    )
  } else {
    deviceId = crypto.randomUUID()
  }
  client.set('device_id', deviceId, { scope: 'infinite' })
  return deviceId
}

// Get the session ID stored in the client, if it does not exist, make a new one, save it in the client, and return it.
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

// https://github.com/managed-components/amplitude/issues/31
// https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
const getQuantity = (value: unknown) => {
  const quantity =
    typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof quantity === 'number' && Number.isSafeInteger(quantity)
    ? quantity
    : undefined
}

export default async function (manager: Manager, settings: ComponentSettings) {
  const { data_layer_identity } = settings
  // The Worker adapter forwards settings without converting strings to booleans.
  // https://github.com/cloudflare/managed-component-to-cloudflare-worker/blob/ac4adcebf49ecc5fb59851ce268e8cb20af64a24/src/handler.ts#L110-L121
  const shareIdentity =
    data_layer_identity === true || data_layer_identity === 'true'
  const sessionTimeout = parseInt(settings.session_timeout, 10)

  const getEventData = (
    event: MCEvent,
    pageview: boolean,
    ecomPayload?: any
  ) => {
    const { client } = event
    const parsedUserAgent = UAParser(client.userAgent)
    const payload = ecomPayload ? ecomPayload : event.payload
    // eventData builds the eventData object to be used in the request body
    const userId = getUserId(payload)
    delete payload.eu_data

    // https://github.com/managed-components/amplitude/issues/21
    // https://amplitude.com/docs/data/sources/instrument-checkout-funnel#checkout-event-spec
    const purchase = ecomPayload && event.name === 'Order Completed'
    const refund = ecomPayload && event.name === 'Order Refunded'
    let reportRevenue = !ecomPayload
    if (purchase || refund) {
      payload.revenueType = refund ? 'Refund' : 'Purchase'
      payload.revenue ??= payload.total ?? payload.value
      // https://github.com/managed-components/amplitude/issues/30
      // https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
      if (refund && typeof payload.revenue === 'number') {
        payload.revenue = -Math.abs(payload.revenue)
      }
      reportRevenue = payload.revenue != null
    }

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
      device_id: getDeviceId(event, settings),
      // Currency conversion uses the native field, separate from event_properties.currency.
      // https://github.com/managed-components/amplitude/issues/18
      // https://amplitude.com/docs/data/currency-conversion#enabling-conversion
      // https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
      ...(typeof payload.currency === 'string' &&
        payload.currency && {
          currency: payload.currency.toUpperCase(),
        }),
      ...(payload.app_version && {
        app_version: payload.app_version,
      }),
      ...(payload.insert_id && {
        insert_id: payload.insert_id,
      }),
      ...(reportRevenue && {
        revenue: payload.revenue ?? undefined,
        revenueType: payload.revenueType || undefined,
        productId: payload.productId || undefined,
      }),
      quantity: getQuantity(payload.quantity),
    }

    for (const [key, value] of Object.entries(payload)) {
      // Keep the Zaraz request fields out of Amplitude event properties.
      if (key === 'zaraz_random' || key === 'zaraz_timestamp_ms') continue
      // The user_ prefix also maps user_id to user_properties.id.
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
    if (shareIdentity && (pageview || isNewSession)) {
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
    // Prefer the outer user ID when WebCM also supplies a nested ID.
    // https://github.com/managed-components/amplitude/issues/22
    // https://github.com/cloudflare/webcm/blob/8fb1eb25dd242a36cc8ae5d7a62488862edc79b1/src/server.ts#L128-L135
    if (event.payload.user_id) payload.user_id = event.payload.user_id
    if (type === 'ecommerce') {
      payload.event_type = name
      const { products } = payload
      if (!Array.isArray(products) || !products.length) return payload

      const ids = products.map(product => product?.product_id)
      if (
        ids.every(id =>
          typeof id === 'string' ? id.trim() : Number.isSafeInteger(id)
        )
      ) {
        payload.productId ??= ids.join()
      }

      // https://developers.cloudflare.com/zaraz/web-api/ecommerce/#product-list-viewed
      const quantities = products.map(product => getQuantity(product?.quantity))
      if (quantities.every((value): value is number => value !== undefined)) {
        payload.quantity ??= quantities.reduce((sum, value) => sum + value, 0)
      }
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
