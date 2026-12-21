import { ComponentSettings, Manager, MCEvent } from '@managed-components/types'
import { minIdLength, normalizeId } from './ids'
import UAParser from 'ua-parser-js'
import { shareIdentity } from './identity'

const getUserId = ({ type, payload }: MCEvent, minimum: number) => {
  const direct = normalizeId(payload.user_id, minimum)
  if (direct || type !== 'ecommerce') return direct
  return normalizeId(payload.ecommerce?.user_id, minimum)
}

const getDeviceId = (
  { client, payload }: MCEvent,
  minimum: number,
  exposeIdentity: boolean
) => {
  const stored = client.get('device_id')
  const supplied = normalizeId(payload.device_id, minimum)
  const deviceId =
    supplied ??
    normalizeId(stored, minimum) ??
    crypto.randomUUID().padEnd(minimum, '0')
  const changed = deviceId !== stored
  if (changed && (!supplied || exposeIdentity)) {
    client.set('device_id', deviceId, { scope: 'infinite' })
  }
  return { deviceId, changed }
}

// HTTP V2 expects numeric event and session IDs, even though client storage uses strings.
// https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
const getEventId = ({ client }: MCEvent) => {
  const previous = Number(client.get('event_id'))
  const eventId =
    Number.isSafeInteger(previous) && previous > 0 ? previous + 1 : 1
  client.set('event_id', String(eventId), { scope: 'infinite' })
  return eventId
}

export default async function (manager: Manager, settings: ComponentSettings) {
  const value = settings.sessionTimeout
  const timeout = typeof value === 'string' ? Number(value) : value
  const sessionTimeout =
    Number.isSafeInteger(timeout) && timeout > 0 ? timeout : 0

  const getSessionId = ({ client }: MCEvent) => {
    const id = Number(client.get('session_id'))
    const now = Date.now()
    const lastActivity = sessionTimeout
      ? Number(client.get('last_activity') ?? id)
      : id
    if (sessionTimeout) {
      client.set('last_activity', String(now), { scope: 'session' })
    }
    // https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions#how-sessions-work
    if (
      Number.isSafeInteger(id) &&
      id > 0 &&
      (!sessionTimeout || now - lastActivity <= sessionTimeout)
    ) {
      return id
    }
    client.set('session_id', String(now), { scope: 'session' })
    return now
  }

  const getEventData = (
    event: MCEvent,
    pageview: boolean,
    deviceId: string,
    sessionId: number,
    ecomPayload?: MCEvent['payload']
  ) => {
    const { client } = event
    const parsedUserAgent = UAParser(client.userAgent)
    const payload = ecomPayload ? ecomPayload : event.payload
    const userId = getUserId(event, minIdLength(settings.min_id_length))
    delete payload.eu_data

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
      device_id: deviceId,
      ...(payload.app_version && {
        app_version: payload.app_version,
      }),
      ...getTransactionFields(event, ecomPayload),
    }

    for (const [key, value] of Object.entries(payload)) {
      if (key.startsWith('user_')) {
        eventData.user_properties[key.substring(5)] =
          key === 'user_id' ? userId : value
      } else if (key.startsWith('groups_')) {
        eventData.groups[key.substring(7)] = value
      } else {
        eventData.event_properties[key] = value
      }
    }
    return eventData
  }

  const getTransactionFields = (
    event: MCEvent,
    ecommerce?: MCEvent['payload']
  ) => {
    const payload = ecommerce ?? event.payload
    const purchase = ecommerce && event.name === 'Order Completed'
    const refund = ecommerce && event.name === 'Order Refunded'

    // Refunds may share an order ID with the purchase and other partial refunds.
    // https://amplitude.com/docs/data/sources/instrument-checkout-funnel#order-completed
    const insertId = payload.insert_id || (purchase && payload.order_id)
    const id =
      (typeof insertId === 'string' && insertId) ||
      Number.isSafeInteger(insertId)
        ? { insert_id: String(insertId) }
        : {}
    if (ecommerce && !purchase && !refund) return id

    // HTTP V2 requires an amount with productId or revenueType. Sending price
    // and quantity together would override the explicit revenue.
    // https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
    const amount = ecommerce
      ? payload.revenue ?? payload.total ?? payload.value
      : payload.revenue
    if (!Number.isFinite(amount)) return id

    const revenueType = purchase
      ? 'Purchase'
      : refund
      ? 'Refund'
      : payload.revenueType
    const currency =
      typeof payload.currency === 'string' && payload.currency.toUpperCase()
    const products: { product_id?: string; quantity?: number }[] =
      ecommerce && Array.isArray(payload.products) ? payload.products : []
    const productId = products.length
      ? products
          .map(product => product?.product_id)
          .filter(Boolean)
          .join()
      : payload.productId
    const quantities = products.map(product => product?.quantity)
    const quantity =
      payload.quantity ??
      (quantities.length &&
      quantities.every((units): units is number => Number.isSafeInteger(units))
        ? quantities.reduce((sum, units) => sum + units, 0)
        : undefined)

    return {
      ...id,
      revenue: refund ? -Math.abs(amount) : amount,
      ...(typeof revenueType === 'string' && revenueType && { revenueType }),
      ...(currency && /^[A-Z]{3}$/.test(currency) && { currency }),
      ...(typeof productId === 'string' && productId && { productId }),
      ...(Number.isSafeInteger(quantity) && { quantity }),
    }
  }

  const ecomDataMap = ({ payload, name }: MCEvent) => {
    const { ecommerce, ...fields } = payload
    return { ...fields, ...ecommerce, event_type: name }
  }

  const exposeIdentity =
    settings.exposeIdentity === true || settings.exposeIdentity === 'true'
  const trackPageviews =
    settings.trackPageviews !== false && settings.trackPageviews !== 'false'
  const name = settings.identityEventName
  const identityEventName =
    typeof name === 'string' && name.trim()
      ? name.trim()
      : 'amplitude_identity_ready'

  const handleEvent = (type: string, event: MCEvent) => {
    const pageview = type === 'pageview'
    if (pageview && !trackPageviews && !exposeIdentity) return

    // Data layer compatibility mode may forward this component's own push.
    if (
      exposeIdentity &&
      type === 'event' &&
      event.payload.event_type === identityEventName
    ) {
      return
    }

    const previous =
      exposeIdentity && !pageview && Number(event.client.get('session_id'))
    // https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
    let sessionId = Number(getSessionId(event))
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) {
      sessionId = Date.now()
      event.client.set('session_id', String(sessionId), { scope: 'session' })
    }
    const { deviceId, changed } = getDeviceId(
      event,
      minIdLength(settings.min_id_length),
      exposeIdentity
    )
    if (!pageview || trackPageviews) {
      const isEUEndpoint = !!event.payload.eu_data
      const ecommerce = type === 'ecommerce' ? ecomDataMap(event) : undefined
      const data = getEventData(event, pageview, deviceId, sessionId, ecommerce)
      sendEvent(data, isEUEndpoint)
    }
    if (exposeIdentity && (pageview || changed || sessionId !== previous)) {
      shareIdentity(event.client, identityEventName, deviceId, sessionId)
    }
  }

  for (const type of ['pageview', 'event', 'ecommerce']) {
    manager.addEventListener(type, event => handleEvent(type, event))
  }

  // sendEvent function is the main functions to send a server side request
  const sendEvent = async (eventData: any, isEUEndpoint: boolean) => {
    const requestBody = {
      api_key: settings.api_key,
      ...(settings.min_id_length && {
        options: { min_id_length: minIdLength(settings.min_id_length) },
      }),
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
